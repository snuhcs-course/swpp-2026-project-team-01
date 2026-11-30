import type { GuestChannel } from "../contracts/requester-imessage";
import type { Queryable, Transaction } from "./database";
import { awaitingAgreementVersion, enqueueAgreementNotice } from "./imessage-notices";
import { recordOutbound } from "./imessage-outbox";
import { openToken, sealToken, type TokenKey } from "./token-encryption";
import { recordSmsConsent } from "./sms";

// A guest's linked iMessage sender for one request (guest-flow-completion design
// 2). Unlike a host binding (imessage-links.ts), a sender may be bound on several
// requests, and may be a host too; a request has one active binding. The sender
// and the conversation are sealed with requesterBindingContext(id) for replies
// and notices. A binding ends as unlinked when the guest presses Unlink
// iMessage, which suppresses the guest's undispatched messages; as ended after
// 30 days (the cleanup); or as moved when a revised request continues the
// conversation. Closing never ends it: a declined, expired or withdrawn request
// continues as a revised request (U16), and a booked one answers questions
// about its meeting (U18).
// A binding records its channel, iMessage, WhatsApp or Telegram
// (guest-whatsapp-link design 1, guest-telegram-link design 1): outbox rows
// naming it go out there, and on WhatsApp its last_inbound_at starts the
// 24-hour window, from the link message on. A Telegram binding keeps the
// sender's first name and @username sealed beside the sender, for the card.

export function requesterBindingContext(bindingId: string) {
  return `requester_imessage_binding:${bindingId}`;
}

export type RequesterBinding = {
  readonly id: string;
  readonly request_id: string;
  readonly channel: GuestChannel;
  readonly sender_hash: string;
  readonly sender_ciphertext: string;
  readonly sender_name_ciphertext: string | null;
  readonly space_ciphertext: string | null;
  readonly sealed_key_id: string;
  readonly created_at: Date;
  // Null when the binding is the guest-host's own host conversation (design 6,
  // #61, R01): the host binding's selection routes its messages, and its notices
  // select it there.
  readonly link_id: string | null;
};

export async function activeRequesterBinding(q: Queryable, requestId: string) {
  const [row] = await q<RequesterBinding[]>`
    select id, request_id, channel, sender_hash, sender_ciphertext, sender_name_ciphertext, space_ciphertext, sealed_key_id, created_at, link_id
    from app.requester_imessage_bindings where request_id = ${requestId} and state = 'active'
  `;
  return row ?? null;
}

// The binding's sender and conversation, for a reply or a notice.
export function requesterBindingRecipient(
  keys: readonly TokenKey[],
  binding: Pick<RequesterBinding, "id" | "sender_ciphertext" | "space_ciphertext" | "sealed_key_id">,
) {
  const open = (ciphertext: string) => openToken(keys, { ciphertext, keyId: binding.sealed_key_id }, requesterBindingContext(binding.id));
  return { address: open(binding.sender_ciphertext), spaceId: binding.space_ciphertext ? open(binding.space_ciphertext) : null };
}

// A Telegram binding's sealed sender name, or null on other channels.
export function requesterBindingName(keys: readonly TokenKey[], binding: Pick<RequesterBinding, "id" | "sender_name_ciphertext" | "sealed_key_id">) {
  if (!binding.sender_name_ciphertext) return null;
  return openToken(keys, { ciphertext: binding.sender_name_ciphertext, keyId: binding.sealed_key_id }, requesterBindingContext(binding.id));
}

export const REQUESTER_LINK_TEXTS = {
  linked: (host: string) =>
    `Linked. You'll get updates about your request with ${host} here, and you can reply here to keep talking with Thyme. Your booking link stays in your email.`,
} as const;

// Binds the sender to the request, ending its earlier binding, and queues the
// welcome. The caller holds the request lock.
export async function bindRequester(
  tx: Transaction,
  tokenKey: TokenKey,
  binding: {
    readonly requestId: string;
    readonly channel?: GuestChannel;
    // Null when the guest-host's own host conversation is bound (design 6).
    readonly linkId: string | null;
    readonly sender: string;
    // A Telegram sender's display name, sealed beside the sender.
    readonly senderName?: string | null;
    readonly senderHash: string;
    readonly spaceId: string | null;
    readonly hostName: string;
    // The Linked welcome; a start from the host conversation says
    // "Now talking about your request with …" in its own reply instead.
    readonly welcome?: boolean;
  },
) {
  await endRequesterBindings(tx, binding.requestId, "unlinked");
  const [row] = await tx<{ id: string }[]>`select gen_random_uuid() as id`;
  const bindingId = row!.id;
  const context = requesterBindingContext(bindingId);
  const sealedSender = sealToken(tokenKey, binding.sender, context);
  const sealedSpace = binding.spaceId === null ? null : sealToken(tokenKey, binding.spaceId, context);
  const sealedName = binding.senderName ? sealToken(tokenKey, binding.senderName, context) : null;
  await tx`
    insert into app.requester_imessage_bindings
      (id, request_id, channel, link_id, sender_hash, sender_ciphertext, sender_name_ciphertext, space_ciphertext, sealed_key_id, last_inbound_at)
    values (${bindingId}, ${binding.requestId}, ${binding.channel ?? "imessage"}, ${binding.linkId}, ${binding.senderHash}, ${sealedSender.ciphertext},
            ${sealedName?.ciphertext ?? null}, ${sealedSpace?.ciphertext ?? null}, ${tokenKey.id},
            -- The link message is the guest's last message so far; WhatsApp's window starts there.
            (select r.received_at from app.imessage_links l join app.imessage_receipts r on r.id = l.received_by_receipt_id
             where l.id = ${binding.linkId}))
  `;
  // A guest SMS binding keeps its consent record (guest-sms-channel, design 4).
  if (binding.channel === "sms") await recordSmsConsent(tx, "guest", bindingId, binding.senderHash, binding.linkId);
  if (binding.welcome === false) return bindingId;
  await recordOutbound(tx, {
    dedupeKey: `requester-binding:${bindingId}`,
    kind: "linked",
    linkId: binding.linkId,
    recipient: { address: binding.sender, spaceId: binding.spaceId },
    recipientHash: binding.senderHash,
    requestId: binding.requestId,
    requesterBindingId: bindingId,
    text: REQUESTER_LINK_TEXTS.linked(binding.hostName),
    tokenKey,
  });
  // A guest who links while their agreement waits for the host gets what they
  // sent, after the welcome (guest-email-and-agree-notices design 4).
  const agreed = await awaitingAgreementVersion(tx, binding.requestId);
  if (agreed !== null) await enqueueAgreementNotice(tx, binding.requestId, agreed);
  return bindingId;
}

// Ends the request's active binding with its sealed values cleared. Unlinking
// also suppresses the guest's messages that have not left yet; a binding that
// ends with its request still sends what was already queued (the last notice).
export async function endRequesterBindings(tx: Transaction, requestId: string, state: "unlinked" | "ended") {
  const ended = await tx<{ id: string }[]>`
    update app.requester_imessage_bindings
    set state = ${state}, ended_at = now(), sender_ciphertext = null, space_ciphertext = null
    where request_id = ${requestId} and state = 'active'
    returning id
  `;
  if (state === "unlinked" && ended.length > 0) {
    await tx`
      update app.imessage_outbox
      set state = 'suppressed', failure_category = 'unlinked', recipient_ciphertext = null, text_ciphertext = null,
          completed_at = now(), updated_at = now()
      where requester_binding_id in ${tx(ended.map((row) => row.id))} and state in ('waiting', 'queued')
    `;
  }
  return ended.length > 0;
}

// A guest STOP is a channel-level opt-out: end every active request binding
// for this sender on the channel and suppress messages that have not left yet.
export async function stopRequesterChannelBindings(tx: Transaction, senderHash: string, channel: GuestChannel) {
  const ended = await tx<{ id: string }[]>`
    update app.requester_imessage_bindings
    set state = 'unlinked', ended_at = now(), sender_ciphertext = null, space_ciphertext = null
    where sender_hash = ${senderHash} and channel = ${channel} and state = 'active'
    returning id
  `;
  if (ended.length === 0) return 0;
  await tx`
    update app.imessage_outbox
    set state = 'suppressed', failure_category = 'unlinked', recipient_ciphertext = null, text_ciphertext = null,
        completed_at = now(), updated_at = now()
    where requester_binding_id in ${tx(ended.map((row) => row.id))} and state in ('waiting', 'queued')
  `;
  return ended.length;
}
