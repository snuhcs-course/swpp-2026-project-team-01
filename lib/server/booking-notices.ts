import type { RequestLanguage } from "../contracts/request";
import { isValidTimeZone } from "../contracts/setup";
import { agentMailConfigFromEnvironment } from "./agentmail";
import { type BookingEmailParameters, calendarInvitation, type MeetingParameters, type MeetingTerms } from "./booking-emails";
import { bookingUrl } from "./booking-links";
import { eventTitle } from "./calendar-events";
import type { Transaction } from "./database";
import { enqueueEmail, frozenSender } from "./email-delivery";
import { recordReply } from "./email-replies";
import { enqueueGuestNotice, type GuestNotice } from "./imessage-notices";
import { openRequestBookingId } from "./request-start";
import { appOriginsFromEnvironment } from "./same-origin";
import { type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// Records the booking confirmation and the requester status notifications
// (host-review-and-booking design 9, D10, D11) in the transaction of the domain
// change that needs them. Every email is frozen from domain records: the meeting
// from the proposal or the confirmed event, English copy and the recipient's
// timezone, the From header with the host's display name for a confirmation, and
// Reply-To the other party; the requester's confirmation instead replies to the
// product inbox when there is one, so the guest's answer reaches Thyme's
// conversation for the request (guest-email-and-agree-notices design 2). The requester's booking link is opened from its
// sealed copy and sealed again as the delivery's secret parameter; the host's
// copy links to the request in /app and carries no booking link. A requester
// status notice goes from the product inbox with no booking link, in the
// request's email thread or as the first message of a new one
// (guest-flow-completion U15; the no-reply email with the link without an
// inbox), and one with an active guest iMessage binding gets it in that
// conversation (guest-flow-completion design 4).

export type NoticeDependencies = {
  readonly origin: string;
  readonly tokenKey: TokenKey;
  readonly tokenKeys: readonly TokenKey[];
  // The product inbox requester status notices go from (U15); without one they
  // are no-reply emails with the booking link.
  readonly inboxId?: string | null;
};

export function noticeDependenciesFromEnvironment(): NoticeDependencies {
  const tokenKey = tokenKeyFromEnvironment();
  const inboxId = agentMailConfigFromEnvironment().inboxId;
  return { inboxId: inboxId || null, origin: appOriginsFromEnvironment().appOrigin, tokenKey, tokenKeys: [tokenKey] };
}

export function hostRequestUrl(origin: string, requestId: string) {
  return `${origin.replace(/\/+$/, "")}/app?request=${requestId}`;
}

type Parties = {
  readonly hostName: string;
  readonly hostEmail: string | null;
  readonly hostTimezone: string;
  readonly requesterName: string;
  readonly requesterEmail: string;
  readonly requesterTimezone: string;
  readonly language: RequestLanguage;
  readonly purpose: string | null;
};

async function partiesOf(tx: Transaction, requestId: string): Promise<Parties | null> {
  const [row] = await tx<
    {
      contact_email: string | null;
      details: { language?: string; purpose?: string | null; timezone?: string };
      host_email: string | null;
      host_name: string | null;
      host_timezone: string | null;
      requester_name: string | null;
    }[]
  >`
    select r.requester_name, r.contact_email, r.details,
           s.settings ->> 'displayName' as host_name, s.settings ->> 'timezone' as host_timezone,
           (select email from app.google_identities g where g.host_account_id = r.host_account_id) as host_email
    from app.requests r left join app.host_settings s on s.host_account_id = r.host_account_id
    where r.id = ${requestId}
  `;

  if (!row?.contact_email || !row.requester_name) return null;

  const hostTimezone = row.host_timezone && isValidTimeZone(row.host_timezone) ? row.host_timezone : "UTC";

  return {
    hostEmail: row.host_email,
    hostName: row.host_name?.trim() || "Your host",
    hostTimezone,
    language: row.details.language === "ko" ? "ko" : "en",
    purpose: row.details.purpose ?? null,
    requesterEmail: row.contact_email,
    requesterName: row.requester_name,
    requesterTimezone: row.details.timezone && isValidTimeZone(row.details.timezone) ? row.details.timezone : hostTimezone,
  };
}

type Meeting = {
  readonly start: string;
  readonly end: string;
  readonly mode: "online" | "in_person";
  readonly location: string | null;
  readonly joinUrl: string | null;
  readonly organizerName?: string | null;
  readonly organizerEmail?: string | null;
};

function meetingFor(parties: Parties, meeting: Meeting, timezone: string): MeetingParameters {
  return {
    durationMinutes: Math.round((Date.parse(meeting.end) - Date.parse(meeting.start)) / 60_000),
    end: meeting.end,
    hostEmail: parties.hostEmail,
    hostName: parties.hostName,
    joinUrl: meeting.joinUrl,
    location: meeting.location,
    mode: meeting.mode,
    organizerEmail: meeting.organizerEmail ?? null,
    organizerName: meeting.organizerName ?? null,
    requesterEmail: parties.requesterEmail,
    requesterName: parties.requesterName,
    start: meeting.start,
    timezone,
    title: eventTitle(parties.purpose, parties.requesterName),
  };
}

// The requester's booking link, opened from its sealed copy. A link sealed
// under a key the service no longer holds cannot be opened: no email is
// recorded for it, rather than failing the domain change that wanted one.
async function requesterBookingUrl(tx: Transaction, deps: NoticeDependencies, requestId: string) {
  try {
    const bookingId = await openRequestBookingId(tx, deps.tokenKeys, requestId);
    return bookingId ? bookingUrl(deps.origin, bookingId) : null;
  } catch {
    return null;
  }
}

export type ConfirmedMeeting = Meeting & {
  readonly bookingId: string;
  // A change after booking patched the existing event: the copy says the
  // meeting moved, and Google's own update carries the invitation.
  readonly changed?: boolean;
  readonly iCalUID: string | null;
  readonly confirmedAt: string;
};

// Both copies of the confirmation, one delivery per booking and recipient.
export async function enqueueConfirmations(tx: Transaction, deps: NoticeDependencies, requestId: string, meeting: ConfirmedMeeting) {
  const parties = await partiesOf(tx, requestId);
  if (!parties) return;

  await enqueueGuestNotice(tx, requestId, { bookingId: meeting.bookingId, kind: "booking_confirmation" });

  const sender = frozenSender(process.env, parties.hostName);
  const attachmentFor = (parameters: MeetingParameters) =>
    meeting.iCalUID && !meeting.changed
      ? [
          {
            content: Buffer.from(calendarInvitation({ ...parameters, stamp: meeting.confirmedAt, uid: meeting.iCalUID }), "utf8").toString("base64"),
            filename: "invite.ics",
            type: "text/calendar; method=REQUEST; charset=UTF-8",
          },
        ]
      : [];

  const requesterMeeting = meetingFor(parties, meeting, parties.requesterTimezone);
  const link = await requesterBookingUrl(tx, deps, requestId);

  if (link) {
    const inbox = deps.inboxId?.trim().toLowerCase() || null;
    const parameters: BookingEmailParameters = {
      ...requesterMeeting,
      audience: "requester",
      ...(meeting.changed ? { changed: true } : {}),
      ...(inbox ? { replyToAssistant: true } : {}),
    };
    await enqueueEmail(tx, {
      attachments: attachmentFor(requesterMeeting),
      dedupeKey: `${meeting.bookingId}:requester`,
      from: sender,
      kind: "booking_confirmation",
      language: parties.language,
      parameters,
      recipient: parties.requesterEmail,
      replyTo: inbox ?? parties.hostEmail,
      requestId,
      secrets: { bookingUrl: link },
      tokenKey: deps.tokenKey,
    });
  }

  if (parties.hostEmail) {
    const hostMeeting = meetingFor(parties, meeting, parties.hostTimezone);
    const parameters: BookingEmailParameters = {
      ...hostMeeting,
      audience: "host",
      ...(meeting.changed ? { changed: true } : {}),
      viewUrl: hostRequestUrl(deps.origin, requestId),
    };
    await enqueueEmail(tx, {
      attachments: attachmentFor(hostMeeting),
      dedupeKey: `${meeting.bookingId}:host`,
      from: sender,
      kind: "booking_confirmation",
      language: "en",
      parameters,
      recipient: parties.hostEmail,
      replyTo: parties.requesterEmail,
      requestId,
      secrets: {},
      tokenKey: deps.tokenKey,
    });
  }
}

// A proposal row's changeable terms, read as
// `start_at, end_at, details ->> 'mode' as mode, details ->> 'location' as location`.
export type ProposalTermsRow = { start_at: Date; end_at: Date; mode: string | null; location: string | null };

export function proposalTerms(row: ProposalTermsRow): MeetingTerms {
  return {
    end: row.end_at.toISOString(),
    location: row.location,
    mode: row.mode === "in_person" ? "in_person" : "online",
    start: row.start_at.toISOString(),
  };
}

export type StatusNotice =
  | { readonly kind: "status_new_version"; readonly changed?: boolean; readonly version: number; readonly meeting: Meeting; readonly previous?: MeetingTerms }
  | { readonly kind: "status_declined" }
  | { readonly kind: "status_expired" }
  | { readonly kind: "status_pending"; readonly bookingId: string; readonly meeting: Meeting }
  | { readonly kind: "status_cancelled"; readonly bookingId: string; readonly meeting: Meeting };

function dedupeKeyOf(requestId: string, notice: StatusNotice) {
  switch (notice.kind) {
    case "status_new_version":
      return `${requestId}:v${notice.version}`;
    case "status_pending":
    case "status_cancelled":
      return `${notice.bookingId}`;
    default:
      return requestId;
  }
}

function guestNoticeOf(notice: StatusNotice): GuestNotice {
  switch (notice.kind) {
    case "status_new_version":
      return { kind: notice.kind, version: notice.version, ...(notice.changed ? { changed: true } : {}) };
    case "status_pending":
    case "status_cancelled":
      return { bookingId: notice.bookingId, kind: notice.kind };
    default:
      return { kind: notice.kind };
  }
}

// One status notice to the requester's contact address, confirmed or not (D11).
export async function enqueueStatusNotice(tx: Transaction, deps: NoticeDependencies, requestId: string, notice: StatusNotice) {
  const parties = await partiesOf(tx, requestId);
  const link = parties ? await requesterBookingUrl(tx, deps, requestId) : null;
  if (!parties || !link) return;

  const meeting =
    "meeting" in notice
      ? meetingFor(parties, notice.meeting, parties.requesterTimezone)
      : meetingFor(parties, { end: new Date(0).toISOString(), joinUrl: null, location: null, mode: "online", start: new Date(0).toISOString() }, parties.requesterTimezone);
  const parameters: BookingEmailParameters = {
    ...meeting,
    audience: "requester",
    ...(notice.kind === "status_new_version" ? { version: notice.version, ...(notice.changed ? { changed: true } : {}), ...(notice.previous ? { previous: notice.previous } : {}) } : {}),
    ...(notice.kind === "status_pending" || notice.kind === "status_cancelled" ? { bookingId: notice.bookingId } : {}),
  };

  // The notice goes from the product inbox so the guest can answer it by
  // replying (guest-flow-completion U15): in the request's thread, or as the
  // first message of a new one, with no booking link. Without an inbox it is
  // the no-reply email with the link.
  const [thread] = await tx<{ id: string; inbox_id: string; last_message_id: string }[]>`
    select id, inbox_id, last_message_id from app.email_threads where request_id = ${requestId} and state = 'active'
  `;
  const inboxId = thread?.inbox_id ?? deps.inboxId ?? null;

  await enqueueGuestNotice(tx, requestId, guestNoticeOf(notice));

  if (!inboxId) {
    await enqueueEmail(tx, {
      dedupeKey: dedupeKeyOf(requestId, notice),
      kind: notice.kind,
      language: parties.language,
      parameters,
      recipient: parties.requesterEmail,
      requestId,
      secrets: { bookingUrl: link },
      tokenKey: deps.tokenKey,
    });
    return;
  }

  await recordReply(tx, {
    bindingId: thread?.id ?? null,
    dedupeKey: `${notice.kind}:${dedupeKeyOf(requestId, notice)}:${thread?.id ?? "new"}`,
    inboxId,
    kind: "notice",
    language: parties.language,
    parameters,
    replyToMessageId: thread?.last_message_id ?? null,
    requestId,
    secrets: {},
    template: notice.kind,
    tokenKey: deps.tokenKey,
  });
}

// The host's email when the requester cancels a booked meeting
// (post-booking-changes design 4), in the host's timezone, with the request's
// /app link. One per booking.
export async function enqueueHostCancellation(
  tx: Transaction,
  deps: NoticeDependencies,
  requestId: string,
  meeting: Meeting & { readonly bookingId: string },
) {
  const parties = await partiesOf(tx, requestId);
  if (!parties?.hostEmail) return;

  const parameters: BookingEmailParameters = {
    ...meetingFor(parties, meeting, parties.hostTimezone),
    audience: "host",
    bookingId: meeting.bookingId,
    viewUrl: hostRequestUrl(deps.origin, requestId),
  };
  await enqueueEmail(tx, {
    dedupeKey: `${meeting.bookingId}:host`,
    kind: "booking_cancelled",
    language: "en",
    parameters,
    recipient: parties.hostEmail,
    replyTo: parties.requesterEmail,
    requestId,
    secrets: {},
    tokenKey: deps.tokenKey,
  });
}

// A change after booking that was declined or ran out of time: the booked
// meeting stands as it was (post-booking-changes design 5). The guest is told
// by email and in their linked chat, with the meeting that stands.
export async function enqueueChangeDropped(tx: Transaction, deps: NoticeDependencies, requestId: string, reason: "declined" | "expired") {
  const [booking] = await tx<{ id: string; start_at: Date; end_at: Date; details: { mode: "online" | "in_person"; location: string | null } }[]>`
    select b.id, b.start_at, b.end_at, p.details
    from app.bookings b join app.proposals p on p.id = b.proposal_id
    where b.request_id = ${requestId} and b.state = 'confirmed'
  `;
  const parties = await partiesOf(tx, requestId);
  const link = parties ? await requesterBookingUrl(tx, deps, requestId) : null;
  if (!booking || !parties || !link) return;

  const [version] = await tx<{ version: number }[]>`select max(version)::int as version from app.proposals where request_id = ${requestId}`;
  const parameters: BookingEmailParameters = {
    ...meetingFor(
      parties,
      {
        end: booking.end_at.toISOString(),
        joinUrl: null,
        location: booking.details.mode === "in_person" ? booking.details.location : null,
        mode: booking.details.mode,
        start: booking.start_at.toISOString(),
      },
      parties.requesterTimezone,
    ),
    audience: "requester",
    bookingId: booking.id,
    reason,
    version: version?.version ?? 0,
  };
  const dedupeKey = `${requestId}:v${version?.version ?? 0}:${reason}`;
  await enqueueGuestNotice(tx, requestId, { bookingId: booking.id, kind: "status_change_dropped", reason, version: version?.version ?? 0 });

  const [thread] = await tx<{ id: string; inbox_id: string; last_message_id: string }[]>`
    select id, inbox_id, last_message_id from app.email_threads where request_id = ${requestId} and state = 'active'
  `;
  const inboxId = thread?.inbox_id ?? deps.inboxId ?? null;
  if (!inboxId) {
    await enqueueEmail(tx, {
      dedupeKey,
      kind: "status_change_dropped",
      language: parties.language,
      parameters,
      recipient: parties.requesterEmail,
      requestId,
      secrets: { bookingUrl: link },
      tokenKey: deps.tokenKey,
    });
    return;
  }
  await recordReply(tx, {
    bindingId: thread?.id ?? null,
    dedupeKey: `status_change_dropped:${dedupeKey}:${thread?.id ?? "new"}`,
    inboxId,
    kind: "notice",
    language: parties.language,
    parameters,
    replyToMessageId: thread?.last_message_id ?? null,
    requestId,
    secrets: {},
    template: "status_change_dropped",
    tokenKey: deps.tokenKey,
  });
}
