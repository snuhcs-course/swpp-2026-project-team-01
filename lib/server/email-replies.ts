import type { MessageStreamEvent } from "eve/client";
import { stripChannelMarkers } from "../contracts/messaging-channel";
import type { RequestLanguage } from "../contracts/request";
import {
  AGENTMAIL_API_URL,
  type AgentMailConfig,
  agentMailConfigFromEnvironment,
  agentMailTransport,
  type AgentMailTransport,
  type ReplyOutcome,
  type ReplyRecipients,
  senderHash,
} from "./agentmail";
import { agentUrlFromEnvironment, type ConversationRuntime, eveRuntime } from "./conversations";
import { database, type Database, type Transaction } from "./database";
import { type EmailKind, noticeStillCurrent } from "./email-delivery";
import { meetingRecipients } from "./email-meeting-people";
import { type EmailParameters, type EmailSecrets, isEmailTemplate, renderEmail } from "./email-templates";
import { signInternalBearer, internalSigningKey } from "./internal-bearer";
import { JobDeferredError, type JobHandler, publishJob } from "./jobs";
import { assertMessagingAdmitted } from "./messaging";
import type { Principal } from "./model-limits";
import { redactCredentials } from "./redaction";
import { openToken, sealToken, type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";
import { reportOutboxStages } from "./outbox-analytics";

// Replies the product inbox sends into a requester's thread
// (requester-email-channel design 6 and 7, D8). recordReply stores a reply in
// the caller's transaction and publishes its email_reply job. A turn reply
// waits for the turn that served its forwarded message: the session-owner hook
// brings its job forward when that turn ends, and the job otherwise retries
// until it does. The job then:
//   1. freezes the text: the turn's final assistant text, redacted, with the
//      footer (a fixed fallback when the turn produced none or its session
//      failed for good), a fixed reply as recorded; a notice is rendered from its
//      template and sealed booking link at each send and stores no text;
//   2. suppresses a reply whose thread was unlinked, and a notice no longer
//      current;
//   3. moves the reply to dispatching and commits before the network call;
//   4. replies to the recorded message with Idempotency-Key equal to the reply
//      ID, recording accepted with the provider's message ID or rejected on a
//      refusal. A notice with no message to reply to (a request with no thread,
//      guest-flow-completion U15) replies in the thread the request has gained
//      since, or is sent as a new message to the contact address, whose thread
//      is then bound to the request (origin notified). An uncertain outcome leaves it dispatching for the next attempt,
//      which sends the same text under the same key while the first dispatch is
//      under 23 hours old; after that, or on a key conflict, it is recorded
//      uncertain and never sent again. Every final state clears the text and
//      the sealed secret.

export const EMAIL_REPLY_JOB = "email_reply";
// AgentMail keeps an Idempotency-Key for 24 hours; retries stop an hour before.
export const REPLY_RETRY_HOURS = 23;
// Attempts double from 20 seconds, so 12 span about three hours: enough for a
// turn queued behind others and for a provider outage.
export const REPLY_ATTEMPTS = 12;
// A turn reply's first attempt; the turn end usually brings it forward.
export const TURN_REPLY_DELAY_SECONDS = 30;
export const MAX_REPLY_CHARS = 20_000;

export type ReplyKind =
  | "turn"
  | "link_confirmation"
  | "start_refusal"
  | "closed"
  | "too_long"
  | "unprocessed"
  | "notice"
  // host-email-cc: a host's email that could not start a meeting, and an email
  // meeting's fixed replies.
  | "delegation_refusal"
  | "booked"
  | "offers"
  | "stopped"
  | "expired"
  | "cancelled";
export type ReplyState = "waiting" | "queued" | "dispatching" | "accepted" | "rejected" | "uncertain" | "suppressed";

export type RecordReply = {
  readonly kind: ReplyKind;
  // One reply per (kind, dedupeKey): a retried recording returns the existing one.
  readonly dedupeKey: string;
  readonly requestId: string | null;
  readonly bindingId: string | null;
  readonly inboxId: string;
  // Null for a notice that starts the request's thread.
  readonly replyToMessageId: string | null;
  readonly language: RequestLanguage;
  // A turn reply names its input and waits for its turn.
  readonly inputId?: string;
  // A fixed reply's text.
  readonly text?: string;
  // A notice's template and parameters, with its secrets sealed.
  readonly template?: EmailKind;
  readonly parameters?: EmailParameters;
  readonly secrets?: EmailSecrets;
  readonly tokenKey?: TokenKey;
  // An email meeting's reply (host-email-cc design 7) names its meeting, and a
  // fixed one freezes its explicit recipients, sealed with tokenKey. A turn
  // reply's recipients are frozen with its text when it is sent.
  readonly emailMeetingId?: string;
  readonly recipients?: ReplyRecipients;
};

export function replyRecipientsContext(replyId: string) {
  return `email_reply_recipients:${replyId}`;
}

export function replySecretContext(replyId: string) {
  return `email_reply:${replyId}`;
}

export async function recordReply(tx: Transaction, reply: RecordReply): Promise<{ id: string; created: boolean }> {
  const [existing] = await tx<{ id: string }[]>`
    select id from app.email_replies where kind = ${reply.kind} and dedupe_key = ${reply.dedupeKey}
  `;
  if (existing) return { created: false, id: existing.id };

  const [row] = await tx<{ id: string }[]>`select gen_random_uuid() as id`;
  const id = row!.id;
  const sealed = reply.secrets && reply.tokenKey ? sealToken(reply.tokenKey, JSON.stringify(reply.secrets), replySecretContext(id)) : null;
  const recipients =
    reply.recipients && reply.tokenKey ? sealToken(reply.tokenKey, JSON.stringify(reply.recipients), replyRecipientsContext(id)) : null;
  const [created] = await tx<{ id: string }[]>`
    insert into app.email_replies
      (id, kind, dedupe_key, request_id, binding_id, email_meeting_id, inbox_id, reply_to_message_id, input_id, template, language,
       parameters, text, secret_ciphertext, secret_key_id, recipients_ciphertext, recipients_key_id, state)
    values
      (${id}, ${reply.kind}, ${reply.dedupeKey}, ${reply.requestId}, ${reply.bindingId}, ${reply.emailMeetingId ?? null}, ${reply.inboxId},
       ${reply.replyToMessageId}, ${reply.inputId ?? null}, ${reply.template ?? null}, ${reply.language},
       ${tx.json((reply.parameters ?? {}) as Parameters<typeof tx.json>[0])}, ${reply.text ?? null},
       ${sealed?.ciphertext ?? null}, ${sealed?.keyId ?? null}, ${recipients?.ciphertext ?? null}, ${recipients?.keyId ?? null},
       ${reply.kind === "turn" ? "waiting" : "queued"})
    on conflict (kind, dedupe_key) do nothing
    returning id
  `;

  if (!created) {
    const [raced] = await tx<{ id: string }[]>`
      select id from app.email_replies where kind = ${reply.kind} and dedupe_key = ${reply.dedupeKey}
    `;
    return { created: false, id: raced!.id };
  }

  reportOutboxStages(tx, [{ channel: "email", failure_category: null, kind: `reply_${reply.kind}`, state: "queued" }]);
  await publishJob(tx, {
    dedupeKey: `reply:${id}`,
    kind: EMAIL_REPLY_JOB,
    maxAttempts: REPLY_ATTEMPTS,
    payload: { replyId: id },
    ...(reply.kind === "turn" ? { runAfter: new Date(Date.now() + TURN_REPLY_DELAY_SECONDS * 1000) } : {}),
  });
  return { created: true, id };
}

// From the session-owner hook when a turn ends: the replies waiting on inputs
// that session completed, or on any input of a session that failed for good,
// are due now, so the next worker run sends them.
export async function wakeTurnReplies(db: Database, sessionId: string) {
  await db`
    update app.jobs j set run_after = now(), updated_at = now()
    from app.email_replies e
    join app.conversation_inputs i on i.id = e.input_id
    join app.agent_sessions s on s.session_id = i.session_id
    where i.session_id = ${sessionId} and (i.state = 'completed' or s.state = 'failed') and e.state = 'waiting'
      and j.kind = ${EMAIL_REPLY_JOB} and j.state = 'pending' and j.payload ->> 'replyId' = e.id::text
  `;
}

// ---------------------------------------------------------------------------
// Texts

const FOOTER: Readonly<Record<RequestLanguage, string>> = {
  en: "To pick a time or agree to one, open the booking link Find Me a Time emailed you. Replies to this thread reach the assistant.",
  ko: "시간을 고르거나 동의하려면 Find Me a Time이 이메일로 보낸 예약 링크를 여세요. 이 스레드에 답장하면 어시스턴트에게 전달됩니다.",
};

const FALLBACK: Readonly<Record<RequestLanguage, string>> = {
  en: "I could not finish a reply. Please write again, or continue at your booking link.",
  ko: "답변을 마치지 못했습니다. 다시 보내 주시거나 예약 링크에서 이어 가 주세요.",
};

// An email meeting's turn reply says what Thyme is and how to remove it
// (host-email-cc, first reply discloses), and carries no booking link.
const MEETING_FOOTER: Readonly<Record<RequestLanguage, (host: string) => string>> = {
  en: (host) => `Thyme is an AI scheduling assistant acting for ${host}. Reply "stop" to remove it from this thread.`,
  ko: (host) => `Thyme은 ${host}님을 대신해 일정을 잡는 AI 어시스턴트입니다. 이 스레드에서 빼려면 "stop"이라고 답해 주세요.`,
};

export function withMeetingFooter(text: string, language: RequestLanguage, host: string) {
  const body = text.trim().slice(0, MAX_REPLY_CHARS);
  return `${body}\n\n--\n${MEETING_FOOTER[language](host)}`;
}

const MEETING_FALLBACK: Readonly<Record<RequestLanguage, string>> = {
  en: "I could not finish a reply. Please write again.",
  ko: "답변을 마치지 못했습니다. 다시 보내 주세요.",
};

export function withFooter(text: string, language: RequestLanguage) {
  const body = text.trim().slice(0, MAX_REPLY_CHARS);
  return `${body}\n\n--\n${FOOTER[language]}`;
}

// Email and iMessage replies are plain text, so the chat's Markdown marks
// (bold, headings, code) would show as symbols: they are dropped, their words kept.
export function plainText(text: string) {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/`([^`\n]+)`/g, "$1");
}

// The turn's final assistant text: the message.completed texts that end a step
// with something other than tool calls, among the events the input's delivery
// owns, in order, as plain text without a leading channel marker (#410). Every
// channel reply, host or guest, iMessage, WhatsApp, SMS, KakaoTalk or email, is read
// here.
export function turnReplyText(events: readonly MessageStreamEvent[], deliveryIds: readonly string[]) {
  const owned = new Set(deliveryIds);
  const texts = events
    .filter((event) => event.meta.deliveryIds?.some((id) => owned.has(id)))
    .filter((event) => event.type === "message.completed")
    .map((event) => event.data as { message?: string; finishReason?: string })
    .filter((data) => data.finishReason !== "tool-calls" && typeof data.message === "string")
    .map((data) => stripChannelMarkers(plainText(data.message!.trim())).trim())
    .filter(Boolean);

  return texts.length > 0 ? texts.join("\n\n") : null;
}

// ---------------------------------------------------------------------------
// The job

export type EmailReplyDependencies = {
  // Its own connection: dispatching commits before the send, outside the job's
  // transaction.
  readonly db: Database;
  readonly config: AgentMailConfig;
  readonly tokenKeys: readonly TokenKey[];
  readonly runtime: ConversationRuntime;
  readonly signingKey: string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly transport?: AgentMailTransport;
};

function replyDependenciesFromEnvironment(): EmailReplyDependencies {
  return {
    config: agentMailConfigFromEnvironment(),
    db: database(),
    runtime: eveRuntime(agentUrlFromEnvironment()),
    signingKey: internalSigningKey(),
    tokenKeys: [tokenKeyFromEnvironment()],
  };
}

type ReplyRow = {
  readonly id: string;
  readonly kind: ReplyKind;
  readonly request_id: string | null;
  readonly binding_id: string | null;
  readonly email_meeting_id: string | null;
  readonly recipients_ciphertext: string | null;
  readonly recipients_key_id: string | null;
  readonly inbox_id: string;
  readonly reply_to_message_id: string | null;
  readonly input_id: string | null;
  readonly template: string | null;
  readonly language: RequestLanguage;
  readonly parameters: EmailParameters;
  readonly text: string | null;
  readonly secret_ciphertext: string | null;
  readonly secret_key_id: string | null;
  readonly state: ReplyState;
  readonly expired: boolean;
};

// Final states clear the text and the sealed secret in the same write.
async function finish(
  tx: Transaction | Database,
  replyId: string,
  from: ReplyState,
  to: "accepted" | "rejected" | "uncertain" | "suppressed",
  evidence: Record<string, unknown>,
  providerMessageId: string | null = null,
) {
  const rows = await tx<{ kind: string }[]>`
    update app.email_replies
    set state = ${to}, evidence = ${tx.json(evidence as Parameters<typeof tx.json>[0])}, provider_message_id = ${providerMessageId},
        text = null, secret_ciphertext = null, secret_key_id = null, recipients_ciphertext = null, recipients_key_id = null,
        completed_at = now(), updated_at = now()
    where id = ${replyId} and state = ${from}
    returning kind
  `;
  reportOutboxStages(tx, rows.map((row) => ({ channel: "email", failure_category: null, kind: `reply_${row.kind}`, state: to })));
  return rows.count > 0;
}

// A notice's subject and text, rendered from its template and sealed secrets, or null.
function renderNotice(deps: EmailReplyDependencies, reply: ReplyRow) {
  if (!reply.template || !isEmailTemplate(reply.template) || !reply.secret_ciphertext || !reply.secret_key_id) return null;

  try {
    const secrets = JSON.parse(
      openToken(deps.tokenKeys, { ciphertext: reply.secret_ciphertext, keyId: reply.secret_key_id }, replySecretContext(reply.id)),
    ) as EmailSecrets;
    const rendered = renderEmail(reply.template, reply.language, reply.parameters, secrets);
    return { subject: rendered.subject, text: rendered.text };
  } catch {
    return null;
  }
}

async function activeThreadOf(q: Transaction, requestId: string) {
  const [thread] = await q<{ id: string; last_message_id: string }[]>`
    select id, last_message_id from app.email_threads where request_id = ${requestId} and state = 'active'
  `;
  return thread ?? null;
}

// The contact address a thread-starting notice goes to, read at dispatch.
async function newThreadRecipient(q: Transaction, reply: Pick<ReplyRow, "reply_to_message_id" | "request_id">) {
  if (reply.reply_to_message_id !== null || !reply.request_id) return null;
  const [request] = await q<{ contact_email: string | null }[]>`select contact_email from app.requests where id = ${reply.request_id}`;
  return request?.contact_email ?? null;
}

// Binds the thread a notice started to its request and the contact address, as
// a started thread is bound to its sender (guest-flow-completion U15). A thread
// the request gained meanwhile keeps it.
async function bindNotifiedThread(
  tx: Transaction,
  deps: EmailReplyDependencies,
  reply: Pick<ReplyRow, "id" | "inbox_id" | "request_id">,
  address: string,
  threadId: string,
  messageId: string,
) {
  const [bound] = await tx<{ id: string }[]>`
    insert into app.email_threads (request_id, inbox_id, thread_id, origin, sender_hash, bound_by_receipt_id, last_message_id)
    values (${reply.request_id}, ${reply.inbox_id}, ${threadId}, 'notified', ${senderHash(deps.tokenKeys[0]!, address)}, null, ${messageId})
    on conflict do nothing
    returning id
  `;
  if (bound) await tx`update app.email_replies set binding_id = ${bound.id} where id = ${reply.id}`;
}

// A meeting reply's frozen recipients, or null when none are sealed yet.
function openRecipients(deps: EmailReplyDependencies, reply: Pick<ReplyRow, "id" | "recipients_ciphertext" | "recipients_key_id">) {
  if (!reply.recipients_ciphertext || !reply.recipients_key_id) return null;
  return JSON.parse(
    openToken(deps.tokenKeys, { ciphertext: reply.recipients_ciphertext, keyId: reply.recipients_key_id }, replyRecipientsContext(reply.id)),
  ) as ReplyRecipients;
}

async function meetingOf(q: Transaction, meetingId: string) {
  const [row] = await q<{ ended: boolean; latest_message_id: string; host_name: string | null }[]>`
    select m.state in ('stopped', 'expired', 'cancelled') as ended, m.latest_message_id,
           coalesce(s.settings ->> 'displayName', a.display_name) as host_name
    from app.email_meetings m join app.host_accounts a on a.id = m.host_account_id
    left join app.host_settings s on s.host_account_id = m.host_account_id
    where m.id = ${meetingId}
  `;
  return row ? { ended: row.ended, hostName: row.host_name?.trim() || "the host", latestMessageId: row.latest_message_id } : null;
}

// The turn is not over yet: the job tries again later, and the attempt is
// reported as deferred rather than failed (#583).
export class TurnNotEndedError extends JobDeferredError {
  constructor() {
    super("turn_not_ended", "The turn that serves this message has not ended.");
    this.name = "TurnNotEndedError";
  }
}

// The text of a turn reply, read from the session's recorded events.
async function turnText(deps: EmailReplyDependencies, reply: ReplyRow) {
  const [input] = await deps.db<
    {
      state: string;
      delivery_ids: string[];
      session_id: string | null;
      discussion_id: string;
      generation: number | null;
      principal_id: string | null;
      principal_type: string | null;
      session_state: string | null;
    }[]
  >`
    select i.state, i.delivery_ids, i.session_id, i.discussion_id, s.generation, s.principal_id, s.principal_type,
           s.state as session_state
    from app.conversation_inputs i left join app.agent_sessions s on s.session_id = i.session_id
    where i.id = ${reply.input_id!}
  `;

  if (!input) return { done: true as const, text: null };
  // A session that failed for good ends no turn: the fallback answers instead.
  if (input.session_state === "failed") return { done: true as const, text: null };
  if (input.state !== "completed") throw new TurnNotEndedError();
  if (!input.session_id || input.delivery_ids.length === 0) return { done: true as const, text: null };

  const bearer = signInternalBearer(
    {
      discussionId: input.discussion_id,
      generation: input.generation!,
      kind: "read",
      principal: { id: input.principal_id!, type: input.principal_type as Principal["type"] },
      sessionId: input.session_id,
    },
    deps.signingKey,
  );
  const events: MessageStreamEvent[] = [];

  for await (const event of deps.runtime.readRecordedEvents(input.session_id, bearer, AbortSignal.timeout(10_000))) {
    events.push(event);
  }

  return { done: true as const, text: turnReplyText(events, input.delivery_ids) };
}

export type ReplyJobOutcome = { readonly replyId: string | null; readonly state: ReplyState | "missing" };

export function createEmailReplyHandler(load: () => EmailReplyDependencies = replyDependenciesFromEnvironment): JobHandler {
  const handler: JobHandler = async (tx, job): Promise<ReplyJobOutcome> => {
    const replyId = typeof job.payload.replyId === "string" ? job.payload.replyId : null;
    if (!replyId) return { replyId, state: "missing" };

    const deps = load();
    const transport = deps.transport ?? agentMailTransport(deps.config, deps.env);
    // A denied environment touches no reply state.
    assertMessagingAdmitted(transport.endpoint, deps.env);
    const select = (q: Transaction | Database) => q<ReplyRow[]>`
      select id, kind, request_id, binding_id, email_meeting_id, recipients_ciphertext, recipients_key_id, inbox_id,
             reply_to_message_id, input_id, template, language, parameters,
             text, secret_ciphertext, secret_key_id, state,
             coalesce(first_dispatched_at < now() - make_interval(hours => ${REPLY_RETRY_HOURS}), false) as expired
      from app.email_replies where id = ${replyId}
      for update
    `;

    // A turn reply's text is read before anything is locked: reading the
    // session can take seconds.
    const [peek] = await deps.db<{ kind: ReplyKind; state: ReplyState }[]>`
      select kind, state from app.email_replies where id = ${replyId}
    `;
    if (!peek) return { replyId, state: "missing" };

    let readText: string | null | undefined;

    if (peek.kind === "turn" && peek.state === "waiting") {
      const [row] = await select(deps.db);
      readText = row ? (await turnText(deps, row)).text : null;
    }

    // Phase 1, committed before any network call.
    const claim = await deps.db.begin(async (claimTx) => {
      const [reply] = await select(claimTx);
      if (!reply) return { state: "missing" as const };

      if (reply.state === "dispatching") {
        if (reply.expired) {
          await finish(claimTx, reply.id, "dispatching", "uncertain", { reason: "retry_horizon" });
          return { state: "uncertain" as const };
        }
        // Sent again below with the same key and the same text: a notice is
        // rendered again from its sealed parameters, which gives the same text.
        assertMessagingAdmitted(transport.endpoint, deps.env);
        const again = reply.kind === "notice" ? renderNotice(deps, reply) : { subject: "", text: reply.text };
        if (again === null || again.text === null) {
          await finish(claimTx, reply.id, "dispatching", "uncertain", { reason: "unrenderable" });
          return { state: "uncertain" as const };
        }
        return {
          recipients: openRecipients(deps, reply),
          reply,
          state: "dispatching" as const,
          subject: again.subject,
          text: again.text,
          to: await newThreadRecipient(claimTx, reply),
        };
      }

      if (reply.state !== "waiting" && reply.state !== "queued") return { state: reply.state };

      // An email meeting that stopped, expired or was cancelled gets no
      // further turn replies (host-email-cc design 8).
      const meeting = reply.email_meeting_id ? await meetingOf(claimTx, reply.email_meeting_id) : null;
      if (meeting && reply.kind === "turn" && meeting.ended) {
        await finish(claimTx, reply.id, reply.state, "suppressed", { reason: "meeting_ended" });
        return { state: "suppressed" as const };
      }

      if (reply.binding_id) {
        const [binding] = await claimTx<{ state: string }[]>`select state from app.email_threads where id = ${reply.binding_id}`;
        if (binding?.state !== "active") {
          await finish(claimTx, reply.id, reply.state, "suppressed", { reason: "thread_unlinked" });
          return { state: "suppressed" as const };
        }
      }

      if (reply.kind === "notice" && reply.request_id && reply.template && isEmailTemplate(reply.template)) {
        if (!(await noticeStillCurrent(claimTx, reply.template, reply.request_id, reply.parameters))) {
          await finish(claimTx, reply.id, reply.state, "suppressed", { reason: "notice_not_current" });
          return { state: "suppressed" as const };
        }
      }

      // Denied environments fail the attempt before dispatching; nothing is
      // marked and nothing falls back.
      assertMessagingAdmitted(transport.endpoint, deps.env);

      let text: string;
      let subject = "";

      if (reply.kind === "turn" && meeting) {
        if (readText === undefined) throw new TurnNotEndedError();
        text = withMeetingFooter(redactCredentials(readText ?? MEETING_FALLBACK[reply.language], { bareUuids: true }), reply.language, meeting.hostName);
      } else if (reply.kind === "turn") {
        if (readText === undefined) throw new TurnNotEndedError();
        // The model's text is redacted like any input, so no link or code leaves.
        text = withFooter(redactCredentials(readText ?? FALLBACK[reply.language], { bareUuids: true }), reply.language);
      } else if (reply.kind === "notice") {
        const rendered = renderNotice(deps, reply);
        if (rendered === null) {
          await finish(claimTx, reply.id, reply.state, "rejected", { reason: "unrenderable" });
          return { state: "rejected" as const };
        }
        ({ subject, text } = rendered);
      } else {
        text = reply.text ?? "";
      }

      // A notice keeps only its sealed parameters until a final state, so no
      // usable booking link is stored while it may be sent again.
      // A notice with no message to reply to replies in the thread the request
      // has gained since it was recorded, if any; the choice is fixed here.
      const target = reply.reply_to_message_id === null && reply.request_id ? await activeThreadOf(claimTx, reply.request_id) : null;
      if (target) {
        await claimTx`
          update app.email_replies set reply_to_message_id = ${target.last_message_id}, binding_id = ${target.id}
          where id = ${reply.id}
        `;
      }
      let fixed = target ? { ...reply, binding_id: target.id, reply_to_message_id: target.last_message_id } : reply;

      // A meeting's turn reply answers the meeting's latest accepted message and
      // goes to the people that message left on the thread (design 7): both are
      // fixed here, the recipients sealed with the text, so a retry sends the same.
      let recipients: ReplyRecipients | null = openRecipients(deps, reply);
      if (meeting && recipients === null) {
        recipients = await meetingRecipients(claimTx, deps.tokenKeys, reply.email_meeting_id!);
        const sealedRecipients = sealToken(deps.tokenKeys[0]!, JSON.stringify(recipients), replyRecipientsContext(reply.id));
        fixed = { ...fixed, reply_to_message_id: meeting.latestMessageId };
        await claimTx`
          update app.email_replies
          set recipients_ciphertext = ${sealedRecipients.ciphertext}, recipients_key_id = ${sealedRecipients.keyId},
              reply_to_message_id = ${meeting.latestMessageId}
          where id = ${reply.id}
        `;
      }

      await claimTx`
        update app.email_replies
        set state = 'dispatching', text = ${reply.kind === "notice" ? null : text},
            first_dispatched_at = coalesce(first_dispatched_at, now()), updated_at = now()
        where id = ${reply.id}
      `;
      return { recipients, reply: fixed, state: "dispatching" as const, subject, text, to: await newThreadRecipient(claimTx, fixed) };
    });

    if (claim.state !== "dispatching") return { replyId, state: claim.state };

    let outcome: ReplyOutcome;

    try {
      outcome =
        claim.reply.reply_to_message_id === null
          ? claim.to
            ? await transport.send(claim.reply.inbox_id, { subject: claim.subject, text: claim.text, to: claim.to }, claim.reply.id)
            : // No contact address left to write to: nothing can be sent.
              ({ httpStatus: 0, status: "rejected" } as const)
          : await transport.reply(claim.reply.inbox_id, claim.reply.reply_to_message_id, claim.text, claim.reply.id, claim.recipients ?? undefined);
    } catch {
      outcome = { httpStatus: null, reason: "lost_response", status: "uncertain" };
    }

    if (outcome.status === "accepted") {
      if (claim.reply.reply_to_message_id === null && claim.to && outcome.threadId && claim.reply.request_id) {
        await bindNotifiedThread(tx, deps, claim.reply, claim.to, outcome.threadId, outcome.messageId);
      }
      await finish(tx, replyId, "dispatching", "accepted", { threadId: outcome.threadId }, outcome.messageId);
      return { replyId, state: "accepted" };
    }

    if (outcome.status === "rejected") {
      await finish(tx, replyId, "dispatching", "rejected", { httpStatus: outcome.httpStatus });
      return { replyId, state: "rejected" };
    }

    if (outcome.reason === "conflict") {
      await finish(tx, replyId, "dispatching", "uncertain", { httpStatus: outcome.httpStatus, reason: "conflict" });
      return { replyId, state: "uncertain" };
    }

    // Uncertain: the next attempt sends the same text under the same key.
    throw new Error(`Reply outcome uncertain (${outcome.reason}).`);
  };

  // Attempts spent: a reply that may have gone out is uncertain; one that never
  // left (its turn never ended, or the environment denied it) is suppressed.
  handler.onExhausted = async (tx, job) => {
    const replyId = typeof job.payload.replyId === "string" ? job.payload.replyId : null;
    if (!replyId) return;
    await finish(tx, replyId, "dispatching", "uncertain", { reason: "attempts_exhausted" });
    await finish(tx, replyId, "waiting", "suppressed", { reason: "attempts_exhausted" });
    await finish(tx, replyId, "queued", "suppressed", { reason: "attempts_exhausted" });
  };

  handler.messagingEndpoint = () => {
    try {
      const deps = load();
      return (deps.transport ?? agentMailTransport(deps.config, deps.env)).endpoint;
    } catch {
      return AGENTMAIL_API_URL;
    }
  };

  return handler;
}
