import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SMS_CONSENT_VERSION } from "../../lib/contracts/sms-consent";
import { CHANNEL_REPLIES, SMS_TEXTS } from "../../lib/server/channel-texts";
import { outboxSealContext } from "../../lib/server/imessage-outbox";
import { openToken } from "../../lib/server/token-encryption";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { smsGateEvents } from "./support/fake-sms-gate";
import { hostWithUser, imessageHarness, SMS_CHANNELS } from "./support/imessage";
import { newSender } from "./support/photon";
import { newHostAccount } from "./support/ready-host";
import { testTokenKey } from "./support/requests";
import { newSmsNumber, setGatewaySeen, smsSenderHash, TEST_SMS_NUMBER } from "./support/sms";

// Linking SMS and its keywords against the local stack (sms-channel tasks 4.1,
// 4.3 and 4.5): an attempt needs the current consent version, which it keeps
// with the time; the code texted from a phone binds that number on arrival and
// writes a consent record; a code on another channel voids the attempt; a
// replaced binding closes its record as replaced; a stale gateway offers no SMS;
// STOP, 수신거부, HELP and START are answered by the service for every sender,
// once a day, and never reach Thyme; a linked host's text enters the
// conversation with the [SMS] prefix.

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

beforeEach(async () => {
  await setGatewaySeen(db, 0);
});

async function sentTo(number: string) {
  const rows = await db<{ id: string; kind: string; channel: string; state: string; dedupe_key: string; text_ciphertext: string | null; sealed_key_id: string | null }[]>`
    select id, kind, channel, state, dedupe_key, text_ciphertext, sealed_key_id from app.imessage_outbox
    where recipient_hash = ${smsSenderHash(number)} order by created_at
  `;
  return rows.map((row) => ({
    channel: row.channel,
    kind: row.kind,
    state: row.state,
    text: row.text_ciphertext ? openToken([testTokenKey], { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id! }, outboxSealContext(row.id)) : null,
  }));
}

async function consentsOf(number: string) {
  return db<{ role: string; consent_version: string; consented_at: Date; ended_at: Date | null; ended_reason: string | null }[]>`
    select role, consent_version, consented_at, ended_at, ended_reason from app.sms_consents where sender_hash = ${smsSenderHash(number)} order by created_at
  `;
}

describe("linking SMS by a host-sent code after consent", () => {
  it("refuses an attempt without the current consent version and issues no code", async () => {
    const hostAccountId = await newHostAccount(db);
    expect((await im.command(hostAccountId, "imessage.link.create", { channel: "sms" })).ok).toBe(false);
    expect((await im.command(hostAccountId, "imessage.link.create", { channel: "sms", consentVersion: "old-version" })).ok).toBe(false);
    expect(await db`select id from app.imessage_links where host_account_id = ${hostAccountId}`).toHaveLength(0);
  });

  it("keeps the consent with the attempt, binds the number on arrival and writes the consent record", async () => {
    const hostAccountId = await newHostAccount(db);
    const number = newSmsNumber();
    const before = new Date();
    const { outcome } = await im.linkSms(hostAccountId, number);
    expect(outcome).toBe("link_received");

    const [link] = await db<{ sms_consent_version: string; sms_consent_at: Date; state: string }[]>`
      select sms_consent_version, sms_consent_at, state from app.imessage_links where host_account_id = ${hostAccountId}
    `;
    expect(link).toMatchObject({ sms_consent_version: SMS_CONSENT_VERSION, state: "linked" });
    expect(link!.sms_consent_at.getTime()).toBeGreaterThanOrEqual(before.getTime() - 1000);
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ channel: "sms", sender_hash: smsSenderHash(number), state: "active" });
    expect(await im.status(hostAccountId, SMS_CHANNELS)).toMatchObject({ channel: "sms", lineNumber: TEST_SMS_NUMBER, sender: `•••• ${number.slice(-4)}`, state: "linked" });
    expect(await consentsOf(number)).toEqual([expect.objectContaining({ consent_version: SMS_CONSENT_VERSION, ended_at: null, role: "host" })]);
    expect((await sentTo(number)).map((row) => [row.channel, row.kind])).toEqual([["sms", "linked"]]);
  });

  it("voids an SMS attempt whose code arrives on another channel", async () => {
    const hostAccountId = await newHostAccount(db);
    expect((await im.command(hostAccountId, "imessage.link.create", { channel: "sms", consentVersion: SMS_CONSENT_VERSION })).ok).toBe(true);
    const pending = await im.status(hostAccountId, SMS_CHANNELS);
    if (pending.state !== "pending") throw new Error("Expected a pending SMS code.");
    expect((await im.deliver({ sender: newSender(), text: pending.message })).outcome).toBe("link_refused");
    const [link] = await db<{ state: string }[]>`select state from app.imessage_links where host_account_id = ${hostAccountId}`;
    expect(link!.state).toBe("voided");
    expect(await im.bindingOf(hostAccountId)).toBeNull();
  });

  it("closes the consent record as replaced when the host links another channel", async () => {
    const hostAccountId = await newHostAccount(db);
    const number = newSmsNumber();
    await im.linkSms(hostAccountId, number);
    await im.link(hostAccountId);
    expect(await consentsOf(number)).toEqual([expect.objectContaining({ ended_at: expect.any(Date), ended_reason: "replaced" })]);
  });

  it("closes the record as unlinked on Not my number, and keeps it past the 30-day deletion", async () => {
    const hostAccountId = await newHostAccount(db);
    const number = newSmsNumber();
    await im.linkSms(hostAccountId, number);
    expect((await im.command(hostAccountId, "imessage.unlink")).ok).toBe(true);
    expect(await consentsOf(number)).toEqual([expect.objectContaining({ ended_reason: "unlinked" })]);

    // 60 days later the attempt and the binding are deleted; the consent record stays.
    await db`update app.imessage_links set ended_at = now() - interval '60 days' where host_account_id = ${hostAccountId}`;
    await db`update app.imessage_bindings set ended_at = now() - interval '60 days' where host_account_id = ${hostAccountId}`;
    await db`update app.sms_consents set ended_at = now() - interval '60 days' where sender_hash = ${smsSenderHash(number)}`;
    await db`select app.cleanup_imessage_records(10000)`;
    expect(await db`select id from app.imessage_links where host_account_id = ${hostAccountId}`).toHaveLength(0);
    expect(await consentsOf(number)).toEqual([expect.objectContaining({ consent_version: SMS_CONSENT_VERSION, ended_reason: "unlinked" })]);
  });

  it("offers no SMS and refuses a code while the gateway is stale", async () => {
    await setGatewaySeen(db, 31);
    const hostAccountId = await newHostAccount(db);
    const status = await im.status(hostAccountId, SMS_CHANNELS);
    expect(status.state === "none" && status.channels.sms).toBeFalsy();
    const refused = await im.command(hostAccountId, "imessage.link.create", { channel: "sms", consentVersion: SMS_CONSENT_VERSION });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.category).toBe("unavailable_configuration");
  });
});

describe("SMS keywords", () => {
  it("ends the binding on STOP, suppresses queued texts and sends one confirmation, once a day", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const number = newSmsNumber();
    await im.linkSms(hostAccountId, number);
    const [linked] = await db<{ id: string }[]>`select id from app.imessage_outbox where recipient_hash = ${smsSenderHash(number)} and kind = 'linked'`;

    expect((await im.deliverSms(smsGateEvents.received({ message: "STOP", sender: number })))?.outcome).toBe("command");
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ state: "unlinked" });
    const [welcome] = await db<{ state: string }[]>`select state from app.imessage_outbox where id = ${linked!.id}`;
    expect(welcome!.state).toBe("suppressed");
    expect(await consentsOf(number)).toEqual([expect.objectContaining({ ended_reason: "opted_out" })]);

    expect((await im.deliverSms(smsGateEvents.received({ message: "stop", sender: number })))?.outcome).toBe("ignored");
    expect((await sentTo(number)).filter((row) => row.kind === "command")).toEqual([{ channel: "sms", kind: "command", state: "queued", text: SMS_TEXTS.optOut }]);
    expect(await im.inputsOf(hostAccountId)).toHaveLength(0);
  });

  it("handles 수신거부 exactly as STOP", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const number = newSmsNumber();
    await im.linkSms(hostAccountId, number);
    expect((await im.deliverSms(smsGateEvents.received({ message: " 수신거부 ", sender: number })))?.outcome).toBe("command");
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ state: "unlinked" });
    expect((await sentTo(number)).at(-1)).toMatchObject({ kind: "command", text: SMS_TEXTS.optOut });
  });

  it("ends a number's host and guest bindings together with one confirmation", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const number = newSmsNumber();
    await im.linkSms(hostAccountId, number);
    const [request] = await db<{ id: string }[]>`
      insert into app.requests (host_account_id, requester_name, contact_email, expires_at)
      values (${hostAccountId}, 'Guest', 'guest@example.test', now() + interval '7 days') returning id
    `;
    const [guest] = await db<{ id: string }[]>`
      insert into app.requester_imessage_bindings (request_id, channel, sender_hash, sender_ciphertext, sealed_key_id)
      values (${request!.id}, 'sms', ${smsSenderHash(number)}, 'sealed', ${testTokenKey.id}) returning id
    `;
    expect((await im.deliverSms(smsGateEvents.received({ message: "Unsubscribe", sender: number })))?.outcome).toBe("command");
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ state: "unlinked" });
    const [ended] = await db<{ state: string }[]>`select state from app.requester_imessage_bindings where id = ${guest!.id}`;
    expect(ended!.state).toBe("unlinked");
    expect((await sentTo(number)).filter((row) => row.kind === "command")).toHaveLength(1);
  });

  it("answers HELP and START with fixed texts, to a linked host and to a stranger, without a turn", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const number = newSmsNumber();
    await im.linkSms(hostAccountId, number);
    expect((await im.deliverSms(smsGateEvents.received({ message: "HELP", sender: number })))?.outcome).toBe("command");
    expect((await im.deliverSms(smsGateEvents.received({ message: "도움말", sender: number })))?.outcome).toBe("ignored");
    expect((await sentTo(number)).at(-1)).toMatchObject({ kind: "command", text: SMS_TEXTS.help });
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ state: "active" });
    expect(await im.inputsOf(hostAccountId)).toHaveLength(0);

    const stranger = newSmsNumber();
    expect((await im.deliverSms(smsGateEvents.received({ message: "START", sender: stranger })))?.outcome).toBe("command");
    expect((await im.deliverSms(smsGateEvents.received({ message: "STOP", sender: stranger })))?.outcome).toBe("command");
    expect((await sentTo(stranger)).map((row) => row.text)).toEqual([SMS_TEXTS.start, SMS_TEXTS.optOut]);
  });
});

describe("SMS conversation", () => {
  it("forwards a linked host's text with the [SMS] prefix and answers an unlinked sender once", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const number = newSmsNumber();
    await im.linkSms(hostAccountId, number);
    expect((await im.deliverSms(smsGateEvents.received({ message: "What's on tomorrow?", sender: number })))?.outcome).toBe("forwarded");
    expect((await im.inputsOf(hostAccountId)).map((input) => input.message)).toEqual(["[SMS] What's on tomorrow?"]);
    // No read mark, typing or tapback rows on SMS.
    expect(await db`select id from app.imessage_outbox where recipient_hash = ${smsSenderHash(number)} and kind = 'signal'`).toHaveLength(0);
    expect((await im.deliverSms(smsGateEvents.received({ message: "thanks!", sender: number })))?.outcome).toBe("ignored");

    const stranger = newSmsNumber();
    expect((await im.deliverSms(smsGateEvents.received({ message: "hello", sender: stranger })))?.outcome).toBe("unlinked_reply");
    expect((await im.deliverSms(smsGateEvents.received({ message: "hello again", sender: stranger })))?.outcome).toBe("ignored");
    expect((await sentTo(stranger)).map((row) => row.text)).toEqual([CHANNEL_REPLIES.en.unlinked.sms]);
  });
});
