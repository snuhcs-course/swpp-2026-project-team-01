import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { StoredChannel } from "../contracts/messaging-channel";
import { database, type Database } from "./database";
import { publishJob } from "./jobs";
import { sealToken, type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";
import { type KakaoTalkDetails, sealedKakaoTalkText } from "./kakaotalk";
import { inboundWhatsAppMessage } from "./whatsapp";
import { linkCodeShape } from "./link-code";
import { captureAfterCommit } from "./product-analytics";

// The Photon webhook receiver (host-imessage-channel design 2, D1, D7).
// agent/channels/photon.ts routes POST /photon/webhook here. In order, before
// anything else is read: the deployment must name its webhook and signing secret;
// the delivery must name that webhook; the signature (`v0=` and the hex
// HMAC-SHA256 of `v0:{timestamp}:{raw body}`, as Photon documents it and eve's
// bundled adapter checks it) must verify within five minutes. Only then is the
// payload parsed. An inbound message is stored as one receipt (keyed hashes of the
// sender and conversation, the payload's SHA-256, and the text, sender and
// conversation sealed until processing) with one imessage_receipt job, in one
// transaction, before 200 is answered; every other event is acknowledged and
// dropped. Photon retries a 5xx with the same message.id, so a duplicate answers
// 200 and a changed payload under that ID answers 409 and changes nothing. The
// signature check and durable-before-acknowledgment shape follow teammate draft
// PR #23 (docs/host-imessage-linking). Nothing here binds a sender or grants
// access: the job decides what a message may do.
// WhatsApp Business shares the webhook (host-whatsapp-channel design 2, D2):
// after the one signature check, an event goes to the iMessage parser or the
// WhatsApp parser by its platform, and is stored with its channel; an event
// neither takes is acknowledged and dropped.

export const IMESSAGE_RECEIPT_JOB = "imessage_receipt";
export const MAX_WEBHOOK_BYTES = 64 * 1024;
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;
// The receipt job fails its attempt while an admission window or an earlier
// message of the conversation holds it; 10 attempts span about three hours.
export const IMESSAGE_RECEIPT_ATTEMPTS = 10;

type Environment = Readonly<Record<string, string | undefined>>;

export type PhotonReceiverConfig = {
  // The webhook's signing secret (PHOTON_WEBHOOK_SECRET).
  readonly secret: string;
  // The registered webhook's ID (PHOTON_WEBHOOK_ID); other webhooks' deliveries are not ours.
  readonly webhookId: string;
};

export function photonReceiverConfig(env: Environment = process.env): PhotonReceiverConfig {
  return { secret: env.PHOTON_WEBHOOK_SECRET?.trim() ?? "", webhookId: env.PHOTON_WEBHOOK_ID?.trim() ?? "" };
}

export function photonSignature(secret: string, timestamp: string, body: string) {
  return `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`, "utf8").digest("hex")}`;
}

export function verifyPhotonSignature(
  secret: string,
  headers: Headers,
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
) {
  const timestamp = headers.get("x-spectrum-timestamp") ?? "";
  const presented = headers.get("x-spectrum-signature") ?? "";

  if (!/^\d{1,12}$/.test(timestamp) || Math.abs(nowSeconds - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const expected = Buffer.from(photonSignature(secret, timestamp, body));
  const given = Buffer.from(presented);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const E164 = /^\+[1-9]\d{6,14}$/;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,253}\.[^\s@]{2,63}$/;

// Photon's sender.id (D2): an E.164 number, kept as given, or the Apple ID email
// a host's Messages sends from, lower-cased. Anything else is not a sender.
export function normalizeSender(value: unknown) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (E164.test(trimmed)) return trimmed;
  return EMAIL.test(trimmed) ? trimmed.toLowerCase() : null;
}

// The keyed hash a sender, conversation or entered number is looked up by.
export function imessageHash(key: TokenKey, kind: "sender" | "space" | "phone" | "starter", value: string) {
  const derived = createHmac("sha256", key.key).update(`find-me-a-time/imessage-${kind}/v1`).digest();
  return createHmac("sha256", derived).update(value, "utf8").digest("hex");
}

// The keyed hash of a channel's sender or conversation. WhatsApp values are
// hashed as "whatsapp:<digits>" (host-whatsapp-channel D3), and KakaoTalk room IDs as
// "kakaotalk:<room ID>" (host-kakaotalk-channel D3), so one person on two platforms
// gives unrelated hashes and no iMessage hash changes.
export function channelHash(key: TokenKey, channel: StoredChannel, kind: "sender" | "space", value: string) {
  return imessageHash(key, kind, channel === "imessage" ? value : `${channel}:${value}`);
}

export function receiptSealContext(receiptId: string) {
  return `imessage_receipt:${receiptId}`;
}

export type InboundMessage = {
  readonly channel: StoredChannel;
  readonly messageId: string;
  readonly sender: string;
  readonly spaceId: string;
  readonly spaceType: "dm" | "group";
  readonly contentType: string;
  // The text of a text message; null for every other content type, and for a
  // group text whose mentions cannot be placed exactly (imessage-group-chats).
  readonly text: string | null;
  readonly sentAt: Date | null;
  // KakaoTalk only: the sender's profile name, sealed with the text
  // (host-kakaotalk-channel design 3).
  readonly kakaotalk?: KakaoTalkDetails;
  // iMessage groups only (imessage-group-chats design 4 and 6).
  readonly imessageGroup?: IMessageGroupDetails;
};

export type MembershipChange = "addMember" | "removeMember" | "leaveSpace";

// What an iMessage group message adds to the receipt. No mention address and
// no member address is kept: a mention is reduced to whether it names the
// line, and a membership change to its kind, how many members it names and
// whether the line is one of them.
export type IMessageGroupDetails = {
  // Where the mention of the line was, as an offset into `text` (where its
  // span is replaced by one space); null when the message does not mention
  // the line.
  readonly lineMention: { readonly start: number } | null;
  // A membership change (addMember, removeMember or leaveSpace content);
  // null for every other content type.
  readonly membership: {
    readonly change: MembershipChange;
    readonly memberCount: number;
    readonly includesLine: boolean;
  } | null;
};

// A neutral label for a mention of anyone but the line: the span shows
// whatever the sender's phone calls that member, which can be a number or an
// email (imessage-group-chats design 3 and 4).
export const MEMBER_MENTION_LABEL = "@멤버";

// A mention or member address as Photon gives it: an E.164 number or an Apple
// ID, possibly with a tel: or mailto: prefix or a formatted number.
export function normalizeAddress(value: unknown) {
  if (typeof value !== "string") return null;
  const bare = value.trim().replace(/^(tel|mailto):/i, "");
  return normalizeSender(bare) ?? (/^\+[\d\s().-]+$/.test(bare) ? normalizeSender(bare.replace(/[\s().-]/g, "")) : null);
}

type Mention = { readonly start: number; readonly length: number; readonly isLine: boolean };

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

// The mentions of a group text, sorted, or "unreadable" when any listed entry
// cannot be placed exactly: not an object, no integer offsets, outside the
// text, splitting a surrogate pair or overlapping another. The offsets are
// read as UTF-16 code units, as Apple's NSRange gives them; a span that does
// not fit fails closed (the text is not kept), because a member's span left in
// place could show their number or email (imessage-group-chats design 4).
function mentionsOf(message: { mentions?: unknown; content?: { mentions?: unknown } | null }, linePhone: string | null, body: string) {
  // The SDK puts iMessage mentions in the message's metadata, beside the
  // content (message.mentions); a webhook payload may nest them in content.
  const own = message.mentions;
  const listed = own === undefined || own === null || (Array.isArray(own) && own.length === 0) ? message.content?.mentions : own;
  if (listed === undefined || listed === null) return [];
  if (!Array.isArray(listed)) return "unreadable";
  const mentions: Mention[] = [];
  for (const entry of listed as unknown[]) {
    if (!entry || typeof entry !== "object") return "unreadable";
    const { address, start, length } = entry as { address?: unknown; start?: unknown; length?: unknown };
    if (!Number.isInteger(start) || !Number.isInteger(length)) return "unreadable";
    const from = start as number;
    const to = from + (length as number);
    if (from < 0 || to <= from || to > body.length) return "unreadable";
    if (isLowSurrogate(body.charCodeAt(from)) || (to < body.length && isLowSurrogate(body.charCodeAt(to))) || isHighSurrogate(body.charCodeAt(to - 1))) {
      return "unreadable";
    }
    mentions.push({ isLine: linePhone !== null && normalizeAddress(address) === linePhone, length: to - from, start: from });
  }
  mentions.sort((a, b) => a.start - b.start);
  let end = 0;
  for (const mention of mentions) {
    if (mention.start < end) return "unreadable";
    end = mention.start + mention.length;
  }
  return mentions;
}

// The text with the line's mention span replaced by one space (so the words on
// either side never join into something new, such as a link code) and every
// other mention span by MEMBER_MENTION_LABEL, and where the line's mention was.
// The spans must be sorted and must not overlap, as mentionsOf returns them.
export function groupText(body: string, mentions: readonly Mention[]) {
  let kept = "";
  let cursor = 0;
  let lineMention: { start: number } | null = null;
  for (const mention of mentions) {
    kept += body.slice(cursor, mention.start);
    if (mention.isLine) lineMention ??= { start: kept.length };
    kept += mention.isLine ? " " : MEMBER_MENTION_LABEL;
    cursor = mention.start + mention.length;
  }
  kept += body.slice(cursor);
  return { lineMention, text: kept };
}

function membershipOf(content: { type?: unknown; members?: unknown } | null | undefined, linePhone: string | null) {
  const change = content?.type;
  if (change !== "addMember" && change !== "removeMember" && change !== "leaveSpace") return null;
  const members = Array.isArray(content?.members) ? content.members : [];
  return {
    change,
    includesLine: linePhone !== null && members.some((member) => normalizeAddress(member) === linePhone),
    memberCount: members.length,
  } as const;
}

function text(value: unknown, max: number) {
  return typeof value === "string" && value.length > 0 && value.length <= max ? value : null;
}

// Photon delivers every platform enabled on the project to the one webhook
// (iMessage, WhatsApp Business, ...); this channel takes only iMessage. Every
// platform the event names must be iMessage, and it must name at least one, so
// an unlabelled or mixed event creates no work. Photon writes "iMessage".
function isIMessageEvent(...platforms: unknown[]) {
  const named = platforms.filter((value) => value !== undefined && value !== null);
  return named.length > 0 && named.every((value) => typeof value === "string" && value.toLowerCase() === "imessage");
}

// The inbound iMessage message of a `messages` event, or null for any other
// event or platform, an outbound echo or a payload without its locators.
export function inboundMessage(payload: unknown): InboundMessage | null {
  if (!payload || typeof payload !== "object") return null;

  const event = payload as { event?: unknown; message?: unknown; space?: unknown };
  if (event.event !== "messages" || !event.message || typeof event.message !== "object") return null;

  const message = event.message as {
    id?: unknown;
    direction?: unknown;
    platform?: unknown;
    sender?: { id?: unknown; platform?: unknown } | null;
    space?: { id?: unknown; type?: unknown; platform?: unknown; phone?: unknown } | null;
    content?: { type?: unknown; text?: unknown; members?: unknown; mentions?: unknown } | null;
    mentions?: unknown;
    timestamp?: unknown;
  };
  const space = (event.space && typeof event.space === "object" ? event.space : message.space) as
    | { id?: unknown; type?: unknown; platform?: unknown; phone?: unknown }
    | null
    | undefined;

  if (message.direction !== "inbound") return null;
  if (!isIMessageEvent(message.platform, space?.platform, message.space?.platform, message.sender?.platform)) return null;

  const messageId = text(message.id, 500);
  const sender = normalizeSender(message.sender?.id);
  const spaceId = text(space?.id, 500);
  const spaceType = space?.type === "dm" || space?.type === "group" ? space.type : null;
  const contentType = text(message.content?.type, 50);

  // Read receipts and typing signals are not messages from the user. Replying
  // to a read receipt would generate another one whenever they read our reply.
  if (contentType === "read" || contentType === "typing") return null;

  if (!messageId || !sender || !spaceId || !spaceType || !contentType) return null;

  const sentAt = typeof message.timestamp === "string" && !Number.isNaN(Date.parse(message.timestamp)) ? new Date(message.timestamp) : null;
  const body = contentType === "text" && typeof message.content?.text === "string" ? message.content.text : null;
  const base = { channel: "imessage", contentType, messageId, sender, sentAt, spaceId, spaceType } as const;
  if (spaceType === "dm") return { ...base, text: body };

  // A group: the line's own number in it is the space's phone (the pool
  // number of whoever added the line), never PHOTON_LINE_NUMBER.
  const linePhone = normalizeAddress(space?.phone ?? message.space?.phone);
  const mentions = body === null ? [] : mentionsOf(message, linePhone, body);
  // A text whose mentions cannot be placed exactly is not kept at all.
  const kept = body === null || mentions === "unreadable" ? { lineMention: null, text: null } : groupText(body, mentions);
  return {
    ...base,
    imessageGroup: { lineMention: kept.lineMention, membership: membershipOf(message.content, linePhone) },
    text: kept.text,
  };
}

export type ReceiverDependencies = {
  readonly db: Database;
  readonly config: PhotonReceiverConfig;
  readonly tokenKey: TokenKey;
  readonly now?: () => number;
};

// The database and the token key are resolved only once a delivery passed the
// configuration and signature checks, so an unconfigured deployment answers 404.
function receiverDependenciesFromEnvironment(): ReceiverDependencies {
  return {
    config: photonReceiverConfig(),
    get db() {
      return database();
    },
    get tokenKey() {
      return tokenKeyFromEnvironment();
    },
  };
}

function answer(status: number) {
  return new Response(null, { headers: { "cache-control": "no-store" }, status });
}

// The raw body, read with a byte cap whether or not a length is declared.
async function readBody(request: Request) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_WEBHOOK_BYTES) return null;
  if (!request.body) return "";

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_WEBHOOK_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  return Buffer.concat(chunks).toString("utf8");
}

export type ReceiveOutcome = "stored" | "duplicate" | "conflict";

// Stores the receipt and its job in one transaction. An earlier receipt of the
// same message with the same payload is a duplicate; another payload is a
// conflict, and nothing is written.
export async function storeReceipt(
  deps: Pick<ReceiverDependencies, "db" | "tokenKey">,
  webhookId: string,
  message: InboundMessage,
  payloadSha256: string,
): Promise<ReceiveOutcome> {
  const { db, tokenKey } = deps;

  return (await db.begin(async (tx) => {
    const [row] = await tx<{ id: string }[]>`select gen_random_uuid() as id`;
    const id = row!.id;
    const context = receiptSealContext(id);
    const sealed = {
      sender: sealToken(tokenKey, message.sender, context),
      space: sealToken(tokenKey, message.spaceId, context),
      text: message.kakaotalk
        ? sealToken(tokenKey, sealedKakaoTalkText(message.text, message.kakaotalk), context)
        : message.text === null
          ? null
          : sealToken(tokenKey, message.text, context),
    };

    const [created] = await tx<{ id: string }[]>`
      insert into app.imessage_receipts
        (id, channel, message_id, webhook_id, sender_hash, space_hash, space_type, content_type, provider_sent_at, payload_sha256,
         text_ciphertext, sender_ciphertext, space_ciphertext, sealed_key_id)
      values (${id}, ${message.channel}, ${message.messageId}, ${webhookId}, ${channelHash(tokenKey, message.channel, "sender", message.sender)},
              ${channelHash(tokenKey, message.channel, "space", message.spaceId)}, ${message.spaceType}, ${message.contentType},
              ${message.sentAt}, ${payloadSha256}, ${sealed.text?.ciphertext ?? null}, ${sealed.sender.ciphertext},
              ${sealed.space.ciphertext}, ${tokenKey.id})
      on conflict (message_id) do nothing
      returning id
    `;

    if (created) {
      await publishJob(tx, {
        dedupeKey: `receipt:${created.id}`,
        kind: IMESSAGE_RECEIPT_JOB,
        maxAttempts: IMESSAGE_RECEIPT_ATTEMPTS,
        payload: { receiptId: created.id },
      });
      // The channel and the kind of message only: never its text or sender. A
      // text also carries the shape of any link code in it (#587). Sent once the
      // receipt has committed, as the email receiver does.
      captureAfterCommit(tx, {
        event: "channel_message_received",
        properties: {
          channel: message.channel,
          content_type: message.contentType,
          space_type: message.spaceType,
          ...(message.text === null ? {} : { link_code: linkCodeShape(message.text) }),
        },
        subject: { kind: "anonymous", scope: "channel" },
      });
      return "stored";
    }

    const [existing] = await tx<{ payload_sha256: string }[]>`
      select payload_sha256 from app.imessage_receipts where message_id = ${message.messageId}
    `;
    return existing?.payload_sha256 === payloadSha256 ? "duplicate" : "conflict";
  })) as ReceiveOutcome;
}

export async function receivePhotonWebhook(
  request: Request,
  load: () => ReceiverDependencies = receiverDependenciesFromEnvironment,
): Promise<Response> {
  const deps = load();
  const { secret, webhookId } = deps.config;

  if (!secret || !webhookId) return answer(404);

  const body = await readBody(request);
  if (body === null) return answer(413);

  if (request.headers.get("x-spectrum-webhook-id") !== webhookId) return answer(404);

  const now = deps.now ? Math.floor(deps.now() / 1000) : undefined;
  if (!verifyPhotonSignature(secret, request.headers, body, now)) return answer(401);

  let payload: unknown;

  try {
    payload = JSON.parse(body);
  } catch {
    return answer(400);
  }

  // iMessage first, unchanged since PR #63, then WhatsApp; each takes only its own platform.
  const message = inboundMessage(payload) ?? inboundWhatsAppMessage(payload);

  // Other events and platforms, outbound echoes and payloads without locators create no work.
  if (!message) return answer(200);

  const outcome = await storeReceipt(deps, webhookId, message, createHash("sha256").update(body, "utf8").digest("hex"));

  return answer(outcome === "conflict" ? 409 : 200);
}
