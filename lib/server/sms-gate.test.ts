import { createDecipheriv, pbkdf2Sync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  encryptForSmsGate,
  failureEndsBinding,
  fitsOneSms,
  normalizeSmsNumber,
  parseSmsGateEvent,
  sendsAsMms,
  smsConfigured,
  smsGateClient,
  smsGateConfig,
  smsGateMessage,
  smsGateOutcome,
  smsGateSignature,
  verifySmsGateSignature,
} from "./sms-gate";

// sms-channel task 3.1: the SMS Gate client, webhook verification, event
// parser and number normalization.

const KEY = "webhook-signing-key";
const NUMBER = "+821000000001";
const ROW = "8a3f1d2e-4b5c-4d6e-8f70-112233445566";

function headers(body: string, timestamp: string, signature = smsGateSignature(KEY, body, timestamp)) {
  return new Headers({ "x-signature": signature, "x-timestamp": timestamp });
}

describe("normalizeSmsNumber", () => {
  it("reads a national number as Korean and keeps E.164", () => {
    expect(normalizeSmsNumber("010-1234-5678")).toBe("+821012345678");
    expect(normalizeSmsNumber("01012345678")).toBe("+821012345678");
    expect(normalizeSmsNumber("+1 (555) 000-1111")).toBe("+15550001111");
  });

  it("drops what it cannot read", () => {
    expect(normalizeSmsNumber("1588-0000x")).toBeNull();
    expect(normalizeSmsNumber("821012345678")).toBeNull();
    expect(normalizeSmsNumber("")).toBeNull();
    expect(normalizeSmsNumber(42)).toBeNull();
  });
});

describe("verifySmsGateSignature", () => {
  const now = 1_764_500_000;
  const body = '{"event":"system:ping"}';

  it("accepts the HMAC of the body followed by the timestamp", () => {
    expect(verifySmsGateSignature(KEY, headers(body, String(now)), body, now)).toBe(true);
    expect(verifySmsGateSignature(KEY, headers(body, String(now), smsGateSignature(KEY, body, String(now)).toUpperCase()), body, now)).toBe(true);
  });

  it("refuses a bad signature, another body, a stale timestamp and no key", () => {
    expect(verifySmsGateSignature(KEY, headers(body, String(now), "0".repeat(64)), body, now)).toBe(false);
    expect(verifySmsGateSignature(KEY, headers(body, String(now)), `${body} `, now)).toBe(false);
    expect(verifySmsGateSignature(KEY, headers(body, String(now - 301)), body, now)).toBe(false);
    expect(verifySmsGateSignature(KEY, headers(body, "x"), body, now)).toBe(false);
    expect(verifySmsGateSignature("", headers(body, String(now)), body, now)).toBe(false);
  });
});

describe("parseSmsGateEvent", () => {
  const config = { number: NUMBER };

  it("turns sms:received into a receipt keyed by the event ID, with a national sender in E.164", () => {
    const event = parseSmsGateEvent(
      { event: "sms:received", id: "evt1", payload: { message: "hello", messageId: "7", receivedAt: "2026-11-30T14:00:00.000+09:00", recipient: NUMBER, sender: "010-1234-5678" } },
      config,
    );
    expect(event).toEqual({
      kind: "message",
      message: {
        channel: "sms",
        contentType: "text",
        messageId: "sms:evt1",
        sender: "+821012345678",
        sentAt: new Date("2026-11-30T05:00:00.000Z"),
        spaceId: "+821012345678",
        spaceType: "dm",
        text: "hello",
      },
    });
  });

  it("takes a long text from mms:downloaded's body and ignores its subject and attachments", () => {
    const event = parseSmsGateEvent(
      { event: "mms:downloaded", id: "evt2", payload: { attachments: [{ id: "a" }], body: "긴 문자".repeat(30), messageId: "9", recipient: null, sender: "01012345678", subject: "제목없음" } },
      config,
    );
    expect(event?.kind).toBe("message");
    if (event?.kind !== "message") return;
    expect(event.message.text).toBe("긴 문자".repeat(30));
    expect(event.message.messageId).toBe("sms:evt2");
  });

  it("ignores a text for another SIM, a media-only message and an unreadable sender", () => {
    expect(parseSmsGateEvent({ event: "sms:received", id: "e", payload: { message: "hi", recipient: "+821099999999", sender: "01012345678" } }, config)).toEqual({ kind: "ignored" });
    expect(parseSmsGateEvent({ event: "mms:downloaded", id: "e", payload: { attachments: [{ id: "a" }], body: null, sender: "01012345678", subject: "제목없음" } }, config)).toEqual({
      kind: "ignored",
    });
    expect(parseSmsGateEvent({ event: "sms:received", id: "e", payload: { message: "hi", sender: "SHORTCODE" } }, config)).toEqual({ kind: "ignored" });
  });

  it("reads delivery reports by our row ID and heartbeats by device", () => {
    expect(parseSmsGateEvent({ event: "sms:delivered", id: "e", payload: { deliveredAt: "2026-11-30T05:00:00Z", messageId: ROW } }, config)).toEqual({
      at: new Date("2026-11-30T05:00:00Z"),
      kind: "delivered",
      outboxId: ROW,
    });
    expect(parseSmsGateEvent({ event: "sms:failed", id: "e", payload: { messageId: ROW, reason: "RESULT_ERROR_GENERIC_FAILURE" } }, config)).toMatchObject({
      kind: "failed",
      reason: "RESULT_ERROR_GENERIC_FAILURE",
    });
    expect(parseSmsGateEvent({ deviceId: "dev", event: "system:ping", id: "e", payload: {} }, config)).toEqual({ deviceId: "dev", kind: "heartbeat" });
    expect(parseSmsGateEvent({ event: "sms:sent", id: "e", payload: { messageId: "not ours" } }, config)).toEqual({ kind: "ignored" });
  });

  it("acknowledges an unknown event and refuses a body that is not an event", () => {
    expect(parseSmsGateEvent({ event: "mms:received", id: "e", payload: {} }, config)).toEqual({ kind: "ignored" });
    expect(parseSmsGateEvent({ event: "sms:data-received", id: "e", payload: {} }, config)).toEqual({ kind: "ignored" });
    expect(parseSmsGateEvent([], config)).toBeNull();
    expect(parseSmsGateEvent({ event: "sms:received", payload: {} }, config)).toBeNull();
  });
});

describe("smsGateOutcome (D10)", () => {
  it("maps each answer to one of the four outcomes", () => {
    expect(smsGateOutcome(202, { id: ROW, state: "Pending" }, ROW)).toEqual({ messageId: ROW, spaceId: null, status: "accepted" });
    expect(smsGateOutcome(401, null, ROW)).toEqual({ category: "provider_authentication", status: "rejected" });
    expect(smsGateOutcome(403, null, ROW)).toEqual({ category: "provider_authentication", status: "rejected" });
    expect(smsGateOutcome(400, { message: "invalid phone number" }, ROW)).toEqual({ category: "invalid_recipient", status: "rejected" });
    expect(smsGateOutcome(400, { message: "bad request" }, ROW)).toEqual({ category: "provider_rejected", status: "rejected" });
    expect(smsGateOutcome(429, null, ROW)).toEqual({ status: "unavailable" });
    expect(smsGateOutcome(502, null, ROW)).toEqual({ status: "uncertain" });
  });

  it("ends a binding only for a failure that names the number", () => {
    expect(failureEndsBinding("Invalid phone number")).toBe(true);
    expect(failureEndsBinding("RESULT_ERROR_GENERIC_FAILURE")).toBe(false);
  });
});

describe("smsGateClient", () => {
  const config = { ...smsGateConfig({}), apiUrl: "http://127.0.0.1:9", number: NUMBER, password: "p", username: "u", webhookKey: KEY };
  const request = { channel: "sms" as const, content: { kind: "text" as const, text: "hi" }, idempotencyKey: ROW, recipient: { address: "+821012345678", spaceId: null } };

  it("sends our row ID with a delivery report and Basic credentials", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const client = smsGateClient(config, (async (url: string, init: RequestInit) => {
      calls.push({ init, url });
      return new Response(JSON.stringify({ id: ROW, state: "Pending" }), { status: 202 });
    }) as unknown as typeof fetch);
    expect(await client.send(request)).toEqual({ messageId: ROW, spaceId: null, status: "accepted" });
    expect(calls[0]!.url).toBe("http://127.0.0.1:9/3rdparty/v1/message");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ id: ROW, phoneNumbers: ["+821012345678"], textMessage: { text: "hi" }, withDeliveryReport: true });
    expect(new Headers(calls[0]!.init.headers).get("authorization")).toBe(`Basic ${Buffer.from("u:p").toString("base64")}`);
  });

  it("is uncertain when the answer is lost and unavailable when nothing was reached", async () => {
    const lost = smsGateClient(config, (async () => {
      throw new TypeError("terminated");
    }) as unknown as typeof fetch);
    expect(await lost.send(request)).toEqual({ status: "uncertain" });
    const refused = smsGateClient(config, (async () => {
      throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
    }) as unknown as typeof fetch);
    expect(await refused.send(request)).toEqual({ status: "unavailable" });
  });

  it("sends nothing but text", async () => {
    const client = smsGateClient(config, (async () => new Response("{}", { status: 202 })) as unknown as typeof fetch);
    expect(await client.send({ ...request, content: { kind: "contact_card" } })).toEqual({ category: "provider_rejected", status: "rejected" });
  });
});

describe("long texts (LMS)", () => {
  const KOREAN = "+821012345678";
  const US = "+12025550123";
  const plain = { deviceId: "", encryptionPassphrase: "" };

  it("counts 70 characters for Korean and 160 for GSM-7, extension characters as two", () => {
    expect(fitsOneSms("가".repeat(70))).toBe(true);
    expect(fitsOneSms("가".repeat(71))).toBe(false);
    expect(fitsOneSms("a".repeat(160))).toBe(true);
    expect(fitsOneSms("a".repeat(161))).toBe(false);
    expect(fitsOneSms(`${"a".repeat(158)}€`)).toBe(true);
    expect(fitsOneSms(`${"a".repeat(159)}€`)).toBe(false);
    expect(fitsOneSms(`${"a".repeat(69)}✓`)).toBe(true);
    expect(fitsOneSms(`${"a".repeat(70)}✓`)).toBe(false);
  });

  it("sends a text that fits one SMS as SMS with a delivery report", () => {
    expect(smsGateMessage(plain, ROW, KOREAN, "가".repeat(70))).toEqual({ id: ROW, phoneNumbers: [KOREAN], textMessage: { text: "가".repeat(70) }, withDeliveryReport: true });
  });

  it("sends a longer text to a Korean number as one text-only MMS", () => {
    const text = "가".repeat(71);
    expect(smsGateMessage({ deviceId: "dev", encryptionPassphrase: "" }, ROW, KOREAN, text)).toEqual({ deviceId: "dev", id: ROW, mmsMessage: { text }, phoneNumbers: [KOREAN] });
  });

  it("keeps a long text to a number abroad as multipart SMS", () => {
    const text = "a".repeat(400);
    expect(sendsAsMms(US, text)).toBe(false);
    expect(smsGateMessage(plain, ROW, US, text)).toMatchObject({ textMessage: { text }, withDeliveryReport: true });
  });

  it("encrypts an MMS text with the passphrase", () => {
    const message = smsGateMessage({ deviceId: "", encryptionPassphrase: "secret phrase" }, ROW, KOREAN, "가".repeat(100));
    expect(message.isEncrypted).toBe(true);
    expect(message.mmsMessage?.text.startsWith("$aes-256-cbc/pbkdf2-sha1$")).toBe(true);
  });
});

describe("configuration and end-to-end encryption (D11)", () => {
  it("counts as configured only with the number, credentials and signing key", () => {
    const env = { SMS_NUMBER: "010-0000-0001", SMSGATE_PASSWORD: "p", SMSGATE_USERNAME: "u", SMSGATE_WEBHOOK_KEY: KEY };
    expect(smsGateConfig(env).number).toBe("+821000000001");
    expect(smsConfigured(smsGateConfig(env))).toBe(true);
    for (const name of Object.keys(env)) expect(smsConfigured(smsGateConfig({ ...env, [name]: "" }))).toBe(false);
  });

  it("encrypts the text and the number with the passphrase", () => {
    const message = smsGateMessage({ deviceId: "dev", encryptionPassphrase: "secret phrase" }, ROW, "+821012345678", "안녕하세요");
    expect(message.isEncrypted).toBe(true);
    expect(message.deviceId).toBe("dev");
    const [, scheme, iterations, salt, data] = (message.textMessage?.text ?? "").split("$");
    expect(scheme).toBe("aes-256-cbc/pbkdf2-sha1");
    expect(iterations).toBe("i=75000");
    const saltBytes = Buffer.from(salt!, "base64");
    const decipher = createDecipheriv("aes-256-cbc", pbkdf2Sync("secret phrase", saltBytes, 75_000, 32, "sha1"), saltBytes);
    expect(Buffer.concat([decipher.update(Buffer.from(data!, "base64")), decipher.final()]).toString("utf8")).toBe("안녕하세요");
    expect(encryptForSmsGate("p", "x")).not.toBe(encryptForSmsGate("p", "x"));
  });
});
