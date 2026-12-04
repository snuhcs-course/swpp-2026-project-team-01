import { z } from "zod";
import {
  isActionableRequestState,
  type RequestDetails,
  type RequestState,
} from "../contracts/request";
import { isValidTimeZone } from "../contracts/timezone";
import { assertRevision, type CommandDefinition, CommandError } from "./commands";
import { supersedeConfirmations } from "./contact-confirmation";
import type { Database, Transaction } from "./database";
import { enqueueButtonRetirement } from "./imessage-notices";
import { type JobHandler, publishJob } from "./jobs";
import { enqueueChangeDropped, enqueueStatusNotice, type NoticeDependencies, noticeDependenciesFromEnvironment } from "./booking-notices";
import { lockOpenRequest } from "./request-guard";
import { revokeRequestGrants } from "./requester-grants";
import { timesEnd } from "./time-rules";

// The request lifecycle (design decision 4; meeting-requests: persisted
// lifecycle and closure guards).
//
//   gathering -> negotiating     a completed evaluation with at least one
//                                candidate while required details are complete
//   negotiating -> gathering     an applied review that changes details, or an
//                                evaluation that needs clarification (Lane D)
//   negotiating -> awaiting_host_approval   request.agree (Lane D)
//   any actionable -> withdrawn  request.withdraw with the expected revision
//   any actionable -> expired    the request_expiry job
//   draft -> gathering           request.identify or the Google return
//                                (request-start.ts)
//   draft -> deleted             the request_expiry job, 24 hours after
//                                creation, with its discussion
//
// Closure, in the closing transaction, deletes the requester's grants (their
// sealed tokens; Google is not called), supersedes every live confirmation
// link and every pending review. A closed request never reopens: commands
// reject it with request_closed (request-guard.ts), and replay of a saved
// command returns its saved outcome without running it again.

export const REQUEST_LIFETIME_DAYS = 7;
export const REQUEST_EXPIRY_JOB = "request_expiry";
// Published when a done participant of a group meeting leaves it; handled in
// group-close.ts, which ends a closed group nobody counts in any more.
export const GROUP_LAPSE_JOB = "group_lapse";
export const EXPIRY_BATCH = 200;

// The earlier of creation plus seven days and the end of the latest time the
// request's `only` statements allow. Lane D recomputes it with this whenever
// times are applied.
export function requestExpiresAt(createdAt: Date, details: Partial<Pick<RequestDetails, "times" | "timezone">> = {}) {
  const lifetime = createdAt.getTime() + REQUEST_LIFETIME_DAYS * 86_400_000;
  const zone = details.timezone && isValidTimeZone(details.timezone) ? details.timezone : null;
  const latestEnd = zone ? timesEnd(details.times ?? [], zone) : null;
  return new Date(latestEnd ? Math.min(lifetime, latestEnd.getTime()) : lifetime);
}

export type ClosingState = "withdrawn" | "expired" | "declined" | "booked";

// Closes a request locked by the caller. Returns false when it was already
// closed or not actionable. A request in booking closes only when the booking
// module says so (`fromBooking`): booked on confirmation, or withdrawn,
// declined or expired while its booking was still only reserved.
export async function closeRequest(
  tx: Transaction,
  requestId: string,
  state: ClosingState,
  options: { readonly fromBooking?: boolean } = {},
) {
  const closable = options.fromBooking
    ? ["gathering", "negotiating", "awaiting_host_approval", "booking"]
    : ["gathering", "negotiating", "awaiting_host_approval"];
  const closed = await tx`
    update app.requests
    set state = ${state}, closed_at = now(), revision = revision + 1, updated_at = now()
    where id = ${requestId} and state in ${tx(closable)}
  `;

  if (closed.count === 0) return false;

  await enqueueButtonRetirement(tx, requestId);
  await revokeRequestGrants(tx, requestId);
  // The opted-in host settings go with the grants. Retain the verified account
  // match so the guest can still find this request in their signed-in history.
  await tx`
    update app.requester_host_profiles set items = '{}', decided_at = null
    where request_id = ${requestId}
  `;
  await supersedeConfirmations(tx, requestId);
  // The guest binding stays at every closing: a declined, expired or withdrawn
  // request continues as a revised request (guest-flow-completion design 5,
  // U16), and a booked one answers questions about its meeting (U18).
  await tx`
    update app.request_reviews set state = 'superseded', resolved_at = now()
    where request_id = ${requestId} and state = 'pending'
  `;
  if (state !== "booked") await publishGroupLapse(tx, requestId);
  return true;
}

// A done participant of a group meeting who withdraws, or whose request
// expires, gives up their place (group-scheduling). The job then checks, under
// the group's own lock, whether anyone is left in a closed group. Nothing of
// the group is locked here: the caller holds the request, and the group is
// always locked before its requests.
async function publishGroupLapse(tx: Transaction, requestId: string) {
  const [row] = await tx<{ group_id: string }[]>`
    select r.group_meeting_id as group_id from app.requests r
    join app.group_participants p on p.request_id = r.id
    where r.id = ${requestId} and r.group_meeting_id is not null and p.done_at is not null
  `;
  if (row) await publishJob(tx, { dedupeKey: `${row.group_id}:${requestId}`, kind: GROUP_LAPSE_JOB, payload: { groupId: row.group_id } });
}

// Cancels the request's reserved booking and spends its approval, under the
// request lock the caller holds. A dispatching booking may already be in the
// calendar: booking_pending, and nothing is undone (design 11).
export async function cancelReservedBooking(tx: Transaction, requestId: string, reason: "withdrawn" | "declined" | "expired") {
  const [booking] = await tx<{ approval_id: string; id: string; state: string }[]>`
    select id, approval_id, state from app.bookings
    where request_id = ${requestId} and state in ('reserved', 'dispatching')
    for update
  `;

  if (!booking) return false;
  if (booking.state !== "reserved") throw new CommandError("booking_pending");

  await tx`
    update app.bookings set state = 'cancelled', failure_category = ${reason}, settled_at = now(), updated_at = now()
    where id = ${booking.id}
  `;
  await tx`update app.approvals set spent_at = now() where id = ${booking.approval_id} and spent_at is null`;
  return true;
}

// Whether the request is changing a meeting that stays booked meanwhile
// (post-booking-changes design 5): it has a confirmed booking while open.
export async function standingBookingOf(tx: Transaction | Database, requestId: string) {
  const [row] = await tx<{ id: string }[]>`select id from app.bookings where request_id = ${requestId} and state = 'confirmed'`;
  return row?.id ?? null;
}

// Drops a change after booking: an in-progress booking of the change is
// cancelled (or booking_pending once dispatched) and the request is booked
// again with the meeting that stood.
export async function dropChange(tx: Transaction, requestId: string, reason: "withdrawn" | "declined" | "expired") {
  await cancelReservedBooking(tx, requestId, reason);
  return closeRequest(tx, requestId, "booked", { fromBooking: true });
}

export type WithdrawResult = { readonly state: "withdrawn" | "booked"; readonly revision: number };

// request.withdraw (**Withdraw request**): from any actionable state, at the
// expected revision. A closed or expired request is rejected with
// request_closed; an exact retry after commit returns the saved result.
export const withdrawRequestCommand: CommandDefinition<Record<string, never>, WithdrawResult> = {
  input: z.object({}).strict() as unknown as z.ZodType<Record<string, never>>,
  operation: "request.withdraw",
  async run(tx, context) {
    if (context.actor.kind !== "requester_request" || context.actor.id !== context.resourceId) {
      throw new CommandError("forbidden");
    }

    const request = await lockOpenRequest(tx, context.actor.id);
    assertRevision(request.revision, context.expectedRevision);

    // A draft is left, not withdrawn: it is deleted after 24 hours.
    if (request.state === "draft") throw new CommandError("invalid_input");

    // Withdrawing a change after booking keeps the booked meeting.
    if (await standingBookingOf(tx, request.id)) {
      await dropChange(tx, request.id, "withdrawn");
      return { revision: request.revision + 1, state: "booked" };
    }

    // While booking, only a reserved booking can still be cancelled; once its
    // dispatch may have begun, booking_pending reports the pending outcome and
    // nothing claims the event was prevented (design 11).
    if (request.state === "booking") {
      await cancelReservedBooking(tx, request.id, "withdrawn");
      await closeRequest(tx, request.id, "withdrawn", { fromBooking: true });
      return { revision: request.revision + 1, state: "withdrawn" };
    }

    if (!isActionableRequestState(request.state)) throw new CommandError("request_closed");

    await closeRequest(tx, request.id, "withdrawn");
    return { revision: request.revision + 1, state: "withdrawn" };
  },
};

// The request_expiry job, published every 5 minutes by app.publish_request_expiry
// when a request or a draft is due: closes up to 200 due requests and deletes up
// to 200 due drafts with their discussions, skipping rows another transaction
// holds (a command finishing on one closes or rejects it itself), and publishes
// a follow-up job while a full batch suggests more are due.
export function createRequestExpiryHandler(
  loadNotices: () => NoticeDependencies = noticeDependenciesFromEnvironment,
): JobHandler {
  return async (tx, job) => {
    const due = await tx<{ id: string; is_sample: boolean; hostless: boolean; painted: boolean }[]>`
      select id, is_sample, host_account_id is null as hostless, edit_token_hash is not null as painted from app.requests
      where state in ('gathering', 'negotiating', 'awaiting_host_approval') and expires_at <= now()
      order by expires_at
      limit ${EXPIRY_BATCH}
      for update skip locked
    `;

    for (const request of due) {
      // A change after booking that ran out of time leaves the meeting booked.
      if (await standingBookingOf(tx, request.id)) {
        if (await dropChange(tx, request.id, "expired")) await enqueueChangeDropped(tx, loadNotices(), request.id, "expired");
        continue;
      }
      // A participant of a meeting with no host gets no email from us but its
      // invitation (group-chat-scheduling design 12 and 20): there is no host
      // to meet with. A painted answer's typed address is used only for the
      // meeting's invitation (design 20), so it gets no notice either.
      if (await closeRequest(tx, request.id, "expired") && !request.is_sample && !request.hostless && !request.painted) {
        await enqueueStatusNotice(tx, loadNotices(), request.id, { kind: "status_expired" });
      }
    }

    const drafts = await tx<{ id: string }[]>`
      select id from app.requests
      where state = 'draft' and expires_at <= now()
      order by expires_at
      limit ${EXPIRY_BATCH}
      for update skip locked
    `;

    for (const draft of drafts) await deleteDraft(tx, draft.id);

    if (due.length === EXPIRY_BATCH || drafts.length === EXPIRY_BATCH) {
      await publishJob(tx, { dedupeKey: `continue:${job.id}`, kind: REQUEST_EXPIRY_JOB });
    }

    return { deleted: drafts.length, expired: due.length };
  };
}

// Deletes a draft and its discussion (the expiry job, 24 hours after creation).
// Model spend stays recorded, detached from the deleted sessions, so it still
// counts toward the service and anonymous allowances; request_creations rows
// stay for the creation bounds.
export async function deleteDraft(tx: Transaction, requestId: string) {
  const discussions = await tx<{ id: string }[]>`
    select id from app.discussions where principal_type = 'requester_request' and principal_id = ${requestId}
  `;
  const ids = discussions.map((row) => row.id);

  if (ids.length > 0) {
    await tx`
      update app.model_reservations set session_id = null
      where session_id in (select session_id from app.agent_sessions where discussion_id in ${tx(ids)})
    `;
    await tx`
      delete from app.agent_session_events
      where session_id in (select session_id from app.agent_sessions where discussion_id in ${tx(ids)})
    `;
    await tx`delete from app.conversation_inputs where discussion_id in ${tx(ids)}`;
    await tx`delete from app.agent_sessions where discussion_id in ${tx(ids)}`;
    await tx`delete from app.discussions where id in ${tx(ids)}`;
  }

  const deleted = await tx`delete from app.requests where id = ${requestId} and state = 'draft'`;
  return deleted.count > 0;
}

// Whether the details the evaluation needs are present: a duration and a mode.
// Windows are optional: without them the evaluation searches the next two
// weeks (guest-flow-completion U9).
export function detailsComplete(details: Partial<RequestDetails>) {
  return Boolean(details.durationMinutes && details.mode);
}

// Whether times can be found for a request now: it is past the draft and its
// details are complete. Applying a review finds times exactly when this holds,
// on the web and through the assistant (#241).
export function readyForTimes(state: RequestState, details: Partial<RequestDetails>) {
  return state !== "draft" && detailsComplete(details);
}

// gathering -> negotiating, run by the evaluation job in its publishing
// transaction, under the request lock it already holds and after its revision
// check: a completed evaluation with candidates moves a gathering request whose
// details are complete. The state change does not advance the revision, so the
// evaluation that caused it stays the request's current one.
export async function markNegotiating(tx: Transaction, requestId: string, candidates: number) {
  if (candidates < 1) return false;

  const [request] = await tx<{ details: Partial<RequestDetails>; state: RequestState }[]>`
    select state, details from app.requests where id = ${requestId}
  `;

  if (request?.state !== "gathering" || !detailsComplete(request.details)) return false;

  await tx`
    update app.requests set state = 'negotiating', updated_at = now()
    where id = ${requestId} and state = 'gathering'
  `;
  return true;
}
