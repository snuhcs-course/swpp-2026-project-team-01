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
  firstQuestion: (host: string, language: string | null) =>
    language === "ko"
      ? `연결됐어요. ${host}님과 어떤 주제로 만나고 싶으세요? 편한 날짜나 시간도 알고 계시면 함께 알려주세요. 캘린더 연결과 요청 상태는 이메일에 보낸 전용 링크에서 확인할 수 있어요.`
      : `Linked. What would you like to meet ${host} about? If you know when suits you, tell me that too. Your private request link for Calendar and status is in your email.`,
  askName: (host: string, language: string | null) => language === "ko"
    ? `안녕하세요, ${host}님의 일정 도우미 Thyme이에요. ${host}님과의 미팅을 도와드릴게요. 먼저 성함을 알려주세요.`
    : `Hi, I'm Thyme, ${host}'s scheduling assistant. I'll help you book a meeting with ${host}. What is your name?`,
  askCalendar: (language: string | null) => language === "ko"
    ? "예약 전용 링크를 이메일로 보냈어요. 그 링크에서 Google 캘린더를 연결하거나, 이 대화에 '건너뛰기'라고 보내주세요."
    : "I sent your private request link by email. Connect Google Calendar there, or reply 'skip' here to continue without it.",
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
  // A messenger now carries the updates, so an earlier Email updates only choice
  // ends here, once the code has arrived, and not when the code was made (#652).
  await tx`
    update app.requests
    set details = details - 'notificationPreference', updated_at = now()
    where id = ${binding.requestId} and details ->> 'notificationPreference' = 'email_only'
  `;
  // A guest SMS binding keeps its consent record (guest-sms-channel, design 4).
  if (binding.channel === "sms") await recordSmsConsent(tx, "guest", bindingId, binding.senderHash, binding.linkId);
  if (binding.welcome === false) return bindingId;
  const [opening] = await tx<{ language: string | null; state: string; calendar_ready: boolean; first_turn: boolean }[]>`
    select r.details->>'language' as language, r.state, r.calendar_settled_at is not null as calendar_ready,
      not exists (
        select 1 from app.discussions d join app.conversation_inputs i on i.discussion_id = d.id
        where d.principal_type = 'requester_request' and d.principal_id = r.id and d.audience = 'requester'
      ) and coalesce(r.details->>'purpose', '') = '' as first_turn
    from app.requests r where r.id = ${binding.requestId}
  `;
  await recordOutbound(tx, {
    dedupeKey: `requester-binding:${bindingId}`,
    kind: "linked",
    linkId: binding.linkId,
    recipient: { address: binding.sender, spaceId: binding.spaceId },
    recipientHash: binding.senderHash,
    requestId: binding.requestId,
    requesterBindingId: bindingId,
    text: binding.channel === "imessage" && opening?.state === "draft"
      ? REQUESTER_LINK_TEXTS.askName(binding.hostName, opening.language)
      : binding.channel === "imessage" && opening?.first_turn
        ? opening.calendar_ready
          ? REQUESTER_LINK_TEXTS.firstQuestion(binding.hostName, opening.language)
          : REQUESTER_LINK_TEXTS.askCalendar(opening.language)
      : REQUESTER_LINK_TEXTS.linked(binding.hostName),
    tokenKey,
  });
  // A guest who links while their agreement waits for the host gets what they
  // sent, after the welcome (guest-email-and-agree-notices design 4).
  const agreed = await awaitingAgreementVersion(tx, binding.requestId);
  if (agreed !== null) await enqueueAgreementNotice(tx, binding.requestId, agreed);
  return bindingId;
}

// Calendar selection on the private page resumes a new iMessage intake at the
// same meeting question that follows the web Calendar card.
export async function enqueueGuestMeetingQuestion(tx: Transaction, tokenKey: TokenKey, requestId: string) {
  const binding = await activeRequesterBinding(tx, requestId);
  if (binding?.channel !== "imessage") return;
  const [request] = await tx<{ host_name: string | null; language: string | null; ready: boolean }[]>`
    select s.settings->>'displayName' as host_name, r.details->>'language' as language,
      r.state = 'gathering' and r.calendar_settled_at is not null and coalesce(r.details->>'purpose', '') = ''
      and not exists (select 1 from app.discussions d join app.conversation_inputs i on i.discussion_id = d.id
        where d.principal_type = 'requester_request' and d.principal_id = r.id and d.audience = 'requester') as ready
    from app.requests r left join app.host_settings s on s.host_account_id = r.host_account_id
    where r.id = ${requestId}
  `;
  if (!request?.ready) return;
  let recipient: ReturnType<typeof requesterBindingRecipient>;
  try {
    recipient = requesterBindingRecipient([tokenKey], binding);
  } catch {
    // A binding sealed under a retired key still has its booking-page path.
    return;
  }
  await recordOutbound(tx, {
    dedupeKey: `guest-calendar-ready:${requestId}`,
    kind: "command",
    recipient,
    recipientHash: binding.sender_hash,
    requestId,
    requesterBindingId: binding.id,
    text: REQUESTER_LINK_TEXTS.firstQuestion(request.host_name ?? "your host", request.language),
    tokenKey,
  });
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
