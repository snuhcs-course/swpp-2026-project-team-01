import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { linkMessage } from "../../lib/contracts/imessage";
import { GOOGLE_CALENDAR_SCOPES } from "../../lib/contracts/google-scopes";
import { PERMISSION_REASONS } from "../../lib/contracts/permission-reasons";
import { SMS_CONSENT_VERSION } from "../../lib/contracts/sms-consent";
import { SETUP_OVERVIEW } from "../../lib/contracts/setup-progress";
import { generateLinkCode } from "../../lib/server/email-links";
import { channelReplies } from "../../lib/server/channel-texts";
import { calendarConnectUrl, LINK_TEXTS, lockActiveBindingOfSender } from "../../lib/server/imessage-links";
import { imessageHash } from "../../lib/server/photon-receiver";
import { markGoogleGrantInvalid, recordGoogleGrant } from "../../lib/server/provider-grants";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { imessageHarness, textOf } from "./support/imessage";
import { newSender } from "./support/photon";
import { makeHostReady, newHostAccount } from "./support/ready-host";
import { testTokenKey } from "./support/requests";

// Linking a host's iMessage against the local stack and the Photon stand-in
// (host-imessage-channel task 3.1): a code binds its sender as soon as it
// arrives (link-on-code D1); wrong, expired, replayed, group and foreign-sender codes
// bind nothing and void the attempt; a sender belongs to one host; the
// fallback's limits and wrong entries hold and the browser never sees its code;
// unlinking needs no Photon; and an exact retry replays its outcome.

const db = testDatabase();
let photon: FakePhoton;
const im = imessageHarness(db, () => photon);

beforeAll(async () => {
  photon = await startFakePhoton();
});

afterAll(async () => {
  await photon.close();
  await db.end();
});

async function pendingCode(hostAccountId: string) {
  const created = await im.command(hostAccountId, "imessage.link.create", { number: newSender() });
  expect(created.ok).toBe(true);
  const status = await im.status(hostAccountId);
  if (status.state !== "pending") throw new Error(`Expected a pending code, got ${status.state}.`);
  return status;
}

async function linkedHost(existing?: string) {
  const hostAccountId = existing ?? (await newHostAccount(db));
  const sender = newSender();
  const { code } = await pendingCode(hostAccountId);
  const message = linkMessage(code);
  expect((await im.deliver({ sender, text: message })).outcome).toBe("link_received");
  const status = await im.status(hostAccountId);
  if (status.state !== "linked") throw new Error(`Expected a linked sender, got ${status.state}.`);
  return { hostAccountId, message, sender };
}

describe("registering the entered number first (imessage-number-registration)", () => {
  it("registers the number with Photon and addresses the code to the number Photon assigned", async () => {
    const hostAccountId = await newHostAccount(db);
    const number = newSender();
    photon.nextRegistration({ lineNumber: "+15550009999" });

    expect((await im.command(hostAccountId, "imessage.link.create", { number: ` ${number.slice(0, 5)} ${number.slice(5)} ` })).ok).toBe(true);
    expect(photon.registered.at(-1)).toBe(number);
    expect(await im.status(hostAccountId)).toMatchObject({ channels: { imessage: "+15550001111" }, lineNumber: "+15550009999", state: "pending" });
    const [row] = await db<{ line_number: string; phone_hash: string | null; phone_ciphertext: string | null }[]>`
      select line_number, phone_hash, phone_ciphertext from app.imessage_links where host_account_id = ${hostAccountId} and state = 'pending'
    `;
    expect(row).toEqual({ line_number: "+15550009999", phone_hash: null, phone_ciphertext: null });
  });

  it("refuses an iMessage code without a number, and makes no attempt when Photon refuses the number", async () => {
    const hostAccountId = await newHostAccount(db);
    const before = photon.registered.length;
    expect(await im.command(hostAccountId, "imessage.link.create", {})).toMatchObject({ error: { category: "invalid_input" }, ok: false });
    expect(await im.command(hostAccountId, "imessage.link.create", { number: "010-1234" })).toMatchObject({ error: { category: "invalid_input" }, ok: false });
    expect(photon.registered.length).toBe(before);

    photon.nextRegistration(422);
    expect(await im.command(hostAccountId, "imessage.link.create", { number: newSender() })).toMatchObject({
      error: { category: "unavailable_configuration" },
      ok: false,
    });
    expect(await im.status(hostAccountId)).toMatchObject({ state: "none" });
  });

  // WhatsApp registers the number too, but SMS takes none (guest-whatsapp-link D3, sms-channel design 5).
  it("asks SMS for no number and registers nothing", async () => {
    const hostAccountId = await newHostAccount(db);
    const before = photon.registered.length;
    expect((await im.command(hostAccountId, "imessage.link.create", { channel: "sms", consentVersion: SMS_CONSENT_VERSION })).ok).toBe(true);
    expect(await im.command(hostAccountId, "imessage.link.create", { channel: "sms", consentVersion: SMS_CONSENT_VERSION, number: newSender() })).toMatchObject({ ok: false });
    expect(photon.registered.length).toBe(before);
  });
});

describe("linking by a host-sent code", () => {
  it("shows the code and the exact message, and binds the arriving sender at once", async () => {
    const hostAccountId = await newHostAccount(db);
    const sender = newSender();
    const pending = await pendingCode(hostAccountId);

    expect(pending).toMatchObject({ lineNumber: "+15550001111", message: `Link my Find Me a Time account: ${pending.code}` });
    expect(pending.code).toMatch(/^FMAT-[0-9A-HJKMNP-TV-Z]{10}$/);

    const arrival = await im.deliver({ sender, text: pending.message });
    expect(arrival.outcome).toBe("link_received");
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ sender_hash: imessageHash(testTokenKey, "sender", sender), state: "active" });
    const [link] = await db<{ state: string }[]>`select state from app.imessage_links where host_account_id = ${hostAccountId}`;
    expect(link!.state).toBe("linked");
    // No "go back to your browser" reply: the linked message is the only one, and
    // the card shows the sender by its last four digits (link-on-code D4).
    expect(await im.outbox({ hostAccountId, kind: "link_received" })).toHaveLength(0);
    // Linking also queues the line's contact card after the welcome (D22).
    expect(await im.status(hostAccountId)).toMatchObject({ contactCard: { state: "queued" }, delivery: null, sender: `•••• ${sender.slice(-4)}`, state: "linked" });
    expect(await im.outbox({ hostAccountId, kind: "contact_card" })).toHaveLength(1);

    const [linked] = await im.outbox({ hostAccountId, kind: "linked" });
    const { sent } = await im.send(linked!.id);
    expect(sent[0]!.recipient).toEqual({ address: sender, spaceId: `any;-;${sender}` });
    expect(textOf(sent)).toEqual([
      `❓ You're connected to Find Me a Time. 4 quick steps, about 2 minutes: calendar, meeting hours, where you meet and open times.\n\n❓ 1/4 · Calendar\nConnect Google Calendar: ${calendarConnectUrl("http://localhost:3000")}\n${PERMISSION_REASONS.en.googleSignIn}`,
    ]);
  });

  it("welcomes a host still setting up into setup, Calendar first, and tells a ready host what Thyme can do", async () => {
    const welcomeOf = async (hostAccountId: string) => {
      await linkedHost(hostAccountId);
      const [linked] = await im.outbox({ hostAccountId, kind: "linked" });
      return textOf((await im.send(linked!.id)).sent);
    };
    expect(await welcomeOf(await newHostAccount(db))).toEqual([LINK_TEXTS.welcomeCalendar(calendarConnectUrl("http://localhost:3000"))]);

    const calendarOnly = await newHostAccount(db);
    await recordGoogleGrant(db, testTokenKey, {
      hostAccountId: calendarOnly, grantedScopes: [...GOOGLE_CALENDAR_SCOPES], refreshToken: "calendar-only",
    });
    expect(await welcomeOf(calendarOnly)).toEqual([`${SETUP_OVERVIEW.en}\n${channelReplies("en").onboarding.rolesNeeded}`]);

    // A Google grant that still cannot use Calendar says why (#407).
    const unticked = await newHostAccount(db);
    await recordGoogleGrant(db, testTokenKey, { hostAccountId: unticked, grantedScopes: [], refreshToken: "identity-only" });
    expect(await welcomeOf(unticked)).toEqual([LINK_TEXTS.welcomeCalendar(calendarConnectUrl("http://localhost:3000"), "not_granted")]);
    const noToken = await newHostAccount(db);
    await recordGoogleGrant(db, testTokenKey, { hostAccountId: noToken, grantedScopes: [...GOOGLE_CALENDAR_SCOPES], refreshToken: null });
    expect(await welcomeOf(noToken)).toEqual([LINK_TEXTS.welcomeCalendar(calendarConnectUrl("http://localhost:3000"), "no_lasting_access")]);
    const ended = await newHostAccount(db);
    await recordGoogleGrant(db, testTokenKey, { hostAccountId: ended, grantedScopes: [...GOOGLE_CALENDAR_SCOPES], refreshToken: "revoked" });
    await markGoogleGrantInvalid(db, ended);
    expect(await welcomeOf(ended)).toEqual([LINK_TEXTS.welcomeCalendar(calendarConnectUrl("http://localhost:3000"), "ended")]);

    const ready = await newHostAccount(db);
    await makeHostReady(db, ready);
    expect(await welcomeOf(ready)).toEqual(["Linked. Send help for what I can do here."]);
  });

  it("refuses an unknown, expired, replayed or group code and voids the attempt it names", async () => {
    const hostAccountId = await newHostAccount(db);
    const unknownSender = newSender();
    expect((await im.deliver({ sender: unknownSender, text: generateLinkCode() })).outcome).toBe("link_refused");

    const expired = await pendingCode(hostAccountId);
    await db`update app.imessage_links set expires_at = now() - interval '1 second' where host_account_id = ${hostAccountId} and state = 'pending'`;
    expect((await im.deliver({ sender: newSender(), text: expired.message })).outcome).toBe("link_refused");
    expect(await im.status(hostAccountId)).toMatchObject({ state: "none" });

    // A code posted in a group conversation voids its attempt, with no reply into the group.
    const group = await pendingCode(hostAccountId);
    const groupSender = newSender();
    expect((await im.deliver({ sender: groupSender, spaceType: "group", text: group.message })).outcome).toBe("link_refused");
    expect(await im.status(hostAccountId)).toMatchObject({ state: "none" });
    expect(await im.outbox({ recipientHash: imessageHash(testTokenKey, "sender", groupSender) })).toHaveLength(0);

    // The message that linked a sender, sent again by that sender, changes nothing
    // and gets no refusal; from anyone else it binds nothing and is refused.
    const { hostAccountId: linkedId, message, sender } = await linkedHost();
    const binding = await im.bindingOf(linkedId);
    expect((await im.deliver({ sender, text: message })).outcome).toBe("link_received");
    expect(await im.outbox({ kind: "link_refused", recipientHash: imessageHash(testTokenKey, "sender", sender) })).toHaveLength(0);
    const other = newSender();
    expect((await im.deliver({ sender: other, text: message })).outcome).toBe("link_refused");
    expect(await im.bindingOf(linkedId)).toMatchObject({ id: binding!.id, state: "active" });
  });

  it("treats the same sender sending the code again as the same arrival", async () => {
    const hostAccountId = await newHostAccount(db);
    const sender = newSender();
    const { message } = await pendingCode(hostAccountId);
    await im.deliver({ sender, text: message });
    expect((await im.deliver({ sender, text: message })).outcome).toBe("link_received");
    expect(await im.status(hostAccountId)).toMatchObject({ state: "linked" });
    const bindings = await db`select id from app.imessage_bindings where host_account_id = ${hostAccountId}`;
    expect(bindings).toHaveLength(1);
    expect(await im.outbox({ hostAccountId, kind: "linked" })).toHaveLength(1);
  });

  // A code that leaks before its owner uses it links whoever sends it first
  // (link-on-code D3); Not my number on the card is imessage.unlink (D2).
  it("lets the host unlink a sender a leaked code linked, and link their own with a new code", async () => {
    const hostAccountId = await newHostAccount(db);
    const stranger = newSender();
    const leaked = await pendingCode(hostAccountId);
    expect((await im.deliver({ sender: stranger, text: leaked.message })).outcome).toBe("link_received");
    expect(await im.status(hostAccountId)).toMatchObject({ sender: `•••• ${stranger.slice(-4)}`, state: "linked" });

    expect(await im.command(hostAccountId, "imessage.unlink")).toMatchObject({ ok: true, result: { unlinked: true } });
    expect(await im.status(hostAccountId)).toMatchObject({ state: "none" });
    expect((await im.outbox({ hostAccountId, kind: "linked" }))[0]).toMatchObject({ state: "suppressed" });

    const own = newSender();
    const fresh = await pendingCode(hostAccountId);
    expect((await im.deliver({ sender: own, text: fresh.message })).outcome).toBe("link_received");
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ sender_hash: imessageHash(testTokenKey, "sender", own), state: "active" });
  });

  it("refuses a code for a host who is no longer active, and binds nothing", async () => {
    const hostAccountId = await newHostAccount(db);
    const { message } = await pendingCode(hostAccountId);
    await db`update app.host_accounts set status = 'suspended' where id = ${hostAccountId}`;
    const sender = newSender();
    expect((await im.deliver({ sender, text: message })).outcome).toBe("link_refused");
    expect(await im.bindingOf(hostAccountId)).toBeNull();
    const [link] = await db<{ state: string }[]>`select state from app.imessage_links where host_account_id = ${hostAccountId}`;
    expect(link!.state).toBe("voided");
  });

  it("sends one refusal per sender per day", async () => {
    const sender = newSender();
    await im.deliver({ sender, text: generateLinkCode() });
    await im.deliver({ sender, text: generateLinkCode() });
    expect(await im.outbox({ kind: "link_refused", recipientHash: imessageHash(testTokenKey, "sender", sender) })).toHaveLength(1);
  });

  it("keeps a sender bound to one host: another host's code is voided and the binding unchanged", async () => {
    const { hostAccountId: first, sender } = await linkedHost();
    const second = await newHostAccount(db);
    const pending = await pendingCode(second);

    expect((await im.deliver({ sender, text: pending.message })).outcome).toBe("link_refused");
    expect(await im.status(second)).toMatchObject({ state: "none" });
    expect(await im.bindingOf(first)).toMatchObject({ state: "active" });
  });

  it("limits codes to five an hour and replays an exact retry", async () => {
    const hostAccountId = await newHostAccount(db);
    const first = await im.command(hostAccountId, "imessage.link.create", { number: "+15557654321" }, "retry-1");
    const replay = await im.command(hostAccountId, "imessage.link.create", { number: "+15557654321" }, "retry-1");
    expect(replay).toMatchObject({ ok: true, replayed: true });
    expect(first.ok && replay.ok && first.result).toEqual(replay.ok && replay.result);

    for (let index = 0; index < 4; index += 1) expect((await im.command(hostAccountId, "imessage.link.create", { number: newSender() })).ok).toBe(true);
    expect(await im.command(hostAccountId, "imessage.link.create", { number: newSender() })).toMatchObject({ error: { category: "rate_limited" }, ok: false });
  });
});

describe("the fallback code", () => {
  async function codeSentTo(hostAccountId: string, number: string) {
    const sent = await im.command(hostAccountId, "imessage.link.send_code", { number });
    expect(sent.ok).toBe(true);
    const rows = await im.outbox({ hostAccountId, kind: "fallback_code" });
    const { sent: sends } = await im.send(rows.at(-1)!.id);
    return /(\d{6})/.exec(textOf(sends)[0] ?? "")![1]!;
  }

  it("sends a code the browser never sees, and binds the number when it is typed back", async () => {
    const hostAccountId = await newHostAccount(db);
    const number = newSender();
    expect(await im.command(hostAccountId, "imessage.link.send_code", { number: "12345" })).toMatchObject({ error: { category: "invalid_input" } });

    const code = await codeSentTo(hostAccountId, number);
    const status = await im.status(hostAccountId);
    expect(status).toMatchObject({ number: number, send: "sent", sendsLeft: 2, state: "fallback" });
    expect(JSON.stringify(status)).not.toContain(code);

    const verified = await im.command(hostAccountId, "imessage.link.verify_code", { code });
    expect(verified).toMatchObject({ ok: true, result: { status: "linked" } });
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ sender_hash: imessageHash(testTokenKey, "sender", number), space_ciphertext: null, state: "active" });
  });

  it("spaces and limits resends and voids the code after five wrong entries", async () => {
    const hostAccountId = await newHostAccount(db);
    const number = newSender();
    const code = await codeSentTo(hostAccountId, number);
    expect(await im.command(hostAccountId, "imessage.link.send_code", { number })).toMatchObject({ error: { category: "rate_limited" } });
    expect(await im.command(hostAccountId, "imessage.link.send_code", { resend: true })).toMatchObject({ error: { category: "rate_limited" } });

    const wrong = code === "000000" ? "111111" : "000000";
    for (let left = 4; left >= 0; left -= 1) {
      expect(await im.command(hostAccountId, "imessage.link.verify_code", { code: wrong })).toMatchObject({ result: { attemptsLeft: left, status: "wrong" } });
    }
    expect(await im.command(hostAccountId, "imessage.link.verify_code", { code })).toMatchObject({ error: { category: "stale_revision" } });
    expect(await im.bindingOf(hostAccountId)).toBeNull();
  });

  it("resends to the open attempt's number after the spacing, with a new code", async () => {
    const hostAccountId = await newHostAccount(db);
    const number = newSender();
    const first = await codeSentTo(hostAccountId, number);
    await db`update app.imessage_links set last_sent_at = now() - interval '61 seconds' where host_account_id = ${hostAccountId} and state = 'pending'`;
    expect((await im.command(hostAccountId, "imessage.link.send_code", { resend: true })).ok).toBe(true);
    const rows = await im.outbox({ hostAccountId, kind: "fallback_code" });
    const { sent } = await im.send(rows.at(-1)!.id);
    expect(sent[0]!.recipient.address).toBe(number);
    expect(await im.status(hostAccountId)).toMatchObject({ sendsLeft: 1 });
    expect(await im.command(hostAccountId, "imessage.link.verify_code", { code: first })).toMatchObject({ result: { status: "wrong" } });
  });

  it("caps sends per host and per line", async () => {
    const hostAccountId = await newHostAccount(db);
    expect(await im.command(hostAccountId, "imessage.link.send_code", { number: newSender() }, undefined, 0)).toMatchObject({
      error: { category: "rate_limited" },
    });
    for (let index = 0; index < 5; index += 1) {
      expect((await im.command(hostAccountId, "imessage.link.send_code", { number: newSender() })).ok).toBe(true);
    }
    expect(await im.command(hostAccountId, "imessage.link.send_code", { number: newSender() })).toMatchObject({ error: { category: "rate_limited" } });
  });

  it("sends nothing to a number another host has linked, shows it sent, and counts it", async () => {
    const { sender } = await linkedHost();
    const other = await newHostAccount(db);
    expect((await im.command(other, "imessage.link.send_code", { number: sender })).ok).toBe(true);
    expect(await im.outbox({ hostAccountId: other, kind: "fallback_code" })).toEqual([expect.objectContaining({ state: "suppressed" })]);
    expect(await im.status(other)).toMatchObject({ send: "sent", state: "fallback" });
    expect(photon.sentTo(sender)).toHaveLength(0);
  });
});

describe("unlinking and the contact card", () => {
  it("makes an unlink wait for a message already being processed", async () => {
    const { hostAccountId, sender } = await linkedHost();
    const holder = db.begin(async (tx) => {
      await lockActiveBindingOfSender(tx, imessageHash(testTokenKey, "sender", sender));
      await new Promise((resolve) => setTimeout(resolve, 600));
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const started = Date.now();
    const unlinked = await im.command(hostAccountId, "imessage.unlink");
    await holder;
    expect(unlinked).toMatchObject({ ok: true, result: { unlinked: true } });
    expect(Date.now() - started).toBeGreaterThan(300);
  });

  it("unlinks in the database only and suppresses what was not sent", async () => {
    const { hostAccountId } = await linkedHost();
    const [linked] = await im.outbox({ hostAccountId, kind: "linked" });
    expect(linked!.state).toBe("queued");

    expect(await im.command(hostAccountId, "imessage.unlink")).toMatchObject({ ok: true, result: { unlinked: true } });
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ state: "unlinked" });
    expect((await im.outbox({ hostAccountId, kind: "linked" }))[0]).toMatchObject({ state: "suppressed" });
    expect(await im.status(hostAccountId)).toMatchObject({ state: "none" });
  });

  it("queues one contact card after linking and refuses another while it is on its way", async () => {
    const { hostAccountId } = await linkedHost();
    // Linking queued the card after the welcome (D22); another waits for it.
    expect(await im.status(hostAccountId)).toMatchObject({ contactCard: { state: "queued" } });
    expect(await im.command(hostAccountId, "imessage.contact_card.share")).toMatchObject({ error: { category: "rate_limited" } });

    const [card] = await im.outbox({ hostAccountId, kind: "contact_card" });
    expect(textOf((await im.send(card!.id)).sent)).toEqual(["[contact_card]"]);
    expect(await im.status(hostAccountId)).toMatchObject({ contactCard: { state: "sent" } });

    // Once that card has a final outcome, the host may share again.
    photon.nextSend({ category: "provider_rejected", status: 400 });
    expect((await im.command(hostAccountId, "imessage.contact_card.share")).ok).toBe(true);
    const cards = await im.outbox({ hostAccountId, kind: "contact_card" });
    expect(cards).toHaveLength(2);
    await im.send(cards[1]!.id);
    expect(await im.status(hostAccountId)).toMatchObject({ contactCard: { state: "failed" } });
    expect((await im.command(hostAccountId, "imessage.contact_card.share")).ok).toBe(true);
    expect(await im.outbox({ hostAccountId, kind: "contact_card" })).toHaveLength(3);

    const unlinked = await newHostAccount(db);
    expect(await im.command(unlinked, "imessage.contact_card.share")).toMatchObject({ error: { category: "invalid_input" } });
  });

  it("shows the latest failed message to the linked conversation", async () => {
    const { hostAccountId } = await linkedHost();
    const [linked] = await im.outbox({ hostAccountId, kind: "linked" });
    photon.nextSend({ category: "not_imessage", status: 422 });
    await im.send(linked!.id);
    expect(await im.status(hostAccountId)).toMatchObject({ delivery: { state: "failed" }, state: "linked" });
  });
});
