import { pendingHostBookingChange } from "./host-booking-change";
import { z } from "zod";
import { cancelChangesCommand } from "./request-changes";
import { readChangeBaseline } from "./request-change-baseline";
import { DEFAULT_MEETING_MINUTES, isValidTimeZone, type LocationAnswer, type MeetingMode } from "../contracts/setup";
import { revokeGrantCommand } from "./agent-grants";
import { checkBookingCommand, readBookingStatus } from "./bookings";
import { isUsableHandle, normalizeHandle } from "../contracts/handles";
import {
  isActionableRequestState,
  REQUEST_LANGUAGES,
  type RequestDetails,
  type RequestState,
  type ReviewPatch,
} from "../contracts/request";
import type { OpenRequesterView, RequesterView } from "../contracts/requester-view";
import { findRequestByBookingId } from "./booking-links";
import { ndjsonResponse } from "./chat-routes";
import { type Actor, type CommandDefinition, runCommand } from "./commands";
import { COMMAND_STATUS, REQUESTER_HEADERS, requesterJson, requestUnavailable } from "./confirmation-routes";
import {
  type ConfirmationLimits,
  readConfirmationStatus,
  resendConfirmationCommand,
  changeEmailCommand,
} from "./contact-confirmation";
import { ADMISSION_LIMITED_MESSAGE, AdmissionLimitError } from "./conversation-admission";
import {
  agentUrlFromEnvironment,
  ConversationClosedError,
  type ConversationDependencies,
  ConversationInputError,
  eveRuntime,
} from "./conversations";
import { database, type Database, type Queryable } from "./database";
import {
  acceptGuestMessage,
  DraftMessageLimitError,
  type GuestConversationDependencies,
  type GuestPrincipal,
  guestConversationStatus,
  guestDiscussionEvents,
  recoverGuestDiscussion,
} from "./guest-conversations";
import { readGuestThread } from "./guest-thread";
import { findGroupByToken, startGroupParticipantCommand } from "./group-meetings";
import { readRoomAnswerView, roomAnswerCommand, roomTitlesAllowed } from "./group-room-answers";
import {
  confirmGroupReviewCommand,
  groupReviewDependenciesFromEnvironment,
  readGroupReview,
  readParticipantView,
  recordGroupAnswersCommand,
} from "./group-participants";
import { agentMailConfigFromEnvironment } from "./agentmail";
import { createEmailLinkCommand, readEmailLinkStatus, unlinkEmailCommand } from "./email-links";
import { internalSigningKey } from "./internal-bearer";
import { findReadyHostByHandle } from "./readiness";
import { withdrawRequestCommand } from "./request-lifecycle";
import { CHANGE_BOOKING_OPERATION, cancelBookingCommand, changeBookingCommand } from "./booking-cancellation";
import {
  agreeCommand,
  allowTripCommand,
  changeAgreementCommand,
  chooseCandidateCommand,
  evaluateCommand,
  readCurrentEvaluation,
  readCurrentProposal,
} from "./request-proposals";
import {
  applyReviewCommand,
  dismissReviewCommand,
  requestLanguage,
  storedReview,
  updateDetailsCommand,
} from "./request-reviews";
import {
  type CreationLimits,
  identifyRequestCommand,
  isStarterNonce,
  markIdentityRequested,
  openRequestBookingId,
  startRequestCommand,
  starterId,
} from "./request-start";
import {
  disconnectCalendarCommand,
  listRequesterCalendars,
  readRequesterConnection,
  selectCalendarsCommand,
  setManualAvailabilityCommand,
  useGoogleEmailCommand,
} from "./requester-grants";
import { IDENTIFY_ACCOUNT_OPERATION, identifyAccountCommand } from "./guest-account";
import { decideHostProfileCommand, readHostProfileView, recordHostSessionMatch } from "./requester-host-profiles";
import { supabaseAuthConfigFromEnvironment, type SupabaseAuthConfig, verifiedUserId } from "./supabase-auth";
import {
  createRequesterImessageLinkCommand,
  emailOnlyRequesterCommand,
  readRequesterImessageStatus,
  shareRequesterContactCardCommand,
  unlinkRequesterImessageCommand,
} from "./requester-imessage-links";
import { offeredWhatsappNumber, photonConfig } from "./photon";
import { type AppOrigins, appOriginsFromEnvironment, crossSiteRefusal } from "./same-origin";
import { sourceHash } from "./signup-limits";
import { busyRange, MAX_BUSY_DAYS, readRequesterBusy, RequesterBusyUnavailableError } from "./requester-busy";
import { requesterCalendarConfigFromEnvironment } from "./requester-calendar";
import { googleCalendarConfigFromEnvironment } from "./google-calendar";
import { type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";
import { smsLinkNumber } from "./sms";
import { kakaotalkAccountIdIfConfigured } from "./kakaotalk";

// The guest's application routes (design decision 2). POST /api/requests/start
// takes the first message on a ready host's public page and starts the draft
// request; everything after goes to /api/requests/{bookingId}/, on the public
// page while the request is a draft (the tab keeps the identifier in
// sessionStorage) and on the booking page after. The booking identifier in the
// path is the only credential: it is looked up by hash, and a malformed,
// unknown or expired one, or a closed request where the route needs an open
// one, gets the same generic answer. The guest's browser never calls /eve/v1:
// history and the live stream are read here with an internal bearer, the
// requester principal (`request:{id}`, audience requester) and its own
// discussion only. Every response sends Referrer-Policy: no-referrer,
// X-Robots-Tag: noindex and Cache-Control: no-store, and nothing here logs the
// path.

export type RequesterRouteDependencies = ConversationDependencies &
  GuestConversationDependencies &
  AppOrigins & {
    readonly tokenKey: () => TokenKey;
    readonly hostAuth?: SupabaseAuthConfig;
    readonly confirmationLimits?: Partial<ConfirmationLimits>;
    readonly creationLimits?: Partial<CreationLimits>;
    readonly followIdleMs?: number;
    // The product inbox Continue by email names (AGENTMAIL_INBOX_ID); empty when
    // the email channel is off.
    readonly emailInbox?: string;
    // The iMessage line Get updates in iMessage names (PHOTON_LINE_NUMBER);
    // empty when the line is off.
    readonly lineNumber?: string;
    // The WhatsApp number Get updates in WhatsApp names (PHOTON_WHATSAPP_NUMBER,
    // as digits); empty when WhatsApp is off (guest-whatsapp-link design 2).
    readonly whatsappNumber?: string;
    // The gateway number Get updates by text names (sms-channel); empty when SMS is off.
    readonly smsNumber?: string;
    // Thyme's KakaoTalk ID the host page's KakaoTalk start names (guest-kakaotalk-start); empty when KakaoTalk is off.
    readonly kakaotalkAccountId?: string;
  };

export function requesterRouteDependenciesFromEnvironment(): RequesterRouteDependencies {
  return {
    ...appOriginsFromEnvironment(),
    db: database(),
    runtime: eveRuntime(agentUrlFromEnvironment()),
    emailInbox: agentMailConfigFromEnvironment().inboxId,
    lineNumber: photonConfig().lineNumber,
    whatsappNumber: offeredWhatsappNumber(),
    smsNumber: smsLinkNumber(),
    kakaotalkAccountId: kakaotalkAccountIdIfConfigured(),
    signingKey: internalSigningKey(),
    tokenKey: tokenKeyFromEnvironment,
    hostAuth: supabaseAuthConfigFromEnvironment(),
  };
}

type Context = { readonly params: Promise<{ readonly bookingId: string }> };

// The open request the identifier names, a draft included, or null (unknown,
// malformed, expired link, or a closed or expired request).
export async function openRequester(db: Database, bookingId: string): Promise<GuestPrincipal | null> {
  const link = await findRequestByBookingId(db, bookingId);

  if (!link || link.expired) return null;

  const [request] = await db<{ open: boolean }[]>`
    select closed_at is null and expires_at > now() as open from app.requests where id = ${link.requestId}
  `;
  return request?.open ? { id: link.requestId, type: "requester_request" } : null;
}

// The request whose conversation the identifier opens: an open request, or a
// booked one, which stays open to its guest's words while its link lasts so a
// guest who linked no messenger can ask about, cancel or change the meeting on
// the web (post-booking-changes; guest-flow-completion U18). The conversation
// layer and the agent admit the same requests (withPrincipalAuthority,
// eve-auth guestMayUse); the request's own commands still answer
// request_closed for a booked request except its booking commands.
export async function conversingRequester(db: Database, bookingId: string): Promise<GuestPrincipal | null> {
  const link = await findRequestByBookingId(db, bookingId);

  if (!link || link.expired) return null;

  const [request] = await db<{ open: boolean }[]>`
    select (closed_at is null and expires_at > now()) or state = 'booked' as open from app.requests where id = ${link.requestId}
  `;
  return request?.open ? { id: link.requestId, type: "requester_request" } : null;
}

// ---------------------------------------------------------------------------
// The requester view

// Who reopened an agreed request that is back to choosing a time (#321). A
// host's shared change moves the request to negotiating when it is shared
// (shared-changes.ts), so a share still checking, or shared or rejected after
// the latest agreement, means the host reopened it. A booked meeting is
// reopened by booking.change from either side, which records no row of its
// own, so its saved command outcome names the side: the first one after the
// latest agreement is the one that moved it (a later one while already open
// is a no-op). Outcomes are kept 30 days and a change lasts at most 7
// (booking-cancellation.ts). Otherwise the requester's Change did
// (guest-flow-completion D10). Null before any agreement.
async function readReopenedBy(db: Queryable, requestId: string): Promise<"host" | "requester" | null> {
  const [row] = await db<{ agreed_at: Date | null; changed_by: string | null; shared: boolean }[]>`
    with agreed as (
      select max(a.agreed_at) as agreed_at
      from app.agreements a join app.proposals p on p.id = a.proposal_id
      where p.request_id = ${requestId}
    )
    select agreed.agreed_at,
           exists (
             select 1 from app.shared_change_drafts d
             where d.request_id = ${requestId}
               and d.state in ('checking', 'shared', 'rejected')
               and coalesce(d.resolved_at, 'infinity'::timestamptz) > agreed.agreed_at
           ) as shared,
           (
             select split_part(c.actor, ':', 1) from app.command_outcomes c
             where c.operation = ${CHANGE_BOOKING_OPERATION} and c.resource_id = ${requestId}
               and c.created_at > agreed.agreed_at
             order by c.created_at
             limit 1
           ) as changed_by
    from agreed
  `;
  if (!row?.agreed_at) return null;
  return row.shared || row.changed_by === "host_account" ? "host" : "requester";
}

export async function readRequesterView(
  db: Queryable,
  requestId: string,
  options: { readonly confirmationLimits?: Partial<ConfirmationLimits> } = {},
): Promise<RequesterView | null> {
  const [row] = await db<
    {
      closed: boolean;
      confirmed: boolean;
      contact_email: string | null;
      details: Partial<RequestDetails>;
      display_name: string | null;
      expires_at: Date;
      hostless: boolean;
      handed_over: boolean;
      handle: string | null;
      has_intake: boolean;
      meeting: { durationMinutes?: number; meetingMode?: MeetingMode; location?: LocationAnswer | null } | null;
      requester_name: string | null;
      revision: number;
      state: RequestState;
    }[]
  >`
    select r.state, r.revision, r.details, r.requester_name, r.contact_email, r.expires_at,
           (r.closed_at is not null or r.expires_at <= now()) as closed,
           coalesce(lower(r.contact_confirmed_email) = lower(r.contact_email), false) as confirmed,
           s.settings ->> 'displayName' as display_name, h.handle,
           jsonb_build_object('durationMinutes', s.settings -> 'durationMinutes', 'meetingMode', s.settings -> 'meetingMode',
                              'location', s.settings -> 'location') as meeting,
           exists (select 1 from app.intakes i where i.request_id = r.id) as has_intake,
           r.host_account_id is null as hostless,
           (r.calendar_settled_at is not null or (r.group_meeting_id is null and r.details ->> 'purpose' is not null)
            or exists (select 1 from app.discussions d join app.conversation_inputs ci on ci.discussion_id = d.id
                       where d.principal_type = 'requester_request' and d.principal_id = r.id and d.audience = 'requester')) as handed_over
    from app.requests r
    left join app.host_settings s on s.host_account_id = r.host_account_id
    left join app.host_handles h on h.host_account_id = r.host_account_id and h.released_at is null
    where r.id = ${requestId}
  `;

  if (!row) return null;

  // A participation in a meeting with no host has no host to name
  // (group-chat-scheduling design 12): its pages speak of the group.
  const host = { displayName: row.hostless ? "your KakaoTalk group" : (row.display_name ?? "Your host"), handle: row.handle };

  // An actionable request past its expiry reads as expired even before the
  // sweep closes it, as every command treats it.
  const booking = await readBookingStatus(db, requestId, "requester");

  if (row.closed) {
    return {
      booking,
      host,
      open: false,
      request: { ...(row.state === "booked" ? { revision: row.revision } : {}), state: isActionableRequestState(row.state) ? "expired" : row.state },
      // A booked meeting keeps its conversation (conversingRequester).
      ...(row.state === "booked" ? { conversation: await guestConversationStatus(db, { id: requestId, type: "requester_request" }) } : {}),
      ...((await readParticipantView(db, requestId))?.full ? { groupFull: true } : {}),
      timezone: row.details.timezone && isValidTimeZone(row.details.timezone) ? row.details.timezone : "UTC",
    };
  }

  const [review] = await db<
    { base_revision: number; clarifications: string[]; id: string; intent: string; patch: ReviewPatch | null }[]
  >`
    select id, base_revision, intent, patch, clarifications from app.request_reviews
    where request_id = ${requestId} and state = 'pending'
  `;
  const proposal = await readCurrentProposal(db, requestId);
  const [agreementDelivery] = proposal?.agreement ? await db<{ recipient: string }[]>`
    select recipients[1] as recipient from app.email_deliveries
    where request_id = ${requestId} and kind = 'agreement_receipt'
      and dedupe_key = ${`${requestId}:v${proposal.agreement.proposalVersion}`}
      and state = 'accepted'
    limit 1
  ` : [];
  const evaluation = await readCurrentEvaluation(db, requestId);
  const view: OpenRequesterView = {
    waitingForGuestChange: (await pendingHostBookingChange(db, requestId))?.phase === "awaiting_guest",
    agreementEmailSentTo: agreementDelivery?.recipient ?? null,
    canCancelChanges: Boolean(await readChangeBaseline(db, requestId)),
    reopenedBy: row.state === "gathering" || row.state === "negotiating" ? await readReopenedBy(db, requestId) : null,
    agreement: proposal?.agreement ?? null,
    booking,
    confirmation: await readConfirmationStatus(db, requestId, options.confirmationLimits),
    connection: await readRequesterConnection(db, requestId),
    hostProfile: await readHostProfileView(db, requestId),
    contact:
      row.contact_email && row.requester_name
        ? { confirmed: row.confirmed, email: row.contact_email, name: row.requester_name }
        : null,
    conversation: await guestConversationStatus(db, { id: requestId, type: "requester_request" }),
    evaluation,
    handedOver: row.state !== "draft" && row.handed_over,
    hasIntakeTranscript: row.has_intake,
    host,
    meeting: {
      durationMinutes: row.meeting?.durationMinutes ?? DEFAULT_MEETING_MINUTES,
      meetingMode: row.meeting?.meetingMode ?? "online",
      venue: row.meeting?.location?.kind === "places" ? row.meeting.location.venue : null,
    },
    open: true,
    pendingReview: review ? storedReview(review, requestLanguage(row.details)) : null,
    proposal: proposal?.proposal ?? null,
    request: { details: row.details, expiresAt: row.expires_at.toISOString(), revision: row.revision, state: row.state },
    group: await readParticipantView(db, requestId),
    thread: await readGuestThread(db, requestId, {
      agreedVersion: proposal?.agreement?.proposalVersion ?? null,
      evaluationId: evaluation?.id ?? null,
      proposalVersion: proposal?.proposal.version ?? null,
      pendingReviewId: review?.id ?? null,
    }),
  };

  return view;
}

// GET /api/requests/{bookingId}/state: the open view, the closed status only, or
// the generic unavailable answer.
export function createRequesterStateHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (_request: Request, context: Context) => {
    const deps = load();
    const link = await findRequestByBookingId(deps.db, (await context.params).bookingId);

    if (!link || link.expired) return requestUnavailable();

    const view = await readRequesterView(deps.db, link.requestId, { confirmationLimits: deps.confirmationLimits });
    return view ? requesterJson(view) : requestUnavailable();
  };
}

// ---------------------------------------------------------------------------
// Conversation

export function guestError(error: unknown) {
  if (error instanceof AdmissionLimitError) {
    return Response.json(
      { code: "rate_limited", error: ADMISSION_LIMITED_MESSAGE, retryAfterSeconds: error.retryAfterSeconds },
      { headers: { ...REQUESTER_HEADERS, "retry-after": String(error.retryAfterSeconds) }, status: 429 },
    );
  }

  if (error instanceof DraftMessageLimitError) {
    return requesterJson(
      {
        code: "draft_limit",
        error: "This conversation has reached its message limit. Give your name and email on the card in the conversation, with or without Google, to keep going.",
      },
      429,
    );
  }

  if (error instanceof ConversationClosedError) {
    return requesterJson({ code: "closed", error: "This conversation is closed." }, 409);
  }

  if (error instanceof ConversationInputError) {
    const status = { invalid_message: 400, retry_conflict: 409, runtime_unavailable: 503 }[error.code];
    return requesterJson({ code: error.code, error: error.message }, status);
  }

  throw error;
}

const messageBody = z.object({ clientInputId: z.uuid(), message: z.string() });

// POST /api/requests/{bookingId}/messages
export function createRequesterMessageHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: true });

    if (refused) return refused;

    const principal = await conversingRequester(deps.db, (await context.params).bookingId);

    if (!principal) return requestUnavailable();

    const body = messageBody.safeParse(await request.json().catch(() => null));

    if (!body.success) return requesterJson({ code: "invalid_message", error: "Send a message with its client input ID." }, 400);

    try {
      const outcome = await acceptGuestMessage(deps, principal, body.data);
      return requesterJson(outcome, outcome.status === "recovery_required" ? 409 : 202);
    } catch (error) {
      return guestError(error);
    }
  };
}

const startBody = z.object({
  handle: z.string().min(1).max(64),
  nonce: z.string().min(1).max(64),
  timezone: z.string().max(64),
  language: z.enum(REQUEST_LANGUAGES),
});

const groupStartBody = startBody.omit({ handle: true }).extend({ group: z.string().min(1).max(64) });

function hostUnavailable() {
  return requesterJson({ code: "unavailable", error: "This page is not taking requests." }, 404);
}

// POST /api/requests/start: **Continue with Google** or **Continue without
// Google** on the web start of a ready host's public page (guest-flow-completion
// U7, U8). No message is sent and no model runs: it runs request.start as the
// anonymous starter (the hash of the tab's nonce, with the nonce as the retry
// key), which writes the hidden draft the identity step then identifies, and
// answers its booking identifier. An exact retry with the same nonce answers the
// same draft, so trying Google again after a cancelled consent creates nothing.
export function createRequestStartHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (request: Request) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: true });

    if (refused) return refused;

    const body = startBody.safeParse(await request.json().catch(() => null));

    if (!body.success || !isStarterNonce(body.data.nonce)) {
      return requesterJson({ code: "invalid_request", error: "Send the tab's nonce, time zone and language." }, 400);
    }

    const handle = normalizeHandle(body.data.handle);
    const host = isUsableHandle(handle) ? await findReadyHostByHandle(deps.db, handle) : null;

    if (!host) return hostUnavailable();

    const tokenKey = deps.tokenKey();
    const outcome = await runCommand(
      { authenticate: async () => ({ id: starterId(body.data.nonce), kind: "guest_starter" }), db: deps.db },
      startRequestCommand({ limits: deps.creationLimits, sourceHash: sourceHash(tokenKey, request), tokenKey }),
      {
        input: { language: body.data.language, timezone: body.data.timezone },
        resourceId: host.hostAccountId,
        retryKey: body.data.nonce,
      },
    );

    if (!outcome.ok) {
      if (outcome.error.category === "rate_limited") {
        return requesterJson({ code: "rate_limited", error: "Too many new requests from your network right now. Try again later." }, 429);
      }
      if (outcome.error.category === "invalid_input") {
        return requesterJson({ code: "invalid_request", error: "Send a valid time zone." }, 400);
      }
      return outcome.error.category === "retry_conflict" ? requesterJson(outcome, 409) : hostUnavailable();
    }

    const [draft] = await deps.db<{ state: string }[]>`
      select state from app.requests where id = ${outcome.result.requestId}
    `;
    if (draft && draft.state !== "draft") {
      return requesterJson({ code: "draft_identified", error: "Start a new request." }, 409);
    }

    const bookingId = await openRequestBookingId(deps.db, [tokenKey], outcome.result.requestId);

    return bookingId ? requesterJson({ bookingId }, 201) : hostUnavailable();
  };
}

// POST /api/requests/start-group: **Continue with Google** on a group
// meeting's shared link (group-scheduling design 2). It runs request.start in
// the group, as the anonymous starter under the tab's nonce, and answers the
// draft's booking identifier; the Google consent that follows identifies it.
// A full or closed group, or a host no longer taking requests, starts nothing.
export function createGroupStartHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (request: Request) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: true });

    if (refused) return refused;

    const body = groupStartBody.safeParse(await request.json().catch(() => null));

    if (!body.success || !isStarterNonce(body.data.nonce)) {
      return requesterJson({ code: "invalid_request", error: "Send the tab's nonce, time zone and language." }, 400);
    }

    const group = await findGroupByToken(deps.db, body.data.group);
    if (!group) return groupClosed();

    const tokenKey = deps.tokenKey();
    const outcome = await runCommand(
      { authenticate: async () => ({ id: starterId(body.data.nonce), kind: "guest_starter" }), db: deps.db },
      startGroupParticipantCommand({ sourceHash: sourceHash(tokenKey, request), tokenKey }),
      { input: { language: body.data.language, timezone: body.data.timezone }, resourceId: group.id, retryKey: body.data.nonce },
    );

    if (!outcome.ok) {
      if (outcome.error.category === "rate_limited") {
        return requesterJson({ code: "rate_limited", error: "Too many new requests from your network right now. Try again later." }, 429);
      }
      if (outcome.error.category === "invalid_input") return requesterJson({ code: "invalid_request", error: "Send a valid time zone." }, 400);
      return outcome.error.category === "retry_conflict" ? requesterJson(outcome, 409) : groupClosed();
    }

    const bookingId = await openRequestBookingId(deps.db, [tokenKey], outcome.result.requestId);
    return bookingId ? requesterJson({ bookingId }, 201) : groupClosed();
  };
}

function groupClosed() {
  return requesterJson({ code: "group_closed", error: "This group meeting is no longer taking answers." }, 404);
}

// GET /api/requests/{bookingId}/group-review: the unavailable times a group
// participant is asked to confirm (group-scheduling design 4), read live with
// this request's own calendars, with the fingerprint confirming names.
export function createGroupReviewHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (_request: Request, context: Context) => {
    const deps = load();
    const principal = await openRequester(deps.db, (await context.params).bookingId);

    if (!principal) return requestUnavailable();

    try {
      const review = await readGroupReview(deps.db, groupReviewDependenciesFromEnvironment([deps.tokenKey()]), principal.id);
      return review ? requesterJson(review) : requesterJson({ code: "not_reviewing", error: "There is nothing to confirm now." }, 409);
    } catch {
      return requesterJson({ code: "calendar_unavailable", error: "Your calendar could not be read right now." }, 503);
    }
  };
}

// GET /api/requests/{bookingId}/room-answer: a room meeting's Google member's
// grid (group-chat-scheduling design 4): their calendar's busy times read live
// before they send, what they sent after, and the done count. Event titles
// come only while the browser holds the titles cookie its Google return set
// for this very booking (roomTitlesAllowed). Any other request gets the
// generic answer.
export function createRoomAnswerHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const { bookingId } = await context.params;
    const principal = await openRequester(deps.db, bookingId);
    const keys = [deps.tokenKey()];
    const titles = roomTitlesAllowed(keys, bookingId, request.headers.get("cookie"));
    // The page's own request: a page that left stops the calendar reads.
    const view = principal ? await readRoomAnswerView(deps.db, groupReviewDependenciesFromEnvironment(keys), principal.id, { signal: request.signal, titles }) : null;
    return view ? requesterJson(view) : requestUnavailable();
  };
}

const STREAM_HEADERS = { "referrer-policy": "no-referrer", "x-robots-tag": "noindex" } as const;

// Streams a guest discussion's events as NDJSON from a cursor.
export async function guestEventsResponse(
  deps: Pick<RequesterRouteDependencies, "db" | "runtime" | "signingKey" | "followIdleMs">,
  principal: GuestPrincipal,
  request: Request,
) {
  const url = new URL(request.url);
  const cursor = Number(url.searchParams.get("cursor") ?? "0");

  if (!Number.isInteger(cursor) || cursor < 0) {
    return requesterJson({ code: "invalid_cursor", error: "The cursor is not valid." }, 400);
  }

  const events = guestDiscussionEvents(deps, principal, cursor, {
    follow: url.searchParams.get("follow") === "1",
    idleMs: deps.followIdleMs,
    signal: request.signal,
  });
  let first: IteratorResult<unknown>;

  try {
    first = await events.next();
  } catch {
    return requesterJson({ code: "unavailable", error: "History is unavailable right now." }, 503);
  }

  return ndjsonResponse(first, events, STREAM_HEADERS);
}

// GET /api/requests/{bookingId}/events?cursor=N[&follow=1]
export function createRequesterEventsHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const principal = await conversingRequester(deps.db, (await context.params).bookingId);

    if (!principal) return requestUnavailable();
    return guestEventsResponse(deps, principal, request);
  };
}

// GET /api/requests/{bookingId}/intake: the read-only transcript of the public
// intake the request came from, served from that intake discussion's record.
export function createIntakeTranscriptHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const principal = await conversingRequester(deps.db, (await context.params).bookingId);

    if (!principal) return requestUnavailable();

    const [intake] = await deps.db<{ id: string }[]>`select id from app.intakes where request_id = ${principal.id}`;

    if (!intake) return ndjsonResponse({ done: true, value: undefined }, (async function* () {})(), STREAM_HEADERS);

    const url = new URL(request.url);
    url.searchParams.delete("follow");
    return guestEventsResponse(deps, { id: intake.id, type: "public_intake" }, new Request(url, { signal: request.signal }));
  };
}

const recoverBody = z.object({ observedGeneration: z.number().int().positive() });

// POST /api/requests/{bookingId}/recover: **Recover conversation**, explicit
// terminal recovery of the observed generation, as the host workspace has.
export function createRequesterRecoverHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: true });

    if (refused) return refused;

    const principal = await conversingRequester(deps.db, (await context.params).bookingId);

    if (!principal) return requestUnavailable();

    const body = recoverBody.safeParse(await request.json().catch(() => null));

    if (!body.success) return requesterJson({ code: "invalid_request", error: "Name the generation to recover." }, 400);

    try {
      const outcome = await recoverGuestDiscussion(deps, principal, body.data.observedGeneration);
      return requesterJson(outcome, { not_failed: 409, recovered: 200, stale: 409, unavailable: 503 }[outcome.status]);
    } catch (error) {
      return guestError(error);
    }
  };
}

// ---------------------------------------------------------------------------
// Commands

// A requester command of any input and result, as the registry holds it.
export type RequesterCommand = CommandDefinition<unknown, unknown>;

function registered<Input, Result>(command: CommandDefinition<Input, Result>): [string, RequesterCommand] {
  return [command.operation, command as unknown as RequesterCommand];
}

// The requester commands by operation.
export function requesterCommands(
  deps: Pick<RequesterRouteDependencies, "appOrigin" | "confirmationLimits" | "kakaotalkAccountId" | "lineNumber" | "smsNumber" | "tokenKey" | "whatsappNumber">,
): Readonly<Record<string, RequesterCommand>> {
  const contact = { limits: deps.confirmationLimits, origin: deps.appOrigin, tokenKey: deps.tokenKey() };
  const imessage = {
    kakaotalkAccountId: deps.kakaotalkAccountId ?? "",
    lineNumber: deps.lineNumber ?? "",
    smsNumber: deps.smsNumber ?? "",
    tokenKey: contact.tokenKey,
    tokenKeys: [contact.tokenKey],
    whatsappNumber: deps.whatsappNumber ?? "",
  };

  return Object.fromEntries([
    registered(identifyRequestCommand({ origin: contact.origin, tokenKey: contact.tokenKey })),
    registered(applyReviewCommand(contact)),
    registered(dismissReviewCommand),
    registered(updateDetailsCommand(contact)),
    registered(evaluateCommand),
    registered(allowTripCommand),
    registered(chooseCandidateCommand),
    registered(agreeCommand(undefined, () => ({ origin: contact.origin, tokenKey: contact.tokenKey }))),
    registered(changeAgreementCommand),
    registered(cancelChangesCommand),
    registered(withdrawRequestCommand),
    registered(useGoogleEmailCommand),
    registered(disconnectCalendarCommand),
    registered(setManualAvailabilityCommand),
    registered(decideHostProfileCommand({ tokenKey: imessage.tokenKey, tokenKeys: imessage.tokenKeys })),
    registered(selectCalendarsCommand({ tokenKey: contact.tokenKey })),
    registered(resendConfirmationCommand(contact)),
    registered(changeEmailCommand(contact)),
    registered(checkBookingCommand),
    registered(cancelBookingCommand()),
    registered(changeBookingCommand),
    registered(createEmailLinkCommand({ tokenKey: contact.tokenKey })),
    registered(unlinkEmailCommand()),
    registered(createRequesterImessageLinkCommand(imessage)),
    registered(unlinkRequesterImessageCommand),
    registered(emailOnlyRequesterCommand),
    registered(shareRequesterContactCardCommand(imessage)),
    registered(revokeGrantCommand),
    registered(recordGroupAnswersCommand),
    registered(confirmGroupReviewCommand(groupReviewDependenciesFromEnvironment([contact.tokenKey]))),
    registered(roomAnswerCommand(groupReviewDependenciesFromEnvironment([contact.tokenKey]))),
  ]);
}

const commandBody = z.object({
  operation: z.string().min(1).max(100),
  input: z.unknown().optional(),
  expectedRevision: z.number().int().positive().nullable().optional(),
  retryKey: z.string().min(1).max(200),
});

// POST /api/requests/{bookingId}/commands: { operation, input, expectedRevision, retryKey }.
// A closed request answers request_closed with its current status.
export function createRequesterCommandHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: true });

    if (refused) return refused;

    const link = await findRequestByBookingId(deps.db, (await context.params).bookingId);

    if (!link || link.expired) return requestUnavailable();

    const body = commandBody.safeParse(await request.json().catch(() => null));

    if (!body.success) return requesterJson({ code: "invalid_request", error: "Send an operation and a retry key." }, 400);

    let command = requesterCommands(deps)[body.data.operation];

    // **Continue as {name}** (host-as-guest-session): built only for a verified
    // account session, which grants nothing on the request beyond it.
    if (body.data.operation === IDENTIFY_ACCOUNT_OPERATION) {
      const userId = deps.hostAuth ? await verifiedUserId(request, deps.hostAuth) : null;
      if (!userId) return requesterJson({ code: "authentication_required", error: "Sign in to continue as your account." }, 401);
      command = registered(identifyAccountCommand({ authUserId: userId, origin: deps.appOrigin, tokenKey: deps.tokenKey() }))[1];
    }

    if (!command) return requesterJson({ code: "invalid_request", error: "This action is not available." }, 400);

    const actor: Actor = { id: link.requestId, kind: "requester_request" };
    const outcome = await runCommand({ authenticate: async () => actor, db: deps.db }, command, {
      expectedRevision: body.data.expectedRevision ?? null,
      input: body.data.input ?? {},
      resourceId: link.requestId,
      retryKey: body.data.retryKey,
    });

    if (!outcome.ok) {
      if (outcome.error.category === "forbidden" || outcome.error.category === "unauthenticated") return requestUnavailable();
      // The identity card is now called for in the thread.
      if (outcome.error.category === "identity_required") await markIdentityRequested(deps.db, link.requestId);

      const view = outcome.error.category === "request_closed" ? await readRequesterView(deps.db, link.requestId) : null;
      return requesterJson(
        view ? { ...outcome, status: view.request.state } : outcome,
        COMMAND_STATUS[outcome.error.category],
      );
    }

    if (body.data.operation === "request.identify" && deps.hostAuth) {
      const userId = await verifiedUserId(request, deps.hostAuth);
      if (userId) await deps.db.begin((tx) => recordHostSessionMatch(tx, link.requestId, userId));
    }

    return requesterJson(outcome, 200);
  };
}

// GET /api/requests/{bookingId}/calendars: the requester's own calendar list for
// the selection card, read live with this request's grant only.
export function createRequesterCalendarsHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (_request: Request, context: Context) => {
    const deps = load();
    const principal = await openRequester(deps.db, (await context.params).bookingId);

    if (!principal) return requestUnavailable();

    const calendars = await listRequesterCalendars(deps.db, [deps.tokenKey()], principal.id);
    return calendars
      ? requesterJson({ calendars })
      : requesterJson({ code: "calendar_unavailable", error: "Your calendar list could not be read right now." }, 503);
  };
}

// GET /api/requests/{bookingId}/busy?from&to&tz: the guest's own busy times
// for the Choose a time grid (calendar-views design 4), read live with this
// request's calendars only. Times only; nothing is stored.
export function createRequesterBusyHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const principal = await openRequester(deps.db, (await context.params).bookingId);

    if (!principal) return requestUnavailable();

    const url = new URL(request.url);
    const range = busyRange(url.searchParams.get("from"), url.searchParams.get("to"));
    if (!range) return requesterJson({ code: "invalid_range", error: `Choose a period of up to ${MAX_BUSY_DAYS} days.` }, 400);

    try {
      const busy = await readRequesterBusy(
        { db: deps.db, hostCalendar: googleCalendarConfigFromEnvironment(), requesterCalendar: requesterCalendarConfigFromEnvironment(), tokenKeys: [deps.tokenKey()] },
        principal.id,
        range,
        url.searchParams.get("tz") ?? "UTC",
      );
      return requesterJson(busy);
    } catch (error) {
      if (!(error instanceof RequesterBusyUnavailableError)) throw error;
      return requesterJson({ code: "calendar_unavailable", error: error.message }, 503);
    }
  };
}

// GET /api/requests/{bookingId}/email-link: the Continue by email card's status
// (requester-email-channel design 4), so **Check email link** and a reload
// recover it; a pending code is opened from its sealed copy. The card's
// commands go through the commands route.
export function createEmailLinkStatusHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (_request: Request, context: Context) => {
    const deps = load();
    const principal = await openRequester(deps.db, (await context.params).bookingId);

    if (!principal || principal.type !== "requester_request") return requestUnavailable();

    const status = await readEmailLinkStatus(deps.db, [deps.tokenKey()], principal.id, deps.emailInbox ?? "");
    return status ? requesterJson(status) : requestUnavailable();
  };
}

// GET /api/requests/{bookingId}/imessage: the Get updates in iMessage card's
// status (guest-flow-completion design 1), so the card can poll for the arrived
// sender and a reload recovers a pending code. The card's commands go through
// the commands route.
export function createRequesterImessageStatusHandler(load: () => RequesterRouteDependencies = requesterRouteDependenciesFromEnvironment) {
  return async (_request: Request, context: Context) => {
    const deps = load();
    const link = await findRequestByBookingId(deps.db, (await context.params).bookingId);
    if (!link || link.expired) return requestUnavailable();
    return requesterJson(await readRequesterImessageStatus(deps.db, [deps.tokenKey()], link.requestId, deps.lineNumber ?? "", deps.whatsappNumber ?? "", deps.smsNumber ?? "", deps.kakaotalkAccountId ?? ""));
  };
}
