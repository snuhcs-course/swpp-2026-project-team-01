import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { IMESSAGE_RECEIPT_JOB, receiptSealContext } from "../../lib/server/photon-receiver";
import { readSmsGatewayHealth } from "../../lib/server/sms";
import { receiveSmsWebhook, type SmsReceiverDependencies } from "../../lib/server/sms-receiver";
import { openToken } from "../../lib/server/token-encryption";
import { testDatabase } from "./support/database";
import { signedSmsGateRequest, smsGateEvents } from "./support/fake-sms-gate";
import { testTokenKey } from "./support/requests";
import { newSmsNumber, setGatewaySeen, smsBound, smsSenderHash, TEST_SMS_NUMBER, TEST_SMS_WEBHOOK_KEY, testSmsConfig } from "./support/sms";

// POST /sms/webhook against the local stack (sms-channel task 3.2): a signed
// inbound text is stored as one receipt and one job before 200, keyed by the
// event ID; a redelivery reuses them and another body under the same ID is
// 409; a bad or stale signature is 401 and an unconfigured channel 404; a long
// text arrives as mms:downloaded; delivery reports annotate accepted rows
// without resending and are dropped for a row still dispatching; heartbeats
// record the gateway's health.

const db = testDatabase();
const URL = "http://127.0.0.1/sms/webhook";
const deps: SmsReceiverDependencies = { config: testSmsConfig("http://127.0.0.1:9"), db, tokenKey: testTokenKey };
const load = () => deps;

afterAll(async () => {
  await db.end();
});

const post = (event: unknown, options: { key?: string; timestamp?: number; dependencies?: SmsReceiverDependencies } = {}) =>
  receiveSmsWebhook(signedSmsGateRequest(URL, options.key ?? TEST_SMS_WEBHOOK_KEY, event, options.timestamp), () => options.dependencies ?? deps);

async function receiptOf(eventId: string) {
  return db<{ id: string; channel: string; webhook_id: string; sender_hash: string; text_ciphertext: string | null; sealed_key_id: string | null }[]>`
    select id, channel, webhook_id, sender_hash, text_ciphertext, sealed_key_id from app.imessage_receipts where message_id = ${`sms:${eventId}`}
  `;
}

async function jobsOf(receiptId: string) {
  return db`select id from app.jobs where kind = ${IMESSAGE_RECEIPT_JOB} and dedupe_key = ${`receipt:${receiptId}`}`;
}

describe("receiveSmsWebhook", () => {
  it("stores one receipt and one job before 200, with a national sender hashed as SMS", async () => {
    const number = newSmsNumber();
    const event = smsGateEvents.received({ message: "What's on tomorrow?", recipient: TEST_SMS_NUMBER, sender: `0${number.slice(3)}` });
    expect((await post(event)).status).toBe(200);

    const [receipt] = await receiptOf(event.id);
    expect(receipt).toMatchObject({ channel: "sms", sender_hash: smsSenderHash(number), webhook_id: "sms-gate" });
    expect(openToken([testTokenKey], { ciphertext: receipt!.text_ciphertext!, keyId: receipt!.sealed_key_id! }, receiptSealContext(receipt!.id))).toBe("What's on tomorrow?");
    expect(await jobsOf(receipt!.id)).toHaveLength(1);

    // A redelivery reuses it; another body under the same ID is refused.
    expect((await post(event)).status).toBe(200);
    expect(await receiptOf(event.id)).toHaveLength(1);
    expect(await jobsOf(receipt!.id)).toHaveLength(1);
    expect((await post({ ...event, payload: { ...event.payload, message: "Something else" } })).status).toBe(409);
    const [unchanged] = await receiptOf(event.id);
    expect(unchanged!.text_ciphertext).toBe(receipt!.text_ciphertext);
  });

  it("stores a long text from mms:downloaded and drops one with no text or for another SIM", async () => {
    const number = newSmsNumber();
    const long = smsGateEvents.downloaded({ body: "내일 오후 세 시에 미팅 가능할까요? ".repeat(5), sender: number });
    expect((await post(long)).status).toBe(200);
    expect(await receiptOf(long.id)).toHaveLength(1);

    const empty = smsGateEvents.downloaded({ body: null, sender: number });
    expect((await post(empty)).status).toBe(200);
    expect(await receiptOf(empty.id)).toHaveLength(0);

    const other = smsGateEvents.received({ message: "hi", recipient: "+821099990000", sender: number });
    expect((await post(other)).status).toBe(200);
    expect(await receiptOf(other.id)).toHaveLength(0);
  });

  it("refuses a bad or stale signature and answers 404 while SMS is not configured", async () => {
    const event = smsGateEvents.received({ message: "hi", sender: newSmsNumber() });
    expect((await post(event, { key: "another-key" })).status).toBe(401);
    expect((await post(event, { timestamp: Math.floor(Date.now() / 1000) - 301 })).status).toBe(401);
    expect((await post(event, { dependencies: { ...deps, config: { ...deps.config, webhookKey: "" } } })).status).toBe(404);
    expect(await receiptOf(event.id)).toHaveLength(0);
    expect((await receiveSmsWebhook(new Request(URL, { body: JSON.stringify(event), method: "POST" }), load)).status).toBe(401);
  });

  it("annotates an accepted row on sms:failed without resending, and drops a report for a row still dispatching", async () => {
    const { bindingId, hostAccountId, number } = await smsBound(db);
    const insert = async (state: string) => {
      const id = randomUUID();
      await db`
        insert into app.imessage_outbox (id, channel, kind, dedupe_key, host_account_id, binding_id, recipient_hash, state, dispatched_at, completed_at)
        values (${id}, 'sms', 'notice', ${`test:${id}`}, ${hostAccountId}, ${bindingId}, ${smsSenderHash(number)}, ${state}, now(),
                ${state === "dispatching" ? null : new Date()})
      `;
      return id;
    };
    const accepted = await insert("accepted");
    const dispatching = await insert("dispatching");
    const jobsBefore = await db`select id from app.jobs where kind = 'imessage_send' and payload ->> 'outboxId' = ${accepted}`;

    expect((await post(smsGateEvents.sent(accepted))).status).toBe(200);
    expect((await post(smsGateEvents.delivered(accepted))).status).toBe(200);
    expect((await post(smsGateEvents.failed(accepted, "RESULT_ERROR_GENERIC_FAILURE"))).status).toBe(200);
    expect((await post(smsGateEvents.failed(dispatching, "RESULT_ERROR_GENERIC_FAILURE"))).status).toBe(200);

    const rows = await db<{ id: string; state: string; delivered_at: Date | null; delivery_failure: string | null }[]>`
      select id, state, delivered_at, delivery_failure from app.imessage_outbox where id in (${accepted}, ${dispatching})
    `;
    expect(rows.find((row) => row.id === accepted)).toMatchObject({ delivered_at: expect.any(Date), delivery_failure: "RESULT_ERROR_GENERIC_FAILURE", state: "accepted" });
    expect(rows.find((row) => row.id === dispatching)).toMatchObject({ delivered_at: null, delivery_failure: null, state: "dispatching" });
    expect(await db`select id from app.jobs where kind = 'imessage_send' and payload ->> 'outboxId' = ${accepted}`).toHaveLength(jobsBefore.length);
    const [binding] = await db<{ state: string }[]>`select state from app.imessage_bindings where id = ${bindingId}`;
    expect(binding!.state).toBe("active");
  });

  it("ends the SMS bindings of a number a failure report says cannot receive SMS", async () => {
    const { bindingId, hostAccountId, number } = await smsBound(db);
    const id = randomUUID();
    await db`
      insert into app.imessage_outbox (id, channel, kind, dedupe_key, host_account_id, binding_id, recipient_hash, state, dispatched_at, completed_at)
      values (${id}, 'sms', 'notice', ${`test:${id}`}, ${hostAccountId}, ${bindingId}, ${smsSenderHash(number)}, 'accepted', now(), now())
    `;
    expect((await post(smsGateEvents.failed(id, "Invalid phone number"))).status).toBe(200);
    const [binding] = await db<{ state: string }[]>`select state from app.imessage_bindings where id = ${bindingId}`;
    expect(binding!.state).toBe("unlinked");
    const [consent] = await db<{ ended_reason: string | null }[]>`select ended_reason from app.sms_consents where binding_id = ${bindingId}`;
    expect(consent!.ended_reason).toBe("failed");
  });

  it("records a heartbeat as the gateway's health", async () => {
    await setGatewaySeen(db, 45);
    expect((await readSmsGatewayHealth(db)).healthy).toBe(false);
    expect((await post(smsGateEvents.ping())).status).toBe(200);
    expect((await readSmsGatewayHealth(db)).healthy).toBe(true);

    // Another device's heartbeat does not count once the device is named.
    await setGatewaySeen(db, 45);
    const named = { ...deps, config: { ...deps.config, deviceId: "the-gateway" } };
    expect((await post(smsGateEvents.started("someone-else"), { dependencies: named })).status).toBe(200);
    expect((await readSmsGatewayHealth(db)).healthy).toBe(false);
    expect((await post(smsGateEvents.started("the-gateway"), { dependencies: named })).status).toBe(200);
    expect((await readSmsGatewayHealth(db)).healthy).toBe(true);
  });
});
