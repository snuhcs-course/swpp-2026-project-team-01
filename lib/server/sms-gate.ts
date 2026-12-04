import { createCipheriv, createHmac, pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";
import { E164_NUMBER } from "../contracts/imessage";
import { gateTransport } from "./messaging";
import type { PhotonSendRequest, PhotonSendResult, PhotonTransport } from "./photon";
import type { InboundMessage } from "./photon-receiver";

// SMS Gate (capcom6/android-sms-gateway) in cloud mode (sms-channel design 1
// to 3 and 8, D1, D3, D4, D10, D11). One Android phone with a Korean SIM sends
// and receives the texts:
//   - sends go to POST {SMSGATE_API_URL}/3rdparty/v1/message with Basic
//     credentials, carrying the outbox row's ID as the message ID. A text that
//     fits one SMS goes as textMessage and asks for delivery reports; a longer
//     one to a Korean number goes as a text-only mmsMessage, which Korean phones
//     show as one LMS, because the carrier does not join multipart SMS (seen on
//     the real phone, 2026-12-04);
//   - the phone posts its events to /sms/webhook, signed with X-Signature, the
//     hex HMAC-SHA256 under SMSGATE_WEBHOOK_KEY of the raw body followed by
//     X-Timestamp (verified on a real phone, 2026-11-30);
//   - an inbound short text is sms:received with payload.message, a long one
//     (LMS) is mms:downloaded with payload.body; the subject and attachments
//     are ignored. Receipts are keyed by the event's top-level id;
//   - sms:sent, sms:delivered and sms:failed name our row ID as
//     payload.messageId; system:ping and app:started are heartbeats.
// Tests point SMSGATE_API_URL at a loopback stand-in.

type Environment = Readonly<Record<string, string | undefined>>;

export const SMSGATE_API = "https://api.sms-gate.app";
export const SMSGATE_TIMEOUT_MS = 20_000;
export const SMSGATE_SIGNATURE_TOLERANCE_SECONDS = 300;
export const SMSGATE_WEBHOOK_ID = "sms-gate";
// SMS Gate requires an answer within 30 seconds; a webhook body is small JSON.
export const MAX_SMSGATE_WEBHOOK_BYTES = 64 * 1024;
// The national prefix of the gateway SIM's country (design 3): a sender
// written 010-1234-5678 is +821012345678.
export const SIM_COUNTRY_CODE = "82";

export type SmsGateConfig = {
  // The gateway phone's number in E.164 (SMS_NUMBER), "" when unset or unreadable.
  readonly number: string;
  readonly apiUrl: string;
  readonly username: string;
  readonly password: string;
  // The device that sends (SMSGATE_DEVICE_ID); heartbeats from another device are ignored.
  readonly deviceId: string;
  // The webhook signing key (SMSGATE_WEBHOOK_KEY).
  readonly webhookKey: string;
  // The end-to-end passphrase (SMSGATE_ENCRYPTION_PASSPHRASE), set in the app
  // too; when set, text and numbers are encrypted before they reach the cloud.
  readonly encryptionPassphrase: string;
};

export function smsGateConfig(env: Environment = process.env): SmsGateConfig {
  return {
    apiUrl: (env.SMSGATE_API_URL?.trim() || SMSGATE_API).replace(/\/+$/, ""),
    deviceId: env.SMSGATE_DEVICE_ID?.trim() ?? "",
    encryptionPassphrase: env.SMSGATE_ENCRYPTION_PASSPHRASE?.trim() ?? "",
    number: normalizeSmsNumber(env.SMS_NUMBER ?? "") ?? "",
    password: env.SMSGATE_PASSWORD?.trim() ?? "",
    username: env.SMSGATE_USERNAME?.trim() ?? "",
    webhookKey: env.SMSGATE_WEBHOOK_KEY?.trim() ?? "",
  };
}

// The channel counts as configured only with the number, the API credentials
// and the signing key all set (proposal, "Number").
export function smsConfigured(config: SmsGateConfig = smsGateConfig()) {
  return Boolean(config.number && config.username && config.password && config.webhookKey);
}

// A number as SMS Gate or a person writes it, in E.164 (design 3): a leading
// "+" is kept, a national number starting with 0 is read in the SIM's country,
// spaces, dashes, dots and parentheses are dropped. Anything else is null.
export function normalizeSmsNumber(value: unknown, countryCode: string = SIM_COUNTRY_CODE) {
  if (typeof value !== "string") return null;
  const compact = value.trim().replace(/[\s().-]/g, "");
  const e164 = compact.startsWith("+") ? compact : /^0\d{6,13}$/.test(compact) ? `+${countryCode}${compact.slice(1)}` : null;
  return e164 && E164_NUMBER.test(e164) ? e164 : null;
}

// ---------------------------------------------------------------------------
// The webhook signature

export function smsGateSignature(key: string, body: string, timestamp: string) {
  return createHmac("sha256", key).update(`${body}${timestamp}`, "utf8").digest("hex");
}

export function verifySmsGateSignature(key: string, headers: Headers, body: string, nowSeconds: number = Math.floor(Date.now() / 1000)) {
  if (!key) return false;
  const timestamp = headers.get("x-timestamp") ?? "";
  const presented = (headers.get("x-signature") ?? "").toLowerCase();
  if (!/^\d{1,12}$/.test(timestamp) || Math.abs(nowSeconds - Number(timestamp)) > SMSGATE_SIGNATURE_TOLERANCE_SECONDS) return false;
  if (!/^[0-9a-f]{64}$/.test(presented)) return false;
  return timingSafeEqual(Buffer.from(presented, "hex"), Buffer.from(smsGateSignature(key, body, timestamp), "hex"));
}

// ---------------------------------------------------------------------------
// Events

export type SmsGateEvent =
  // An inbound text, ready to store as a receipt.
  | { readonly kind: "message"; readonly message: InboundMessage }
  // A report on one of our sends (payload.messageId is the outbox row ID).
  | { readonly kind: "sent" | "delivered"; readonly outboxId: string; readonly at: Date | null }
  | { readonly kind: "failed"; readonly outboxId: string; readonly reason: string; readonly at: Date | null }
  | { readonly kind: "heartbeat"; readonly deviceId: string }
  // Signed and readable, but nothing to do: another SIM, no text, an unparsable sender or an unused event.
  | { readonly kind: "ignored" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The receipt keeps at most this much text, as on iMessage.
export const SMS_TEXT_LIMIT = 4_000;

function date(value: unknown) {
  if (typeof value !== "string") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function eventId(value: unknown) {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value) ? value : null;
}

// The event a signed body carries. sms:received and mms:downloaded become
// receipts (message ID sms:<event id>); a text for another SIM (a set
// recipient that is not the configured number), one with no text and one from
// a sender that cannot be normalized are ignored. A missing recipient counts as
// the configured SIM (D4).
export function parseSmsGateEvent(payload: unknown, config: Pick<SmsGateConfig, "number">): SmsGateEvent | null {
  if (!payload || typeof payload !== "object") return null;
  const event = payload as { event?: unknown; id?: unknown; deviceId?: unknown; payload?: unknown };
  if (typeof event.event !== "string") return null;
  const body = (event.payload && typeof event.payload === "object" ? event.payload : {}) as Record<string, unknown>;

  if (event.event === "sms:received" || event.event === "mms:downloaded") {
    const id = eventId(event.id);
    if (!id) return null;
    const sender = normalizeSmsNumber(body.sender ?? body.phoneNumber);
    const recipient = body.recipient === undefined || body.recipient === null || body.recipient === "" ? null : normalizeSmsNumber(body.recipient);
    if (body.recipient !== undefined && body.recipient !== null && body.recipient !== "" && recipient !== config.number) return { kind: "ignored" };
    const raw = event.event === "sms:received" ? body.message : body.body;
    const text = typeof raw === "string" && raw.trim().length > 0 ? raw.slice(0, SMS_TEXT_LIMIT) : null;
    if (!sender || text === null) return { kind: "ignored" };
    return {
      kind: "message",
      message: {
        channel: "sms",
        contentType: "text",
        messageId: `sms:${id}`,
        sender,
        sentAt: date(body.receivedAt),
        spaceId: sender,
        spaceType: "dm",
        text,
      },
    };
  }

  if (event.event === "sms:sent" || event.event === "sms:delivered" || event.event === "sms:failed") {
    const outboxId = typeof body.messageId === "string" && UUID.test(body.messageId) ? body.messageId.toLowerCase() : null;
    if (!outboxId) return { kind: "ignored" };
    if (event.event === "sms:failed") {
      const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim().slice(0, 200) : "unknown";
      return { at: date(body.failedAt), kind: "failed", outboxId, reason };
    }
    return { at: date(event.event === "sms:sent" ? body.sentAt : body.deliveredAt), kind: event.event === "sms:sent" ? "sent" : "delivered", outboxId };
  }

  if (event.event === "system:ping" || event.event === "app:started") {
    const deviceId = typeof event.deviceId === "string" && event.deviceId.trim() ? event.deviceId.trim().slice(0, 100) : null;
    return deviceId ? { deviceId, kind: "heartbeat" } : { kind: "ignored" };
  }

  return { kind: "ignored" };
}

// A failure reason that says the number cannot receive SMS ends the binding
// (design 8). The spike has not yet recorded Korean carriers' reasons, so only
// the ones that plainly name the number count.
export function failureEndsBinding(reason: string) {
  return /invalid (?:phone )?number|unknown (?:subscriber|number)|not (?:a )?valid number|no such (?:number|subscriber)/i.test(reason);
}

// ---------------------------------------------------------------------------
// End-to-end encryption (D11)

// SMS Gate's passphrase format: AES-256-CBC with a PBKDF2-SHA1 key over a
// random 16-byte salt, which is also the IV, written as
// $aes-256-cbc/pbkdf2-sha1$i=<iterations>$<salt>$<ciphertext> in base64.
export const SMSGATE_PBKDF2_ITERATIONS = 75_000;

export function encryptForSmsGate(passphrase: string, value: string, salt: Buffer = randomBytes(16)) {
  const key = pbkdf2Sync(passphrase, salt, SMSGATE_PBKDF2_ITERATIONS, 32, "sha1");
  const cipher = createCipheriv("aes-256-cbc", key, salt);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `$aes-256-cbc/pbkdf2-sha1$i=${SMSGATE_PBKDF2_ITERATIONS}$${salt.toString("base64")}$${encrypted.toString("base64")}`;
}

// ---------------------------------------------------------------------------
// Sends

export type SmsGateMessage = {
  readonly id: string;
  readonly phoneNumbers: readonly string[];
  readonly deviceId?: string;
  readonly isEncrypted?: true;
} & (
  | { readonly textMessage: { readonly text: string }; readonly withDeliveryReport: true; readonly mmsMessage?: never }
  // MMS has no delivery reports; sms:sent or sms:failed still name our ID.
  | { readonly mmsMessage: { readonly text: string }; readonly textMessage?: never; readonly withDeliveryReport?: never }
);

// GSM 03.38's basic set, and its extension characters that take two septets.
const GSM_BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà",
);
const GSM_EXTENSION = new Set("^{}\\[~]|€");
const SMS_GSM_LIMIT = 160;
const SMS_UCS2_LIMIT = 70;

// Whether a text fits one SMS: 160 GSM-7 septets, or 70 UTF-16 units once any
// character is outside GSM-7 (Korean always is).
export function fitsOneSms(text: string) {
  let septets = 0;
  for (const character of text) {
    if (GSM_BASIC.has(character)) septets += 1;
    else if (GSM_EXTENSION.has(character)) septets += 2;
    else return text.length <= SMS_UCS2_LIMIT;
  }
  return septets <= SMS_GSM_LIMIT;
}

// A long text goes as MMS only to a number in the SIM's own country: Korean
// phones show it as one LMS, while international MMS is not offered on the
// plan and carriers abroad join multipart SMS.
export function sendsAsMms(number: string, text: string, countryCode: string = SIM_COUNTRY_CODE) {
  return number.startsWith(`+${countryCode}`) && !fitsOneSms(text);
}

// The send body (design 1): our row ID as the message ID, delivery reports
// asked for on SMS, and in end-to-end mode the text and number encrypted.
export function smsGateMessage(config: Pick<SmsGateConfig, "deviceId" | "encryptionPassphrase">, id: string, number: string, text: string): SmsGateMessage {
  const passphrase = config.encryptionPassphrase;
  const content = { text: passphrase ? encryptForSmsGate(passphrase, text) : text };
  return {
    id,
    phoneNumbers: [passphrase ? encryptForSmsGate(passphrase, number) : number],
    ...(sendsAsMms(number, text) ? { mmsMessage: content } : { textMessage: content, withDeliveryReport: true as const }),
    ...(config.deviceId ? { deviceId: config.deviceId } : {}),
    ...(passphrase ? { isEncrypted: true as const } : {}),
  };
}

function refusedBeforeSending(error: unknown) {
  const code = (error as { cause?: { code?: string } } | null)?.cause?.code;
  return code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EAI_AGAIN";
}

const NUMBER_REFUSAL = /phone|number|recipient/i;

// The send call's answer mapped onto the four outcomes (D10).
export function smsGateOutcome(status: number, body: unknown, id: string): PhotonSendResult {
  if (status >= 200 && status < 300) {
    const answered = (body as { id?: unknown } | null)?.id;
    return { messageId: typeof answered === "string" && answered ? answered : id, spaceId: null, status: "accepted" };
  }
  if (status === 401 || status === 403) return { category: "provider_authentication", status: "rejected" };
  if (status === 429) return { status: "unavailable" };
  if (status === 400 || status === 422) {
    const message = (body as { message?: unknown } | null)?.message;
    return { category: typeof message === "string" && NUMBER_REFUSAL.test(message) ? "invalid_recipient" : "provider_rejected", status: "rejected" };
  }
  if (status >= 400 && status < 500) return { category: "provider_rejected", status: "rejected" };
  return { status: "uncertain" };
}

function basic(config: Pick<SmsGateConfig, "username" | "password">) {
  return `Basic ${Buffer.from(`${config.username}:${config.password}`, "utf8").toString("base64")}`;
}

// The raw transport: one POST per message. Only plain text goes out; the
// outbox turns every SMS row into text before it gets here.
export function smsGateClient(config: SmsGateConfig, fetcher: typeof fetch = fetch): PhotonTransport {
  const endpoint = config.apiUrl;
  return {
    endpoint,
    async send(request: PhotonSendRequest): Promise<PhotonSendResult> {
      if (request.channel !== "sms" || request.content.kind !== "text") return { category: "provider_rejected", status: "rejected" };
      if (!config.username || !config.password) return { status: "unavailable" };
      const number = normalizeSmsNumber(request.recipient.address);
      if (!number) return { category: "invalid_recipient", status: "rejected" };

      let response: Response;
      try {
        response = await fetcher(`${endpoint}/3rdparty/v1/message`, {
          body: JSON.stringify(smsGateMessage(config, request.idempotencyKey, number, request.content.text)),
          headers: { authorization: basic(config), "content-type": "application/json" },
          method: "POST",
          signal: AbortSignal.timeout(SMSGATE_TIMEOUT_MS),
        });
      } catch (error) {
        return refusedBeforeSending(error) ? { status: "unavailable" } : { status: "uncertain" };
      }

      let body: unknown = null;
      try {
        body = await response.json();
      } catch {
        // An accepted send whose answer cannot be read still went to the gateway.
      }
      return smsGateOutcome(response.status, body, request.idempotencyKey);
    },
  };
}

// The deployment's transport behind the messaging gate.
export function smsGateTransport(config: SmsGateConfig = smsGateConfig(), env: Environment = process.env, fetcher: typeof fetch = fetch): PhotonTransport {
  return gateTransport(smsGateClient(config, fetcher), env);
}
