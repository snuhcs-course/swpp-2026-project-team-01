import { assertNoPendingHostBookingChange } from "./host-booking-change";
import type { Transaction } from "./database";
import { CHANGE_LIFETIME_DAYS } from "./booking-cancellation";
import { dropChange } from "./request-lifecycle";
import { z } from "zod";
import { LINK_PLAN_KINDS } from "../contracts/request";
import { MEETING_MODES } from "../contracts/setup";
import { latestProposalOf, lockHostRequest } from "./bookings";
import { assertRevision, type CommandDefinition, CommandError } from "./commands";
import { publishEvaluation } from "./evaluation";
import { invalidateExceptions } from "./request-exceptions";

// Suggested changes to the shared details (host-review-and-booking design 4,
// D7). A suggestion comes from the host's editor (**Request changes**) or from
// the assistant's propose_shared_changes; a new one supersedes the pending one.
// The editor states a whole suggestion against the proposal, while the
// assistant drafts only what the host asked to change, so the assistant's new
// suggestion keeps the pending one's other changes (#275).
// **Share revised details** applies the detail changes as a new request
// revision, which leaves the old proposal stale for agreement and any approval
// naming it unusable, and publishes a host-audience evaluation of exactly the
// suggested interval; the evaluation job then writes the next proposal version
// and emails the requester, or rejects the suggestion with a host-private
// reason (shared-change-settle.ts). **Dismiss suggestions** changes nothing shared.

export const SUGGEST_CHANGES_OPERATION = "request.suggest_changes";
export const SHARE_CHANGES_OPERATION = "request.share_changes";
export const DISMISS_CHANGES_OPERATION = "request.dismiss_changes";

export const sharedChangesSchema = z
  .object({
    start: z.iso.datetime({ offset: true }).optional(),
    durationMinutes: z.number().int().min(15).max(480).multipleOf(5).optional(),
    mode: z.enum(MEETING_MODES).exclude(["either"]).optional(),
    location: z.string().trim().min(1).max(300).optional(),
    linkPlan: z
      .discriminatedUnion("kind", [
        z.object({ kind: z.literal(LINK_PLAN_KINDS[0]) }).strict(),
        z.object({ kind: z.literal(LINK_PLAN_KINDS[1]), url: z.url({ protocol: /^https$/ }).max(500) }).strict(),
      ])
      .optional(),
  })
  .strict()
  .refine((changes) => Object.keys(changes).length > 0, "Suggest at least one change.");

export type SharedChanges = z.infer<typeof sharedChangesSchema>;

export type SuggestResult = { readonly changes: SharedChanges; readonly suggestionId: string };

const suggestInput = z.object({ changes: sharedChangesSchema }).strict();

// The changes a new suggestion stores when it replaces a pending one: the
// pending suggestion's changes, if any, with the new ones laid over them. A new place
// without a mode means in person and a new link without a mode means online;
// a new suggestion that names both without a mode keeps the pending mode. The
// stored suggestion never pairs a mode with the other mode's place or link:
// whichever mode it ends with drops the other mode's detail, so sharing it
// neither keeps a contradicting pending mode nor falls back to the proposal's
// mode and drops what the host just asked for.
export function replacementChanges(pending: SharedChanges | null, next: SharedChanges): SharedChanges {
  const base: SharedChanges = pending ?? {};
  const inferred = next.location && !next.linkPlan ? "in_person" : next.linkPlan && !next.location ? "online" : undefined;
  const mode = next.mode ?? inferred ?? base.mode;
  const merged: SharedChanges = { ...base, ...next, ...(mode ? { mode } : {}) };
  if (mode === "online") delete merged.location;
  if (mode === "in_person") delete merged.linkPlan;
  return merged;
}

export function suggestChangesCommand(source: "assistant" | "host"): CommandDefinition<z.infer<typeof suggestInput>, SuggestResult> {
  return {
    input: suggestInput,
    operation: SUGGEST_CHANGES_OPERATION,
    async run(tx, context) {
      const request = await lockHostRequest(tx, context.actor, context.resourceId, { allowBooked: true });
      await assertNoPendingHostBookingChange(tx, request.id);
      if (!request.open && request.state !== "booked") throw new CommandError("request_closed");
      if (request.state === "booking") throw new CommandError("booking_pending");
      if (!["gathering", "negotiating", "awaiting_host_approval", "booked"].includes(request.state)) throw new CommandError("invalid_input");

      if (context.expectedRevision !== null) assertRevision(request.revision, context.expectedRevision);
      if (request.state === "booked") await futureStandingMeeting(tx, request.id);
      const base = await latestProposalOf(tx, request.id, request.state === "booked");
      const superseded = await tx<{ changes: SharedChanges }[]>`
        update app.shared_change_drafts set state = 'superseded', resolved_at = now()
        where request_id = ${request.id} and state = 'pending'
        returning changes
      `;
      const changes = source === "assistant" ? replacementChanges(superseded[0]?.changes ?? null, context.input.changes) : context.input.changes;
      const [created] = await tx<{ id: string }[]>`
        insert into app.shared_change_drafts (request_id, source, base_revision, base_proposal_version, changes)
        values (${request.id}, ${source}, ${request.revision}, ${base?.version ?? null},
                ${tx.json(changes as Parameters<typeof tx.json>[0])})
        returning id
      `;

      return { changes, suggestionId: created!.id };
    },
  };
}

const suggestionInput = z.object({ suggestionId: z.uuid() }).strict();

export type ShareResult = { readonly evaluationId: string; readonly revision: number };

export const shareChangesCommand: CommandDefinition<z.infer<typeof suggestionInput>, ShareResult> = {
  input: suggestionInput,
  operation: SHARE_CHANGES_OPERATION,
  async run(tx, context) {
    const request = await lockHostRequest(tx, context.actor, context.resourceId, { allowBooked: true });
    await assertNoPendingHostBookingChange(tx, request.id);
    if (!request.open && request.state !== "booked") throw new CommandError("request_closed");
    if (request.state === "booking") throw new CommandError("booking_pending");
    assertRevision(request.revision, context.expectedRevision);
    if (request.state !== "negotiating" && request.state !== "awaiting_host_approval" && request.state !== "booked") throw new CommandError("invalid_input");

    const [suggestion] = await tx<{ changes: SharedChanges; id: string; base_revision: number; base_proposal_version: number | null }[]>`
      select id, changes, base_revision, base_proposal_version from app.shared_change_drafts
      where id = ${context.input.suggestionId} and request_id = ${request.id} and state = 'pending'
      for update
    `;
    if (!suggestion) throw new CommandError("stale_revision");

    const base = await latestProposalOf(tx, request.id, request.state === "booked");
    if (suggestion.base_revision !== request.revision || suggestion.base_proposal_version !== (base?.version ?? null)) {
      throw new CommandError("stale_revision");
    }
    const standing = request.state === "booked" ? await futureStandingMeeting(tx, request.id) : null;
    const changes = suggestion.changes;
    const duration = changes.durationMinutes ?? base?.details.durationMinutes ?? request.details.durationMinutes ?? null;
    const startAt = changes.start ? new Date(changes.start) : (base?.start_at ?? null);
    const mode = changes.mode ?? base?.details.mode ?? (request.details.mode === "either" ? null : request.details.mode) ?? null;

    if (!startAt || !duration || !mode) throw new CommandError("invalid_input");
    if (mode === "in_person" && !(changes.location ?? base?.details.location ?? request.details.location)) {
      throw new CommandError("invalid_input");
    }

    const [clock] = await tx<{ now: Date }[]>`select clock_timestamp() as now`;
    if (startAt.getTime() <= clock!.now.getTime()) throw new CommandError("invalid_input", { reason: "start_passed" });

    const details = {
      ...request.details,
      durationMinutes: duration,
      mode,
      ...(mode === "in_person"
        ? { linkPlan: null, location: changes.location ?? base?.details.location ?? request.details.location ?? null }
        : { linkPlan: changes.linkPlan ?? base?.details.linkPlan ?? request.details.linkPlan ?? null, location: null }),
    };

    const expiresAt = standing
      ? new Date(Math.min(standing.now.getTime() + CHANGE_LIFETIME_DAYS * 86_400_000, standing.start_at.getTime()))
      : request.expires_at;
    await tx`
      update app.requests
      set details = ${tx.json(details as Parameters<typeof tx.json>[0])}, state = 'negotiating',
          closed_at = null, expires_at = ${expiresAt}, revision = revision + 1, updated_at = now()
      where id = ${request.id}
    `;
    await invalidateExceptions(tx, request.id);
    await tx`update app.shared_change_drafts set state = 'checking' where id = ${suggestion.id}`;

    const end = new Date(startAt.getTime() + duration * 60_000);
    const { evaluationId } = await publishEvaluation(tx, {
      audience: "host",
      interval: { end: end.toISOString(), start: startAt.toISOString() },
      requestId: request.id,
      retryKey: `share:${suggestion.id}`,
      sharedChangeId: suggestion.id,
    });
    await tx`update app.shared_change_drafts set evaluation_id = ${evaluationId} where id = ${suggestion.id}`;

    return { evaluationId, revision: request.revision + 1 };
  },
};

export const dismissChangesCommand: CommandDefinition<z.infer<typeof suggestionInput>, { readonly dismissed: true }> = {
  input: suggestionInput,
  operation: DISMISS_CHANGES_OPERATION,
  async run(tx, context) {
    const request = await lockHostRequest(tx, context.actor, context.resourceId, { allowBooked: true });
    const [suggestion] = await tx<{ base_revision: number; base_proposal_version: number | null }[]>`
      update app.shared_change_drafts set state = 'dismissed', resolved_at = now()
      where id = ${context.input.suggestionId} and request_id = ${request.id} and state = 'pending'
      returning base_revision, base_proposal_version
    `;
    if (!suggestion) throw new CommandError("stale_revision");
    // Old web clients reopened before drafting. Restore only an untouched
    // opening whose current proposal still names the standing booking.
    if (request.state === "negotiating" && suggestion.base_revision === request.revision) {
      const [untouched] = await tx`
        select 1 from app.bookings b join app.proposals p on p.id = b.proposal_id
        where b.request_id = ${request.id} and b.state = 'confirmed'
          and p.version = ${suggestion.base_proposal_version}
          and p.version = (select max(version) from app.proposals where request_id = ${request.id})
          and exists (
            select 1 from app.command_outcomes c
            where c.resource_id = ${request.id} and c.actor = ${`host_account:${context.actor.id}`}
              and c.operation = 'booking.change' and c.result->>'revision' = ${String(request.revision)}
              and c.created_at >= b.confirmed_at
          )
      `;
      if (untouched) await dropChange(tx, request.id, "withdrawn");
    }
    return { dismissed: true };
  },
};

// A private draft may be saved on a closed booked request, but only while the
// actual confirmed meeting is still ahead, regardless of the proposed time.
async function futureStandingMeeting(tx: Transaction, requestId: string) {
  const [meeting] = await tx<{ start_at: Date; now: Date }[]>`
    select start_at, clock_timestamp() as now from app.bookings where request_id = ${requestId} and state = 'confirmed'
  `;
  if (!meeting) throw new CommandError("invalid_input", { reason: "not_booked" });
  if (meeting.start_at.getTime() <= meeting.now.getTime()) throw new CommandError("invalid_input", { reason: "start_passed" });
  return meeting;
}
