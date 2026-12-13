import { assertNoPendingHostBookingChange } from "./host-booking-change";
import { z } from "zod";
import { clarificationQuestion, parseClarifications } from "../contracts/clarifications";
import {
  CLARIFICATION_CATEGORIES,
  type ClarificationCategory,
  type LinkPlan,
  type RequestDetails,
  type RequestLanguage,
  REQUESTER_TRAVEL_MODES,
  type RequestState,
  REVIEW_INTENTS,
  timeRulesSchema,
  type ReviewIntent,
  type ReviewPatch,
} from "../contracts/request";
import { MEETING_MODES } from "../contracts/setup";
import { isValidTimeZone } from "../contracts/timezone";
import { assertRevision, canonicalJson, type CommandDefinition, CommandError } from "./commands";
import { refuseGroupRequest } from "./group-participants";
import { CONFIRMATION_LIMITS, type ConfirmationLimits, issueContactConfirmation, lockConfirmationBounds } from "./contact-confirmation";
import type { Transaction } from "./database";
import { invalidateExceptions } from "./request-exceptions";
import { type LockedRequest, lockOpenRequest } from "./request-guard";
import { readyForTimes, requestExpiresAt } from "./request-lifecycle";
import { expandTimes, timesProblem, type TimesProblem } from "./time-rules";
import type { TokenKey } from "./token-encryption";

// Requester reviews and details (design decision 12; meeting-requests: declared
// uncertain extraction, temporally valid review windows, review time validation,
// minimized structured contact context). Extraction is advisory: it declares
// details, availability, question or unknown intent; question and unknown carry
// no patch and at least one authored clarification category; details and
// availability carry a patch whose times still leave a time ahead that fits the
// known duration (an omitted duration is never invented). A valid draft becomes the
// one pending review, superseding the earlier one, and changes nothing else.
// Only the requester's **Apply these details** (request.apply_review) changes
// the request, at the expected revision, after rechecking the times against
// the clock once the request lock is held. **Dismiss** records rejected. The
// meeting details card (request.update_details) applies the same validation
// directly, so details can be set while the model is unavailable.

export const DRAFT_REVIEW_OPERATION = "request.draft_review";
export const APPLY_REVIEW_OPERATION = "request.apply_review";
export const DISMISS_REVIEW_OPERATION = "request.dismiss_review";
export const UPDATE_DETAILS_OPERATION = "request.update_details";

// ---------------------------------------------------------------------------
// Patches

const httpsLink = z
  .string()
  .trim()
  .max(2000)
  .refine((value) => {
    try {
      return new URL(value).protocol === "https:";
    } catch {
      return false;
    }
  }, "A meeting link must start with https://.");

const linkPlanSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("google_meet") }).strict(),
  z.object({ kind: z.literal("requester_link"), url: httpsLink }).strict(),
]);

// A stored patch. Its times are statements in the request's timezone, turned
// into instants only when checked or searched (time-rules.ts).
export const reviewPatchSchema = z
  .object({
    purpose: z.string().trim().min(1).max(500).optional(),
    durationMinutes: z.number().int().min(5).max(480).optional(),
    mode: z.enum(MEETING_MODES).optional(),
    location: z.string().trim().min(1).max(300).optional(),
    linkPlan: linkPlanSchema.optional(),
    times: timeRulesSchema.optional(),
    travelMode: z.enum(REQUESTER_TRAVEL_MODES).optional(),
    // Only from a guest-host's Basic details (guest-flow-completion design 6).
    timezone: z.string().refine(isValidTimeZone).optional(),
    contactName: z.string().trim().max(200).optional(),
    contactEmail: z.string().trim().max(320).optional(),
  })
  .strict();

// What the model and the meeting details card send: times as statements in the
// request's timezone, and a meeting link as text.
export const localPatchSchema = z
  .object({
    purpose: z.string().trim().min(1).max(500).optional(),
    durationMinutes: z.number().int().min(5).max(480).optional(),
    mode: z.enum(MEETING_MODES).optional(),
    location: z.string().trim().min(1).max(300).optional(),
    meetingLink: httpsLink.optional(),
    times: timeRulesSchema.optional(),
    travelMode: z.enum(REQUESTER_TRAVEL_MODES).optional(),
    contactName: z.string().trim().max(200).optional(),
    contactEmail: z.string().trim().max(320).optional(),
  })
  .strict();

export type LocalPatch = z.infer<typeof localPatchSchema>;

export type PatchProblem =
  | TimesProblem
  | "empty_patch"
  | "patch_on_question"
  | "missing_clarification"
  | "unsupported_clarification"
  | "invalid_contact"
  | "awaiting_host_approval"
  | "excluded_window"
  // A group meeting's terms are the host's (group-scheduling).
  | "group_terms_fixed";

// The stored form of a local patch: a meeting link becomes a link plan.
export function storedPatch(patch: LocalPatch): ReviewPatch {
  const { meetingLink, ...fields } = patch;
  return { ...fields, ...(meetingLink ? { linkPlan: { kind: "requester_link", url: meetingLink } satisfies LinkPlan } : {}) };
}

// Whether the times the patch states still leave a time ahead that fits the
// duration merged from the patch and the current details. Times the patch does
// not touch are checked only when the patch changes the duration.
export function checkTimes(details: Partial<RequestDetails>, patch: ReviewPatch, now: number): PatchProblem | null {
  const times = patch.times ?? (patch.durationMinutes ? details.times : undefined);
  const zone = patch.timezone ?? details.timezone;
  if (!times || !zone || !isValidTimeZone(zone)) return null;
  return timesProblem(times, zone, new Date(now), patch.durationMinutes ?? details.durationMinutes ?? null);
}

// Whether every time the patch's `only` statements allow lies inside the times
// the host no longer has (U17), so the assistant says so before drafting it
// rather than after a search that finds nothing.
function excludedWindowProblem(details: Partial<RequestDetails>, patch: ReviewPatch, now: number): PatchProblem | null {
  const excluded = details.excludedTimes ?? [];
  const zone = details.timezone;
  const only = (patch.times ?? []).filter((rule) => rule.effect === "only");
  if (excluded.length === 0 || only.length === 0 || !zone || !isValidTimeZone(zone)) return null;
  const inside = (window: { start: Date; end: Date }) =>
    excluded.some((time) => Date.parse(time.start) <= window.start.getTime() && window.end.getTime() <= Date.parse(time.end));
  const { windows } = expandTimes(only, zone, new Date(now));
  return windows.length > 0 && windows.every(inside) ? "excluded_window" : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// An explicitly emptied contact field may be drafted, for protected review, but
// never applied: name and email stay required.
function contactProblem(patch: ReviewPatch, options: { readonly draft?: boolean } = {}): PatchProblem | null {
  const empty = (value: string) => value.trim() === "";

  if (patch.contactName !== undefined && empty(patch.contactName) && !options.draft) return "invalid_contact";
  if (patch.contactEmail !== undefined) {
    if (empty(patch.contactEmail) ? !options.draft : !EMAIL.test(patch.contactEmail)) return "invalid_contact";
  }
  return null;
}

export function applyPatch(details: Partial<RequestDetails>, patch: ReviewPatch): Partial<RequestDetails> {
  const { contactEmail: _email, contactName: _name, ...fields } = patch;
  return { ...details, ...fields };
}

function sameJson(a: unknown, b: unknown) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function detailsChanged(before: Partial<RequestDetails>, after: Partial<RequestDetails>) {
  return (Object.keys(after) as (keyof RequestDetails)[]).some((key) => !sameJson(before[key], after[key]));
}

export function hasPatchFields(patch: ReviewPatch) {
  return Object.values(patch).some((value) => value !== undefined);
}

// What the guest said in their own words and what the assistant read into it
// (apply-stated-details, #411). A stated meeting detail or time applies at once;
// a value the assistant inferred, or one that differs from what the request
// already holds, waits on the review card for the guest to confirm.
export type InferredParts = {
  // A morning or afternoon boundary the assistant assumed (inferredTime).
  readonly time?: boolean;
  // Online or in person taken from a place the guest named (#378), not said.
  readonly mode?: boolean;
};

// The meeting's own details: a different value from the request's is a change
// the guest confirms on the card.
const SETTLED_FIELDS = ["purpose", "durationMinutes", "mode", "location", "linkPlan", "travelMode"] as const;
const TIME_FIELDS = ["times"] as const;
// Only these apply without the card; name, email and timezone keep their
// protected review.
const STATED_FIELDS: readonly string[] = [...SETTLED_FIELDS, ...TIME_FIELDS];

// Stored jsonb comes back with its keys in another order than a fresh patch.
function sameValue(a: unknown, b: unknown) {
  return canonicalJson(a ?? null) === canonicalJson(b ?? null);
}

// applied: the stated part; changes: whether it changes anything the request
// holds; held: the part that waits on the card.
export type StatedSplit = { readonly applied: ReviewPatch | null; readonly changes: boolean; readonly held: ReviewPatch | null };

export function splitStatedPatch(details: Partial<RequestDetails>, patch: ReviewPatch, inferred: InferredParts = {}): StatedSplit {
  const held = new Set<string>();

  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (!STATED_FIELDS.includes(key)) held.add(key);
  }
  if (inferred.time) for (const key of TIME_FIELDS) held.add(key);
  if (inferred.mode) {
    held.add("mode");
    held.add("location");
  }
  for (const key of SETTLED_FIELDS) {
    const current = details[key];
    if (patch[key] !== undefined && current !== undefined && current !== null && !sameValue(current, patch[key])) held.add(key);
  }
  // A change of form waits with the place, link and travel that go with it, so
  // dismissing the card never leaves one form with the other's details.
  if (held.has("mode")) for (const key of ["location", "linkPlan", "travelMode"]) held.add(key);
  // Times that must fit a length still waiting on the card wait with them, so
  // they are never checked against the length the guest is changing.
  if (held.has("durationMinutes")) for (const key of TIME_FIELDS) held.add(key);

  const pick = (keep: (key: string) => boolean) => {
    const entries = Object.entries(patch).filter(([key, value]) => value !== undefined && keep(key));
    return entries.length > 0 ? (Object.fromEntries(entries) as ReviewPatch) : null;
  };
  const applied = pick((key) => !held.has(key));
  const changes = applied !== null && Object.entries(applied).some(([key, value]) => !sameValue(details[key as keyof RequestDetails], value));
  return { applied, changes, held: pick((key) => held.has(key)) };
}

// The request's language for authored questions.
export function requestLanguage(details: Partial<RequestDetails>): RequestLanguage {
  return details.language === "ko" ? "ko" : "en";
}

async function clock(tx: Transaction) {
  // clock_timestamp, not now(): the check happens after the lock wait.
  const [row] = await tx<{ now: Date }[]>`select clock_timestamp() as now`;
  return row!.now.getTime();
}

type ContactOptions = {
  readonly origin: string;
  readonly tokenKey: TokenKey;
  readonly limits?: Partial<ConfirmationLimits>;
};

// Writes a changed request after a review or the details card: the merged
// details and contact, the next revision, the recomputed expiry and, when
// details changed in negotiation, the return to gathering. A changed contact
// address voids its confirmation and is emailed its own creation email, within
// the creation email bounds: past one, the change is rejected before anything
// is written. A draft has no contact yet (request.identify gives it one) and
// keeps its 24-hour expiry; once its details hold a purpose, the identity card
// is called for in the thread (design decision 2: purpose first, then name and
// email).
async function writeDetails(
  tx: Transaction,
  request: LockedRequest,
  patch: ReviewPatch,
  options: ContactOptions,
): Promise<{ revision: number; state: RequestState }> {
  const details = applyPatch(request.details, patch);
  const changed = detailsChanged(request.details, details);
  const state: RequestState = changed && request.state === "negotiating" ? "gathering" : request.state;

  if (request.state === "draft" || request.contact_email === null) {
    await tx`
      update app.requests
      set details = ${tx.json(details as Parameters<typeof tx.json>[0])}, revision = revision + 1, updated_at = now(),
          identity_requested_at = case when ${Boolean(details.purpose)} then coalesce(identity_requested_at, now())
                                       else identity_requested_at end
      where id = ${request.id}
    `;
    return { revision: request.revision + 1, state };
  }

  const name = patch.contactName?.trim() || request.requester_name;
  const email = patch.contactEmail?.trim() || request.contact_email;
  const emailChanged = email.toLowerCase() !== request.contact_email.toLowerCase();
  const confirmed = emailChanged ? null : request.contact_confirmed_email;

  if (emailChanged) {
    const limits = { ...CONFIRMATION_LIMITS, ...options.limits };
    // The request lock is held; then the new recipient's and the service's.
    if (await lockConfirmationBounds(tx, request.id, email, limits)) throw new CommandError("rate_limited");
  }

  await tx`
    update app.requests
    set details = ${tx.json(details as Parameters<typeof tx.json>[0])}, requester_name = ${name},
        contact_email = ${email}, contact_confirmed_email = ${confirmed && confirmed.toLowerCase() === email.toLowerCase() ? email : null},
        expires_at = ${requestExpiresAt(request.created_at, details)},
        state = ${state}, revision = revision + 1, updated_at = now()
    where id = ${request.id}
  `;

  if (emailChanged) await issueContactConfirmation(tx, { origin: options.origin, requestId: request.id, tokenKey: options.tokenKey });
  // A host's preference exception is bound to the details it was granted for.
  if (changed) await invalidateExceptions(tx, request.id);

  return { revision: request.revision + 1, state };
}

// A draft's name and email come only from request.identify or the Google
// return, never from a review or the details card.
function draftContactProblem(request: LockedRequest, patch: ReviewPatch): PatchProblem | null {
  return request.state === "draft" && (patch.contactName !== undefined || patch.contactEmail !== undefined)
    ? "invalid_contact"
    : null;
}

async function lockRequester(tx: Transaction, context: { readonly actor: { kind: string; id: string }; readonly resourceId: string }) {
  if (context.actor.kind !== "requester_request" || context.actor.id !== context.resourceId) throw new CommandError("forbidden");
  const request = await lockOpenRequest(tx, context.actor.id);
  await assertNoPendingHostBookingChange(tx, request.id);
  return request;
}

// ---------------------------------------------------------------------------
// request.draft_review

export const draftReviewInput = z
  .object({
    intent: z.enum(REVIEW_INTENTS),
    patch: reviewPatchSchema.nullable(),
    clarifications: z.array(z.string().max(64)).max(CLARIFICATION_CATEGORIES.length),
  })
  .strict();

export type DraftReviewInput = z.infer<typeof draftReviewInput>;

export type StoredReview = {
  readonly id: string;
  readonly baseRevision: number;
  readonly intent: ReviewIntent;
  readonly patch: ReviewPatch | null;
  readonly clarifications: readonly ClarificationCategory[];
  readonly questions: readonly string[];
};

export type DraftReviewResult =
  | { readonly recorded: true; readonly review: StoredReview }
  | { readonly recorded: false; readonly problem: PatchProblem; readonly questions: readonly string[] };

// The checks that need no request: declared intent against the patch and the
// clarification categories. Invalid classification is rejected here, before any
// domain write.
export function intentProblem(input: {
  readonly intent: ReviewIntent;
  readonly patch: ReviewPatch | null;
  readonly clarifications: readonly string[];
}): PatchProblem | null {
  const { unsupported } = parseClarifications(input.clarifications);

  if (unsupported.length > 0) return "unsupported_clarification";

  if (input.intent === "question" || input.intent === "unknown") {
    if (input.patch && hasPatchFields(input.patch)) return "patch_on_question";
    if (input.clarifications.length === 0) return "missing_clarification";
    return null;
  }

  if (!input.patch || !hasPatchFields(input.patch)) return "empty_patch";
  return null;
}

// The pending review the requester sees: its authored questions in the request's
// language.
export function storedReview(
  row: { id: string; base_revision: number; intent: string; patch: ReviewPatch | null; clarifications: string[] },
  language: RequestLanguage,
): StoredReview {
  const clarifications = parseClarifications(row.clarifications).categories;
  return {
    baseRevision: row.base_revision,
    clarifications,
    id: row.id,
    intent: row.intent as ReviewIntent,
    patch: row.patch,
    questions: clarifications.map((category) => clarificationQuestion(category, language)),
  };
}

// request.draft_review: the requester tool's write. The fence (the session's
// current generation) is passed in and rechecked under the request lock.
export function draftReviewCommand(
  fence: (tx: Transaction, requestId: string) => Promise<void> = async () => {},
): CommandDefinition<DraftReviewInput, DraftReviewResult> {
  return {
    input: draftReviewInput,
    operation: DRAFT_REVIEW_OPERATION,
    async run(tx, context) {
      const request = await lockRequester(tx, context);
      await refuseGroupRequest(tx, request.id);
      await fence(tx, request.id);

      const language = requestLanguage(request.details);
      const { input } = context;
      const reject = (problem: PatchProblem): DraftReviewResult => ({ problem, questions: [], recorded: false });
      const declared = intentProblem(input);

      if (declared) return reject(declared);
      if (request.state === "awaiting_host_approval") return reject("awaiting_host_approval");

      const patch = input.intent === "question" || input.intent === "unknown" ? null : input.patch;

      if (patch) {
        const now = await clock(tx);
        const problem =
          checkTimes(request.details, patch, now) ??
          excludedWindowProblem(request.details, patch, now) ??
          draftContactProblem(request, patch) ??
          contactProblem(patch, { draft: true });
        if (problem) return reject(problem);
      }

      const { categories } = parseClarifications(input.clarifications);

      await tx`
        update app.request_reviews set state = 'superseded', resolved_at = now()
        where request_id = ${request.id} and state = 'pending'
      `;
      const [row] = await tx<{ base_revision: number; clarifications: string[]; id: string; intent: string; patch: ReviewPatch | null }[]>`
        insert into app.request_reviews (request_id, base_revision, intent, patch, clarifications)
        values (${request.id}, ${request.revision}, ${input.intent},
                ${patch ? tx.json(patch as Parameters<typeof tx.json>[0]) : null}, ${categories})
        returning id, base_revision, intent, patch, clarifications
      `;

      return { recorded: true, review: storedReview(row!, language) };
    },
  };
}

// ---------------------------------------------------------------------------
// request.apply_review and request.dismiss_review

const reviewInput = z.object({ reviewId: z.uuid() }).strict();

export type ReviewDecision = { readonly revision: number; readonly state: RequestState };
// **Apply these details** also says whether times can be found now, decided
// from the request as written, so the web finds them without its own copy of
// the rule (#241).
export type AppliedReview = ReviewDecision & { readonly findTimes: boolean };

async function lockPendingReview(tx: Transaction, requestId: string, reviewId: string) {
  const [review] = await tx<
    { base_revision: number; clarifications: string[]; id: string; intent: string; patch: ReviewPatch | null; state: string }[]
  >`
    select id, base_revision, intent, patch, clarifications, state from app.request_reviews
    where id = ${reviewId} and request_id = ${requestId}
    for update
  `;

  if (!review) throw new CommandError("forbidden");
  // A superseded, applied or dismissed review is stale for this decision.
  if (review.state !== "pending") throw new CommandError("stale_revision");
  return review;
}

// **Apply these details**: at the expected revision, a pending review made at
// that revision, with no clarification left, whose times still leave a time in the
// future and fit the duration once the lock is held. A rejection preserves the
// pending review and the request; an exact retry returns the saved decision.
export function applyReviewCommand(options: ContactOptions): CommandDefinition<z.infer<typeof reviewInput>, AppliedReview> {
  return {
    input: reviewInput,
    operation: APPLY_REVIEW_OPERATION,
    async run(tx, context) {
      const request = await lockRequester(tx, context);
      await refuseGroupRequest(tx, request.id);
      assertRevision(request.revision, context.expectedRevision);

      const review = await lockPendingReview(tx, request.id, context.input.reviewId);

      if (review.base_revision !== request.revision) throw new CommandError("stale_revision");
      if (!review.patch || review.clarifications.length > 0) throw new CommandError("invalid_input");
      if (request.state === "awaiting_host_approval") throw new CommandError("invalid_input");

      const problem =
        checkTimes(request.details, review.patch, await clock(tx)) ?? draftContactProblem(request, review.patch) ?? contactProblem(review.patch);

      if (problem) throw new CommandError("invalid_input");

      const decision = await writeDetails(tx, request, review.patch, options);
      await tx`update app.request_reviews set state = 'applied', resolved_at = now() where id = ${review.id}`;
      return { ...decision, findTimes: readyForTimes(decision.state, applyPatch(request.details, review.patch)) };
    },
  };
}

// **Dismiss**: records the pending review as rejected; nothing else changes.
export const dismissReviewCommand: CommandDefinition<z.infer<typeof reviewInput>, ReviewDecision> = {
  input: reviewInput,
  operation: DISMISS_REVIEW_OPERATION,
  async run(tx, context) {
    const request = await lockRequester(tx, context);
    assertRevision(request.revision, context.expectedRevision);

    const review = await lockPendingReview(tx, request.id, context.input.reviewId);
    await tx`update app.request_reviews set state = 'rejected', resolved_at = now() where id = ${review.id}`;
    return { revision: request.revision, state: request.state };
  },
};

// ---------------------------------------------------------------------------
// request.update_details

const updateDetailsInput = z.object({ details: localPatchSchema }).strict();

// **Save details** on the meeting details card: the same validation as a review,
// applied at once. Its times are in the request's timezone. A meeting
// link typed here is the requester's own entry and is not conversation input.
export function updateDetailsCommand(options: ContactOptions): CommandDefinition<z.infer<typeof updateDetailsInput>, ReviewDecision> {
  return {
    input: updateDetailsInput,
    operation: UPDATE_DETAILS_OPERATION,
    async run(tx, context) {
      const request = await lockRequester(tx, context);
      await refuseGroupRequest(tx, request.id);
      assertRevision(request.revision, context.expectedRevision);

      if (request.state === "awaiting_host_approval") throw new CommandError("invalid_input");

      const patch = storedPatch(context.input.details);
      if (!hasPatchFields(patch)) throw new CommandError("invalid_input");

      const problem = checkTimes(request.details, patch, await clock(tx)) ?? draftContactProblem(request, patch) ?? contactProblem(patch);
      if (problem) throw new CommandError("invalid_input");

      // Superseded: a pending review was made against the revision this changes.
      await tx`
        update app.request_reviews set state = 'superseded', resolved_at = now()
        where request_id = ${request.id} and state = 'pending'
      `;
      return writeDetails(tx, request, patch, options);
    },
  };
}
