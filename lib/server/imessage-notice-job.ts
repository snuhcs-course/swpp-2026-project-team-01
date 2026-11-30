import { changeLines } from "./booking-emails";
import { hostRequestUrl, type ProposalTermsRow, proposalTerms } from "./booking-notices";
import { type ChannelLanguage, hostConversationLanguage } from "./channel-language";
import { channelReplies, locale } from "./channel-texts";
import { database, type Database, type Transaction } from "./database";
import { TUTORIAL_TEXT } from "./host-tutorial";
import { readHostRequest } from "./host-requests";
import { decisionButtons, requestRef, requestSummary } from "./imessage-commands";
import { activeBindingOfHost, bindingRecipient } from "./imessage-links";
import { awaitingAgreementVersion, type GuestNotice, guestNoticeKey, type HostNotice, noticeKey } from "./imessage-notices";
import { agreementNoticeText, readAgreementSummary } from "./agreement-notice";
import { recordOutbound } from "./imessage-outbox";
import type { WhatsAppButtons } from "./photon";
import { selectSentRequest } from "./host-conversation-bindings";
import { activeRequesterBinding, requesterBindingRecipient } from "./requester-imessage-bindings";
import type { JobHandler } from "./jobs";
import type { HostRequestView } from "../contracts/host-request";
import { isValidTimeZone } from "../contracts/timezone";
import { HOST_QUESTION_PREFIX } from "../contracts/host-question";
import { appOriginsFromEnvironment } from "./same-origin";
import { type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// The imessage_notice job (host-imessage-channel design 10, D12): freezes one
// host summary from the event's own records (the proposal version or the
// booking it names) into one outbound message to the active binding, once per
// event, and skips an awaiting-approval summary whose version is no longer the
// latest. A delivery result never changes request or booking state. A guest's
// notice (guest-flow-completion design 4) goes to the request's active guest
// binding instead, in the request's language, and never carries the booking
// link; the booking confirmation is the last one, so the binding then ends.
// On Telegram the awaiting-approval summary carries the proposal's decision
// buttons (host-telegram-channel design 7, D8); other channels ignore them.
// A host notice follows the language of the host's conversation and asks for
// no command (channel-actions-in-words D3, D4).

export type NoticeJobDependencies = {
  readonly db: Database;
  readonly tokenKey: TokenKey;
  readonly tokenKeys: readonly TokenKey[];
  readonly origin: string;
};

function noticeDependenciesFromEnvironment(): NoticeJobDependencies {
  const tokenKey = tokenKeyFromEnvironment();
  return { db: database(), origin: appOriginsFromEnvironment().appOrigin, tokenKey, tokenKeys: [tokenKey] };
}

function meetingTime(start: Date, end: Date, zone: string, locale = "en-US") {
  const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: zone, weekday: "short" }).format(start);
  const clock = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone: zone });
  return `${day}, ${clock.format(start)}–${clock.format(end)} (${zone})`;
}

function bullets(lines: readonly string[]) {
  return lines.map((line) => `- ${line}`);
}

export const GUEST_NOTICE_TEXTS = {
  en: {
    status_new_version: (host: string, when: string, changes: readonly string[] = []) =>
      changes.length > 0
        ? [`❓ ${host} changed the meeting details`, ...bullets(changes), "", "Nothing is agreed yet. Reply here to agree or ask for something else."].join("\n")
        : `❓ ${host} changed the meeting details\n${when}\n\nNothing is agreed yet. Reply here to agree or ask for something else.`,
    status_declined: (host: string) => `ℹ️ ${host} declined this meeting request.\nIt is closed. Reply here if you'd like to ask again.`,
    status_expired: (host: string) => `ℹ️ Your meeting request with ${host} expired.\nReply here if you'd like to try again.`,
    status_pending: (host: string, when: string) =>
      `ℹ️ ${host} approved the meeting\n${when}\n\nGoogle Calendar is still confirming it. Nothing is booked yet; I'll tell you when it is.`,
    booking_confirmation: (host: string, when: string) =>
      `✅ Booked with ${host}\n${when}\n\nThe invitation is in your email. Ask here anytime about the time or place.`,
    status_change_dropped: (host: string, when: string, reason: "declined" | "expired") =>
      reason === "declined"
        ? `ℹ️ ${host} kept your meeting as it was.\n${when}`
        : `ℹ️ Your change wasn't settled in time.\nYour meeting with ${host} stays at ${when}.`,
    status_cancelled: (host: string, when: string) =>
      `ℹ️ ${host} cancelled your meeting\n${when}\n\nThe calendar invitation is cancelled too. Write here if you'd like to ask for a new time.`,
  },
  ko: {
    status_new_version: (host: string, when: string, changes: readonly string[] = []) =>
      changes.length > 0
        ? [`❓ ${host}님이 미팅 내용을 바꾸어 보냈어요`, ...bullets(changes), "", "아직 합의된 것은 없어요. 동의하거나 다른 것을 원하시면 답장해 주세요."].join("\n")
        : `❓ ${host}님이 미팅 내용을 바꾸어 보냈어요\n${when}\n\n아직 합의된 것은 없어요. 동의하거나 다른 것을 원하시면 답장해 주세요.`,
    status_declined: (host: string) => `ℹ️ ${host}님이 미팅 요청을 거절했어요.\n요청은 종료됐어요. 다시 요청하려면 여기에 답장해 주세요.`,
    status_expired: (host: string) => `ℹ️ ${host}님과의 미팅 요청이 만료됐어요.\n다시 시도하려면 여기에 답장해 주세요.`,
    status_pending: (host: string, when: string) =>
      `ℹ️ ${host}님이 미팅을 승인했어요\n${when}\n\nGoogle Calendar에서 아직 확인 중이에요. 확정되면 여기로 알려 드릴게요.`,
    booking_confirmation: (host: string, when: string) =>
      `✅ ${host}님과 예약됐어요\n${when}\n\n초대장은 이메일에 있어요. 시간이나 장소가 궁금하면 여기로 물어보세요.`,
    status_change_dropped: (host: string, when: string, reason: "declined" | "expired") =>
      reason === "declined"
        ? `ℹ️ ${host}님이 미팅을 원래대로 유지했어요.\n${when}에 그대로 진행돼요.`
        : `ℹ️ 변경이 기한 안에 마무리되지 않았어요.\n${host}님과의 미팅은 ${when} 그대로예요.`,
    status_cancelled: (host: string, when: string) =>
      `ℹ️ ${host}님이 미팅을 취소했어요\n${when}\n\n캘린더 초대도 취소돼요. 새 시간을 원하시면 여기에 적어 주세요.`,
  },
} as const;

// #327 host-question: one fixed wrapper around the host's exact words.
export function hostQuestionNoticeText(language: "en" | "ko", question: string) {
  return language === "ko"
    ? `❓ 미팅 호스트의 질문\n${question}\n\n여기나 예약 페이지의 대화에서 답해 주세요.`
    : `❓ ${HOST_QUESTION_PREFIX}\n${question}\n\nReply here or in your booking page conversation.`;
}

// A guest notice's text from the event's own records, or null when the record is gone.
async function guestNoticeText(q: Transaction, requestId: string, notice: Exclude<GuestNotice, { kind: "agreement_sent" }>) {
  // #327 host-question: read the one authored input so the web and messenger
  // show the same host words; a closed request suppresses a queued question.
  if (notice.kind === "host_question") {
    const [question] = await q<{ language: string | null; message: string }[]>`
      select r.details ->> 'language' as language, i.message
      from app.requests r
      join app.discussions d on d.principal_type = 'requester_request' and d.principal_id = r.id and d.audience = 'requester'
      join app.conversation_inputs i on i.discussion_id = d.id and i.id = ${notice.inputId}
      where r.id = ${requestId} and r.closed_at is null
    `;
    if (!question?.message.startsWith(HOST_QUESTION_PREFIX)) return null;
    const text = question.message.slice(HOST_QUESTION_PREFIX.length).trim();
    return hostQuestionNoticeText(question.language === "ko" ? "ko" : "en", text);
  }
  const [request] = await q<{ host_name: string | null; language: string | null; timezone: string | null }[]>`
    select s.settings ->> 'displayName' as host_name, r.details ->> 'language' as language, r.details ->> 'timezone' as timezone
    from app.requests r left join app.host_settings s on s.host_account_id = r.host_account_id
    where r.id = ${requestId}
  `;
  if (!request) return null;
  const language = request.language === "ko" ? "ko" : "en";
  const texts = GUEST_NOTICE_TEXTS[language];
  const host = request.host_name ?? (language === "ko" ? "호스트" : "Your host");

  if (notice.kind === "status_declined" || notice.kind === "status_expired") return texts[notice.kind](host);

  const zone = request.timezone && isValidTimeZone(request.timezone) ? request.timezone : "UTC";
  const timeOf = (start: Date, end: Date) => meetingTime(start, end, zone, language === "ko" ? "ko-KR" : "en-US");

  // A new version names what changed from the version it replaces, as its
  // email does (#198).
  if (notice.kind === "status_new_version") {
    const versions = await q<(ProposalTermsRow & { version: number })[]>`
      select version, start_at, end_at, details ->> 'mode' as mode, details ->> 'location' as location
      from app.proposals where request_id = ${requestId} and version in (${notice.version}, ${notice.version - 1})
    `;
    const next = versions.find((row) => row.version === notice.version);
    if (!next) return null;
    const previous = versions.find((row) => row.version === notice.version - 1);
    const changes = previous
      ? changeLines(proposalTerms(previous), proposalTerms(next), language, (terms) => timeOf(new Date(terms.start), new Date(terms.end)))
      : [];
    return texts.status_new_version(host, timeOf(next.start_at, next.end_at), changes);
  }

  const [meeting] = await q<{ start_at: Date; end_at: Date }[]>`
    select start_at, end_at from app.bookings where id = ${notice.bookingId} and request_id = ${requestId}
  `;
  if (!meeting) return null;
  if (notice.kind === "status_change_dropped") return texts.status_change_dropped(host, timeOf(meeting.start_at, meeting.end_at), notice.reason);
  return texts[notice.kind](host, timeOf(meeting.start_at, meeting.end_at));
}

// The agreement notice's text while its version still awaits the host's
// approval, or null once the guest changed it or the host decided.
async function agreementText(q: Transaction, requestId: string, version: number) {
  if ((await awaitingAgreementVersion(q, requestId)) !== version) return null;
  const summary = await readAgreementSummary(q, requestId, version);
  return summary ? agreementNoticeText(summary) : null;
}

async function recordGuestNotice(tx: Transaction, deps: NoticeJobDependencies, requestId: string, notice: GuestNotice) {
  const binding = await activeRequesterBinding(tx, requestId);
  if (!binding) return { queued: false };
  if (notice.kind === "agreement_sent" && notice.bindingId !== binding.id) return { queued: false };

  const text = notice.kind === "agreement_sent" ? await agreementText(tx, requestId, notice.version) : await guestNoticeText(tx, requestId, notice);
  if (!text) return { queued: false };

  await recordOutbound(tx, {
    dedupeKey: guestNoticeKey(requestId, notice),
    kind: "notice",
    recipient: requesterBindingRecipient(deps.tokenKeys, binding),
    recipientHash: binding.sender_hash,
    requestId,
    requesterBindingId: binding.id,
    text,
    tokenKey: deps.tokenKey,
  });
  // In the guest-host's own host conversation the notice selects its request,
  // so the next plain reply goes to it (host-as-guest-messenger, R01 M-6).
  await selectSentRequest(tx, binding);
  return { queued: true };
}

// A revised request names the earlier one (guest-flow-completion design 5).
export function followsText(view: Pick<HostRequestView, "revisedFrom">, language: ChannelLanguage) {
  if (!view.revisedFrom) return "";
  const texts = channelReplies(language);
  switch (view.revisedFrom.outcome) {
    case "declined":
      return texts.followsDecline(view.revisedFrom.ref);
    case "expired":
      return texts.followsExpired(view.revisedFrom.ref);
    case "withdrawn":
      return texts.followsWithdrawal(view.revisedFrom.ref);
  }
}

export function weeklyLimitHoldText(language: ChannelLanguage, ref: string, requester: string, limit: number) {
  return language === "ko"
    ? `❓ 한도를 넘겨 진행할까요?\n요청 ${ref} · ${requester}님\n가능한 시간이 모두 주간 한도(${limit}회)에 걸려 게스트가 시간을 고르지 못하고 있어요.\n\n이번 요청만 한도를 넘어 진행할까요?`
    : `❓ Weekly limit decision needed\nRequest ${ref} · ${requester}\nEvery available time falls in a week at your limit of ${limit} meetings, so the guest cannot choose a time.\n\nAllow this request beyond the weekly limit?`;
}

// The notice's text, with the decision buttons a WhatsApp summary of a proposal
// awaiting approval carries (host-whatsapp-channel D17), or null when it no
// longer applies.
async function noticeText(
  q: Transaction,
  deps: NoticeJobDependencies,
  hostAccountId: string,
  requestId: string,
  notice: HostNotice,
  channel: string,
): Promise<{ text: string; buttons?: WhatsAppButtons } | null> {
  const view = await readHostRequest(q, hostAccountId, requestId);
  if (!view) return null;
  const language = await hostConversationLanguage(q, hostAccountId);
  const texts = channelReplies(language);
  const ref = requestRef(requestId);
  const link = hostRequestUrl(deps.origin, requestId);
  const follows = followsText(view, language);

  switch (notice.kind) {
    // No longer queued (#122); kept so a notice queued before the change still reads.
    case "new_request":
      return { text: texts.newRequest([texts.request(ref, view.requester.name, view.details.purpose), follows].filter(Boolean).join(" ")) };
    case "sample_request": {
      if (!view.sample || view.state !== "awaiting_host_approval") return null;
      const tutorial = TUTORIAL_TEXT[language];
      return {
        buttons: decisionButtons(view, language),
        text: [`❓ ${tutorial.sample}`, requestSummary(view, language), channel === "imessage" ? link : "", tutorial.guide].filter(Boolean).join("\n\n"),
      };
    }
    // The host's first message about a request (#122): the guest has picked and
    // agreed to a time, so the summary names the request and what it follows.
    case "awaiting_approval": {
      if (view.sample || view.state !== "awaiting_host_approval" || view.proposal?.version !== notice.version) return null;
      return {
        buttons: decisionButtons(view, language),
        text: [texts.readyForApproval, requestSummary(view, language), follows, texts.selectedRequest].filter(Boolean).join("\n\n"),
      };
    }
    case "weekly_limit_hold": {
      const [current] = await q<{ revision: number; settings_revision: number | null; weekly_limit: number | null }[]>`
        select r.revision, s.revision as settings_revision, nullif(s.settings ->> 'weeklyLimit', '')::int as weekly_limit
        from app.requests r left join app.host_settings s on s.host_account_id = r.host_account_id
        where r.id = ${requestId}
      `;
      if (
        !current || current.revision !== notice.requestRevision || current.settings_revision !== notice.settingsRevision ||
        current.weekly_limit !== notice.weeklyLimit || !view.evaluation?.weeklyLimitHold
      ) return null;
      return { text: weeklyLimitHoldText(language, ref, view.requester.name, notice.weeklyLimit) };
    }
    default: {
      const [booking] = await q<{ start_at: Date; end_at: Date }[]>`
        select start_at, end_at from app.bookings where id = ${notice.bookingId} and request_id = ${requestId}
      `;
      if (!booking) return null;
      const when = meetingTime(booking.start_at, booking.end_at, view.hostTimezone, locale(language));
      if (notice.kind === "booking_confirmed") return { text: texts.booked(view.requester.name, when) };
      if (notice.kind === "booking_failed") return { text: texts.bookingFailed(ref, when, link) };
      if (notice.kind === "booking_cancelled") return { text: texts.bookingCancelled(view.requester.name, when) };
      if (notice.kind === "booking_event_left") return { text: texts.bookingEventLeft(ref, when, link) };
      // booking_pending: no longer queued (#173); kept so a notice queued before the change still reads.
      return { text: texts.bookingSlow(ref, when, link) };
    }
  }
}

export function createImessageNoticeHandler(load: () => NoticeJobDependencies = noticeDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const requestId = typeof job.payload.requestId === "string" ? job.payload.requestId : null;
    const notice = job.payload.notice as HostNotice | GuestNotice | undefined;
    if (!requestId || !notice?.kind) return { queued: false };

    const deps = load();
    if (job.payload.audience === "requester") return recordGuestNotice(tx, deps, requestId, job.payload.notice as GuestNotice);

    const [request] = await tx<{ host_account_id: string }[]>`select host_account_id from app.requests where id = ${requestId}`;
    if (!request) return { queued: false };

    const binding = await activeBindingOfHost(tx, request.host_account_id);
    if (!binding) return { queued: false };

    const hostNotice = notice as HostNotice;
    if (hostNotice.kind === "sample_request" && hostNotice.bindingId !== binding.id) return { queued: false };
    const summary = await noticeText(tx, deps, request.host_account_id, requestId, hostNotice, binding.channel);
    if (!summary) return { queued: false };

    await recordOutbound(tx, {
      bindingId: binding.id,
      buttons: summary.buttons,
      dedupeKey: noticeKey(requestId, hostNotice),
      hostAccountId: request.host_account_id,
      kind: "notice",
      recipient: bindingRecipient(deps.tokenKeys, binding),
      recipientHash: binding.sender_hash,
      requestId,
      text: summary.text,
      tokenKey: deps.tokenKey,
    });
    // The host's next plain reply goes to this request, so a decision on the
    // approval or weekly-limit question reaches the discussion that can act.
    if (hostNotice.kind === "sample_request") {
      await tx`update app.imessage_bindings set selected_request_id = ${requestId} where id = ${binding.id} and state = 'active'`;
    } else if (hostNotice.kind === "awaiting_approval" || hostNotice.kind === "weekly_limit_hold") {
      // Keep a tutorial's unqualified replies away from a real request even
      // when a new guest proposal arrives while the host is practising.
      await tx`select id from app.imessage_bindings where id = ${binding.id} for no key update`;
      await tx`
        update app.imessage_bindings b set selected_request_id = ${requestId}
        where b.id = ${binding.id} and b.state = 'active'
          and not exists (
            select 1 from app.host_settings s where s.host_account_id = b.host_account_id
              and s.tutorial_offered and s.tutorial_binding_id = b.id
          )
          and not exists (
            select 1 from app.requests r where r.host_account_id = b.host_account_id and r.is_sample
              and r.closed_at is null and r.expires_at > now()
              and (r.id = b.selected_request_id or exists (
                select 1 from app.host_settings s where s.host_account_id = r.host_account_id and s.tutorial_binding_id = b.id
              ))
          )
      `;
    }
    return { queued: true };
  };
}
