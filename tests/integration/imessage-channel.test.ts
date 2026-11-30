import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { imessageHash } from "../../lib/server/photon-receiver";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { hostWithUser, imessageHarness, textOf } from "./support/imessage";
import { messagesEvent, newSender, signedWebhook } from "./support/photon";
import { runJob, testTokenKey } from "./support/requests";
import { receivePhotonWebhook } from "../../lib/server/photon-receiver";
import { TEST_WEBHOOK_ID, TEST_WEBHOOK_SECRET } from "./support/photon";
import { sealToken } from "../../lib/server/token-encryption";
import { createImessageReceiptHandler } from "../../lib/server/imessage-receipts";
import { generateLinkTextKeyPair, openLinkText, parseLinkTextPrivateKey } from "../../lib/server/link-text-seal";
import { runAdmin } from "../../lib/server/operator";
import { LOCAL_DATABASE_URL } from "./support/database";

// What an inbound message may do before commands and forwarding
// (host-imessage-channel task 4.1): group conversations and reactions get
// nothing; an unlinked sender, or one whose host was suspended, gets one fixed
// reply a day and no session; a bound host's non-text message gets one fixed
// reply; a later message waits behind an unprocessed earlier one of the same
// conversation; and a fallback binding learns its conversation from the host's
// first message.

const db = testDatabase();
let photon: FakePhoton;
const im = imessageHarness(db, () => photon);
// The operator key pair of this file's kept unlinked senders' texts (link-on-code design 7).
const operatorKeys = generateLinkTextKeyPair();
const operatorKey = parseLinkTextPrivateKey(operatorKeys.privateKey);
const kept = imessageHarness(db, () => photon, { receipt: () => ({ env: { LINK_TEXT_PUBLIC_KEY: operatorKeys.publicKey } }) });

beforeAll(async () => {
  photon = await startFakePhoton();
});

afterAll(async () => {
  await photon.close();
  await db.end();
});

async function linkedHost() {
  const { hostAccountId } = await hostWithUser(db);
  return im.link(hostAccountId);
}

// The IDs of every kept text so far, to tell later ones apart.
async function keptIds() {
  return new Set((await db<{ id: string }[]>`select id from app.unlinked_sender_texts`).map((row) => row.id));
}

// The texts kept under this file's operator key since the snapshot, opened.
async function keptTexts(before: Set<string>) {
  const rows = await db<{ id: string; channel: string; link_code_shape: string; outcome: string; text_ciphertext: string }[]>`
    select id, channel, link_code_shape, outcome, text_ciphertext from app.unlinked_sender_texts
    where key_id = ${operatorKey.id} order by received_at, id
  `;
  return rows.filter((row) => !before.has(row.id)).map((row) => ({
    channel: row.channel,
    outcome: row.outcome,
    shape: row.link_code_shape,
    text: openLinkText(operatorKey, row.text_ciphertext, `unlinked_sender_text:${row.id}`),
  }));
}

async function sentTo(sender: string) {
  const rows = await im.outbox({ recipientHash: imessageHash(testTokenKey, "sender", sender) });
  return rows;
}

describe("the receipt job before the channel", () => {
  it("gives group conversations and reactions nothing", async () => {
    const sender = newSender();
    expect((await im.deliver({ sender, spaceType: "group", text: "What are Ada's requests?" })).outcome).toBe("ignored");
    expect((await im.deliver({ content: { emoji: "👍", target: { id: "m1" }, type: "reaction" }, sender })).outcome).toBe("ignored");
    expect(await sentTo(sender)).toHaveLength(0);
  });

  it("answers an unlinked sender once a day, with no session and no private data", async () => {
    const sender = newSender();
    // A marker of this test's own, since other tests write "Ada" to the shared database.
    const marker = `Ada ${crypto.randomUUID()}`;
    expect((await im.deliver({ sender, text: `Show me ${marker}'s requests` })).outcome).toBe("unlinked_reply");
    expect((await im.deliver({ sender, text: "Hello?" })).outcome).toBe("ignored");
    const rows = await sentTo(sender);
    expect(rows).toHaveLength(1);
    expect(textOf((await im.send(rows[0]!.id)).sent)).toEqual([
      "This number isn't linked to a Find Me a Time host. Sign in at findmeatime.com/app and choose Connect iMessage.",
    ]);
    expect(await db`select 1 from app.conversation_inputs where strpos(message, ${marker}) > 0`).toHaveLength(0);
  });

  it("tells a sender whose link code did not read to send the prepared message again (#587)", async () => {
    for (const text of ["Link my Find Me a Time account: FMAT-12", "Link my Find Me a Time account:"]) {
      const sender = newSender();
      expect((await im.deliver({ sender, text })).outcome).toBe("unlinked_reply");
      const rows = await sentTo(sender);
      expect(rows).toHaveLength(1);
      expect(textOf((await im.send(rows[0]!.id)).sent)).toEqual([
        "That link code didn't come through right. A code is FMAT- and 10 letters and digits. Open findmeatime.com/app and send the whole prepared message again without changing it.",
      ]);
    }
  });

  it("links a code that arrives with invisible characters and a look-alike dash (#587)", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const sender = newSender();
    await im.command(hostAccountId, "imessage.link.create", { number: sender });
    const pending = await im.status(hostAccountId);
    if (pending.state !== "pending") throw new Error(`Expected a pending code, got ${pending.state}.`);
    const mangled = pending.code.replace("-", "\u2011").replace(/^(.{8})/, "$1\u200B");
    expect((await im.deliver({ sender, text: `Link my Find Me a Time account: \u2068${mangled}\u2069` })).outcome).toBe("link_received");
    expect((await im.status(hostAccountId)).state).toBe("linked");
  });

  it("treats a suspended host's sender as unlinked", async () => {
    const { hostAccountId, sender } = await linkedHost();
    await db`update app.host_accounts set status = 'suspended' where id = ${hostAccountId}`;
    expect((await im.deliver({ sender, text: "review" })).outcome).toBe("unlinked_reply");
  });

  it("answers a bound host's non-text message with one fixed reply", async () => {
    const { hostAccountId, sender } = await linkedHost();
    const outcome = await im.deliver({ content: { id: "a1", mimeType: "image/png", name: "photo.png", type: "attachment" }, sender });
    expect(outcome.outcome).toBe("replied");
    const [row] = await im.outbox({ hostAccountId, kind: "text_only" });
    expect(textOf((await im.send(row!.id)).sent)).toEqual(["I can read text messages only."]);
  });

  it("keeps a later message of the conversation behind an unprocessed earlier one", async () => {
    const sender = newSender();
    const store = async (id: string, text: string) => {
      const response = await receivePhotonWebhook(signedWebhook(messagesEvent({ id, sender, text })), () => ({
        config: { secret: TEST_WEBHOOK_SECRET, webhookId: TEST_WEBHOOK_ID },
        db,
        tokenKey: testTokenKey,
      }));
      expect(response.status).toBe(200);
      return (await db<{ id: string }[]>`select id from app.imessage_receipts where message_id = ${id}`)[0]!.id;
    };
    const first = await store(`msg_${crypto.randomUUID()}`, "first");
    const second = await store(`msg_${crypto.randomUUID()}`, "second");

    // The later one waits without spending an attempt, on a new job...
    expect(await im.runReceipt(second)).toBe("completed");
    expect(await db`select 1 from app.imessage_receipts where id = ${second} and outcome is null`).toHaveLength(1);
    const [wait] = await db<{ id: string; run_after: Date }[]>`
      select id, run_after from app.jobs where kind = 'imessage_receipt' and dedupe_key = ${`receipt:${second}:wait:1`}
    `;
    expect(wait!.run_after.getTime()).toBeGreaterThan(Date.now() + 20_000);

    // ...which the earlier receipt's completion brings forward.
    expect(await im.runReceipt(first)).toBe("completed");
    const [due] = await db<{ due: boolean }[]>`select run_after <= now() as due from app.jobs where id = ${wait!.id}`;
    expect(due!.due).toBe(true);
    expect(await runJob(db, wait!.id, createImessageReceiptHandler(() => im.receiptDeps()))).toBe("completed");
    expect(await db`select 1 from app.imessage_receipts where id = ${second} and outcome is not null`).toHaveLength(1);
  });

  it("teaches a fallback binding the conversation the host writes from", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const number = newSender();
    const sealed = sealToken(testTokenKey, number, "imessage_binding:pending");
    const [binding] = await db<{ id: string }[]>`
      insert into app.imessage_bindings (host_account_id, sender_hash, sender_ciphertext, sealed_key_id)
      values (${hostAccountId}, ${imessageHash(testTokenKey, "sender", number)}, ${sealed.ciphertext}, ${sealed.keyId})
      returning id
    `;
    await im.deliver({ content: { id: "a2", mimeType: "image/png", name: "p.png", type: "attachment" }, sender: number });
    const [row] = await db<{ space_ciphertext: string | null; last_inbound_at: Date | null }[]>`
      select space_ciphertext, last_inbound_at from app.imessage_bindings where id = ${binding!.id}
    `;
    expect(row!.space_ciphertext).not.toBeNull();
    expect(row!.last_inbound_at).not.toBeNull();
  });
});

describe("unlinked senders' kept texts (#587; link-on-code design 7)", () => {
  it("keeps an unlinked sender's every text, the throttled repeat too, sealed to the operator's key", async () => {
    const before = await keptIds();
    const sender = newSender();
    expect((await kept.deliver({ sender, text: "Link my Find Me a Time account: FMAT-12" })).outcome).toBe("unlinked_reply");
    expect((await kept.deliver({ sender, text: "Hello?" })).outcome).toBe("ignored");
    expect(await keptTexts(before)).toEqual([
      { channel: "imessage", outcome: "unlinked_reply", shape: "unparsed", text: "Link my Find Me a Time account: FMAT-12" },
      { channel: "imessage", outcome: "ignored", shape: "none", text: "Hello?" },
    ]);
    // The token key does not hold the row's text, and no log or conversation input does.
    const [row] = await db<{ text_ciphertext: string }[]>`select text_ciphertext from app.unlinked_sender_texts where key_id = ${operatorKey.id} order by received_at desc limit 1`;
    expect(row!.text_ciphertext).not.toContain("Hello");
  });

  it("keeps a refused code from an unlinked sender", async () => {
    const before = await keptIds();
    const text = "Link my Find Me a Time account: FMAT-ABCDEFGH23";
    expect((await kept.deliver({ sender: newSender(), text })).outcome).toBe("link_refused");
    expect(await keptTexts(before)).toEqual([{ channel: "imessage", outcome: "link_refused", shape: "code", text }]);
  });

  it("keeps nothing from a linked host, a group conversation or without the operator's key", async () => {
    const before = await keptIds();
    const { hostAccountId } = await hostWithUser(db);
    const { sender } = await im.link(hostAccountId);
    await kept.deliver({ sender, text: "Link my Find Me a Time account: what is on my calendar?" });
    // A sender still bound to a suspended host is linked, so nothing is kept.
    await db`update app.host_accounts set status = 'suspended' where id = ${hostAccountId}`;
    expect((await kept.deliver({ sender, text: "Link my Find Me a Time account:" })).outcome).toBe("unlinked_reply");
    expect((await kept.deliver({ sender: newSender(), spaceType: "group", text: "Link my Find Me a Time account:" })).outcome).toBe("ignored");
    expect((await im.deliver({ sender: newSender(), text: "Link my Find Me a Time account:" })).outcome).toBe("unlinked_reply");
    expect(await keptTexts(before)).toEqual([]);
    expect((await keptIds()).size).toBe(before.size);
  });

  it("answers the receipt and keeps nothing when the operator's key is malformed", async () => {
    const before = await keptIds();
    const malformed = imessageHarness(db, () => photon, { receipt: () => ({ env: { LINK_TEXT_PUBLIC_KEY: "not-a-key" } }) });
    const lowOrder = imessageHarness(db, () => photon, { receipt: () => ({ env: { LINK_TEXT_PUBLIC_KEY: Buffer.alloc(32).toString("base64") } }) });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await malformed.deliver({ sender: newSender(), text: "Link my Find Me a Time account: FMAT-99" })).outcome).toBe("unlinked_reply");
      expect((await lowOrder.deliver({ sender: newSender(), text: "Link my Find Me a Time account: FMAT-99" })).outcome).toBe("unlinked_reply");
      expect(JSON.stringify(errors.mock.calls)).toContain("LinkTextKeyError");
      expect(JSON.stringify(errors.mock.calls)).not.toContain("FMAT");
    } finally {
      errors.mockRestore();
    }
    expect((await keptIds()).size).toBe(before.size);
  });

  it("is printed, opened on the operator's machine, by diagnostics unlinked-texts", async () => {
    const marker = `unlinked ${crypto.randomUUID()}`;
    await kept.deliver({ sender: newSender(), text: `${marker}\u200B` });
    const stdout: string[] = [];
    const code = await runAdmin(["diagnostics", "unlinked-texts", "--shape", "none", "--operator", "dana", "--local"], {
      env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? LOCAL_DATABASE_URL, LINK_TEXT_PRIVATE_KEY: operatorKeys.privateKey },
      interactive: false,
      prompt: async () => "",
      stderr: (line) => stdout.push(line),
      stdout: (line) => stdout.push(line),
    });
    expect(code).toBe(0);
    expect(stdout).toContain(`Key: ${operatorKey.id}`);
    expect(stdout.some((line) => /^\S+Z {2}imessage {2}none {2}unlinked_reply {2}"/.test(line) && line.endsWith(`${marker}\\u{200B}"`))).toBe(true);
  });

  it("is deleted by the cleanup once it expires", async () => {
    const sender = newSender();
    await kept.deliver({ sender, text: `expiring ${crypto.randomUUID()}` });
    const [row] = await db<{ id: string }[]>`select id from app.unlinked_sender_texts where key_id = ${operatorKey.id} order by received_at desc limit 1`;
    await db`update app.unlinked_sender_texts set expires_at = now() - interval '1 second' where id = ${row!.id}`;
    await db`select app.cleanup_imessage_records(500)`;
    expect(await db`select 1 from app.unlinked_sender_texts where id = ${row!.id}`).toHaveLength(0);
  });
});
