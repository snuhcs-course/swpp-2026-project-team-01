import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REQUESTER_IMESSAGE_OPERATIONS } from "../../lib/contracts/requester-imessage";
import { SMS_CONSENT_VERSION } from "../../lib/contracts/sms-consent";
import { type CommandDefinition, runCommand } from "../../lib/server/commands";
import { openSmsConnect, readConnectAttempt, sealConnectLink } from "../../lib/server/connect-link";
import { readConnectLink } from "../../lib/server/connect-link-routes";
import { claimStartedLink, readStartStatus, type StartOptions, startImessageLink } from "../../lib/server/imessage-start";
import type { ImessageRouteDependencies } from "../../lib/server/imessage-routes";
import { createRequesterImessageLinkCommand, readRequesterImessageStatus } from "../../lib/server/requester-imessage-links";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { smsGateEvents } from "./support/fake-sms-gate";
import { imessageHarness, TEST_TELEGRAM_BOT } from "./support/imessage";
import { newSender, TEST_LINE, TEST_WHATSAPP_NUMBER } from "./support/photon";
import { makeHostReady, newHostAccount } from "./support/ready-host";
import { createTestRequest, testTokenKey } from "./support/requests";
import { newSmsNumber, setGatewaySeen, smsSenderHash, TEST_SMS_NUMBER } from "./support/sms";

// The SMS start before sign-in and guest SMS against the local stack
// (sms-channel tasks 4.2 and 4.6): /?flow=sms needs the consent before any
// code, records the arriving number, and binds it with its consent at sign-in;
// a guest links a request by SMS from the booking page with the same consent,
// a code on another channel voids the attempt, an SMS link replaces a Telegram
// one, the guest's text reaches the requester discussion marked [SMS], and STOP
// ends it; the agent's SMS connect link creates nothing until the box is ticked.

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

const options = {
  lineNumber: TEST_LINE,
  registrar: im.registrar,
  smsNumber: TEST_SMS_NUMBER,
  telegramUsername: TEST_TELEGRAM_BOT,
  tokenKey: testTokenKey,
  tokenKeys: [testTokenKey],
  whatsappNumber: TEST_WHATSAPP_NUMBER,
};
const create = createRequesterImessageLinkCommand(options) as unknown as CommandDefinition<unknown, unknown>;

function asGuest(requestId: string, input: unknown) {
  return runCommand({ authenticate: async () => ({ id: requestId, kind: "requester_request" }), db }, create, { input, resourceId: requestId, retryKey: randomUUID() });
}

function status(requestId: string) {
  return readRequesterImessageStatus(db, [testTokenKey], requestId, TEST_LINE, TEST_WHATSAPP_NUMBER, TEST_TELEGRAM_BOT, TEST_SMS_NUMBER);
}

async function bindingOf(requestId: string) {
  const [row] = await db<{ id: string; channel: string; state: string; sender_hash: string }[]>`
    select id, channel, state, sender_hash from app.requester_imessage_bindings where request_id = ${requestId} order by created_at desc limit 1
  `;
  return row ?? null;
}

async function linkedSmsGuest(number = newSmsNumber()) {
  const request = await createTestRequest(db);
  await makeHostReady(db, request.hostAccountId, { displayName: "Ada Lovelace" });
  expect((await asGuest(request.requestId, { channel: "sms", consentVersion: SMS_CONSENT_VERSION })).ok).toBe(true);
  const pending = await status(request.requestId);
  if (pending.state !== "pending") throw new Error(`Expected a pending code, got ${pending.state}.`);
  expect(pending).toMatchObject({ channel: "sms", lineNumber: TEST_SMS_NUMBER });
  expect((await im.deliverSms(smsGateEvents.received({ message: pending.message, sender: number })))?.outcome).toBe("link_received");
  return { ...request, number };
}

describe("the SMS start before sign-in", () => {
  const start: StartOptions = { lineNumber: TEST_LINE, registrar: im.registrar, smsNumber: TEST_SMS_NUMBER, tokenKey: testTokenKey, tokenKeys: [testTokenKey] };
  const source = () => randomBytes(32).toString("hex");

  it("issues no code without consent and records nothing", async () => {
    const browser = randomBytes(32).toString("base64url");
    await expect(startImessageLink(db, start, browser, source(), "sms")).rejects.toMatchObject({ category: "invalid_input" });
    expect(await readStartStatus(db, start, browser)).toMatchObject({ state: "none" });
  });

  it("binds the texted number to the host who signs in, with the consent kept", async () => {
    const browser = randomBytes(32).toString("base64url");
    await startImessageLink(db, start, browser, source(), "sms", "", SMS_CONSENT_VERSION);
    const pending = await readStartStatus(db, start, browser);
    if (pending.state !== "pending") throw new Error("Expected a pending SMS code.");
    expect(pending).toMatchObject({ channel: "sms", lineNumber: TEST_SMS_NUMBER });

    const number = newSmsNumber();
    expect((await im.deliverSms(smsGateEvents.received({ message: pending.message, sender: number })))?.outcome).toBe("link_received");
    expect(await readStartStatus(db, start, browser)).toMatchObject({ channel: "sms", state: "received" });

    const hostAccountId = await newHostAccount(db);
    expect(await claimStartedLink(db, { origin: "http://localhost:3000", tokenKey: testTokenKey, tokenKeys: [testTokenKey] }, hostAccountId, browser)).toBe(true);
    expect(await im.bindingOf(hostAccountId)).toMatchObject({ channel: "sms", sender_hash: smsSenderHash(number), state: "active" });
    const [consent] = await db<{ consent_version: string; role: string }[]>`select consent_version, role from app.sms_consents where sender_hash = ${smsSenderHash(number)}`;
    expect(consent).toEqual({ consent_version: SMS_CONSENT_VERSION, role: "host" });
  });
});

describe("guest SMS linking", () => {
  it("offers SMS while the gateway is healthy, and needs the consent for a code", async () => {
    const request = await createTestRequest(db);
    expect(await status(request.requestId)).toMatchObject({ smsNumber: TEST_SMS_NUMBER, state: "none" });
    expect(await asGuest(request.requestId, { channel: "sms" })).toMatchObject({ ok: false });
    expect(await asGuest(request.requestId, { channel: "sms", consentVersion: "v0" })).toMatchObject({ error: { category: "invalid_input" }, ok: false });
    expect(await db`select id from app.imessage_links where request_id = ${request.requestId}`).toHaveLength(0);

    await setGatewaySeen(db, 31);
    expect(await status(request.requestId)).not.toHaveProperty("smsNumber");
    expect(await asGuest(request.requestId, { channel: "sms", consentVersion: SMS_CONSENT_VERSION })).toMatchObject({ error: { category: "unavailable_configuration" }, ok: false });
  });

  it("binds the number on arrival with a guest consent record, and shows it masked", async () => {
    const { number, requestId } = await linkedSmsGuest();
    expect(await bindingOf(requestId)).toMatchObject({ channel: "sms", sender_hash: smsSenderHash(number), state: "active" });
    expect(await status(requestId)).toMatchObject({ channel: "sms", sender: `•••• ${number.slice(-4)}`, state: "linked" });
    const [consent] = await db<{ role: string; consent_version: string }[]>`select role, consent_version from app.sms_consents where sender_hash = ${smsSenderHash(number)}`;
    expect(consent).toEqual({ consent_version: SMS_CONSENT_VERSION, role: "guest" });
    expect((await im.outbox({ recipientHash: smsSenderHash(number) })).map((row) => row.kind)).toEqual(["linked"]);
  });

  it("voids a guest SMS attempt whose code arrives on iMessage", async () => {
    const request = await createTestRequest(db);
    expect((await asGuest(request.requestId, { channel: "sms", consentVersion: SMS_CONSENT_VERSION })).ok).toBe(true);
    const pending = await status(request.requestId);
    if (pending.state !== "pending") throw new Error("Expected a pending code.");
    expect((await im.deliver({ sender: newSender(), text: pending.message })).outcome).toBe("link_refused");
    expect(await bindingOf(request.requestId)).toBeNull();
    const [link] = await db<{ state: string }[]>`select state from app.imessage_links where request_id = ${request.requestId}`;
    expect(link!.state).toBe("voided");
  });

  it("replaces a Telegram guest binding", async () => {
    const request = await createTestRequest(db);
    const [telegram] = await db<{ id: string }[]>`
      insert into app.requester_imessage_bindings (request_id, channel, sender_hash, sender_ciphertext, sealed_key_id)
      values (${request.requestId}, 'telegram', ${"a".repeat(64)}, 'sealed', ${testTokenKey.id}) returning id
    `;
    expect((await asGuest(request.requestId, { channel: "sms", consentVersion: SMS_CONSENT_VERSION })).ok).toBe(true);
    const pending = await status(request.requestId);
    if (pending.state !== "pending") throw new Error("Expected a pending code.");
    await im.deliverSms(smsGateEvents.received({ message: pending.message, sender: newSmsNumber() }));
    const [ended] = await db<{ state: string }[]>`select state from app.requester_imessage_bindings where id = ${telegram!.id}`;
    expect(ended!.state).toBe("unlinked");
    expect(await bindingOf(request.requestId)).toMatchObject({ channel: "sms", state: "active" });
  });

  it("routes the guest's text into the requester discussion marked [SMS], and ends it on 중지", async () => {
    const { number, requestId } = await linkedSmsGuest();
    expect((await im.deliverSms(smsGateEvents.received({ message: "Can we meet Friday?", sender: number })))?.outcome).toBe("forwarded");
    const inputs = await db<{ message: string }[]>`
      select i.message from app.conversation_inputs i join app.discussions d on d.id = i.discussion_id
      where d.principal_type = 'requester_request' and d.principal_id = ${requestId}
    `;
    expect(inputs.map((input) => input.message)).toEqual(["[SMS] Can we meet Friday?"]);

    expect((await im.deliverSms(smsGateEvents.received({ message: "중지", sender: number })))?.outcome).toBe("command");
    expect(await bindingOf(requestId)).toMatchObject({ state: "unlinked" });
  });
});

describe("the agent's SMS connect link", () => {
  const deps = () =>
    ({ ...options, appOrigin: "http://localhost:3000", auth: {} as ImessageRouteDependencies["auth"], db, lineDayLimit: 1000 }) as unknown as ImessageRouteDependencies;

  it("creates nothing until the box is ticked, then shows the code and links on arrival", async () => {
    const request = await createTestRequest(db);
    const token = sealConnectLink(testTokenKey, { channel: "sms", issuedAt: Date.now() - 1000, resourceId: request.requestId, role: "requester" });
    expect(openSmsConnect([testTokenKey], token)).toMatchObject({ resourceId: request.requestId });
    expect(await readConnectAttempt(db, [testTokenKey], token)).toBeNull();
    const request_ = new Request("http://localhost:3000/connect/link/x");
    expect(await readConnectLink(deps(), request_, token)).toEqual({ channel: "sms", state: "consent" });
    expect(await db`select id from app.imessage_links where request_id = ${request.requestId}`).toHaveLength(0);

    expect((await asGuest(request.requestId, { channel: "sms", consentVersion: SMS_CONSENT_VERSION })).ok).toBe(true);
    const open = await readConnectLink(deps(), request_, token);
    expect(open).toMatchObject({ state: "open", status: { channel: "sms", state: "pending" } });
    if (open.state !== "open") return;
    await im.deliverSms(smsGateEvents.received({ message: open.status.message, sender: newSmsNumber() }));
    expect(await readConnectLink(deps(), request_, token)).toEqual({ state: "linked" });
  });

  it("closes once its hour has passed", async () => {
    const token = sealConnectLink(testTokenKey, { channel: "sms", issuedAt: Date.now() - 61 * 60_000, resourceId: randomUUID(), role: "requester" });
    expect(openSmsConnect([testTokenKey], token)).toBeNull();
    expect(await readConnectAttempt(db, [testTokenKey], token)).toBeNull();
    expect(REQUESTER_IMESSAGE_OPERATIONS.create).toBe("request.imessage_link.create");
  });
});
