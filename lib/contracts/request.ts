import { z } from "zod";
import { clockSchema, type MeetingMode, WEEKDAYS } from "./setup";

// The meeting request contract shared by the request domain, the requester
// tools, the /api/requests routes and the booking page cards. It mirrors
// app.requests, app.request_reviews, app.proposals, app.agreements and
// app.evaluations; the requester projections carry only what the requester
// audience may see (no rule, buffer, travel estimate or event detail).

// Every state app.requests admits. Phase 3 reaches draft, gathering,
// negotiating, awaiting_host_approval, withdrawn and expired; booking, booked
// and declined arrive with host approval. A draft (design decision 2, D13) is
// the guest's conversation before they give a name and email: invisible to the
// host, deleted 24 hours after creation unless the guest is identified.
export const REQUEST_STATES = [
  "draft",
  "gathering",
  "negotiating",
  "awaiting_host_approval",
  "booking",
  "booked",
  "declined",
  "withdrawn",
  "expired",
  // A booked meeting either side cancelled before it started (post-booking-changes).
  "cancelled",
] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

// The states withdrawal and expiry can close. A draft is not among them: it is
// deleted, never closed.
export const ACTIONABLE_REQUEST_STATES = ["gathering", "negotiating", "awaiting_host_approval"] as const;
export type ActionableRequestState = (typeof ACTIONABLE_REQUEST_STATES)[number];

// The states that set closed_at.
export const CLOSED_REQUEST_STATES = ["booked", "declined", "withdrawn", "expired", "cancelled"] as const;
export type ClosedRequestState = (typeof CLOSED_REQUEST_STATES)[number];

export function isActionableRequestState(state: RequestState): state is ActionableRequestState {
  return (ACTIONABLE_REQUEST_STATES as readonly string[]).includes(state);
}

// Hosts never see a draft: every host projection, list and count filters it out.
export function isHostVisibleRequestState(state: RequestState) {
  return state !== "draft";
}

export function isClosedRequestState(state: RequestState): state is ClosedRequestState {
  return (CLOSED_REQUEST_STATES as readonly string[]).includes(state);
}

export const REQUEST_LANGUAGES = ["en", "ko"] as const;
export type RequestLanguage = (typeof REQUEST_LANGUAGES)[number];

// The requester's own travel mode for in-person requests: Google Routes DRIVE,
// TRANSIT and WALK. Unlike the host's, it has no per-trip choice.
export const REQUESTER_TRAVEL_MODES = ["driving", "transit", "walking"] as const;
export type RequesterTravelMode = (typeof REQUESTER_TRAVEL_MODES)[number];

// Guests are never asked how they travel (guest-travel-default): their own
// trips use public transit unless they named a mode themselves.
export const DEFAULT_REQUESTER_TRAVEL_MODE: RequesterTravelMode = "transit";

// How an online meeting gets its link (design decision 11): a Meet conference
// created with the event, or an https: URL the requester supplied.
export const LINK_PLAN_KINDS = ["google_meet", "requester_link"] as const;
export type LinkPlanKind = (typeof LINK_PLAN_KINDS)[number];

export type LinkPlan = { readonly kind: "google_meet" } | { readonly kind: "requester_link"; readonly url: string };

// The authored clarification questions (design decision 12); app.request_reviews
// admits exactly these categories.
export const CLARIFICATION_CATEGORIES = [
  "missing_date",
  "missing_time",
  "missing_timezone",
  "ambiguous_local_time",
  "missing_duration",
  "missing_mode",
  "missing_location",
  "unclear_location",
  "missing_purpose",
] as const;
export type ClarificationCategory = (typeof CLARIFICATION_CATEGORIES)[number];

export function isClarificationCategory(value: string): value is ClarificationCategory {
  return (CLARIFICATION_CATEGORIES as readonly string[]).includes(value);
}

// One requested availability window, as ISO 8601 instants.
export type RequestWindow = {
  readonly start: string;
  readonly end: string;
};

// One statement about when the meeting may happen, in the requester's own
// timezone. Its fields all hold at once: the local dates from..to (inclusive),
// the weekdays, and the clock range start..end (an end at or before the start
// is on the next day; a missing start is the start of the day, a missing end
// its end). Leaving a field out leaves that part open. The effect says what the
// times it describes do:
// - only: the search looks only at times some `only` statement describes;
// - prefer and avoid: order the times found, and never remove one;
// - exclude: the search never offers them.
// Without any `only` statement the search covers the next two weeks. The
// engine turns statements into times (time-rules.ts); nobody else counts dates.
export const TIME_RULE_EFFECTS = ["only", "prefer", "avoid", "exclude"] as const;
export type TimeRuleEffect = (typeof TIME_RULE_EFFECTS)[number];

// The longest from..to span of one statement, in days.
export const TIME_RULE_MAX_DAYS = 62;

const localDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date.")
  .refine((date) => new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date, "Use a date that exists.");

export const timeRuleSchema = z
  .object({
    effect: z.enum(TIME_RULE_EFFECTS),
    from: localDateSchema.optional(),
    to: localDateSchema.optional(),
    weekdays: z.array(z.enum(WEEKDAYS)).min(1).max(7).optional(),
    start: clockSchema.optional(),
    end: clockSchema.optional(),
  })
  .strict()
  .refine((rule) => rule.from !== undefined || rule.to !== undefined || rule.weekdays !== undefined || rule.start !== undefined || rule.end !== undefined, {
    message: "Say which dates, weekdays or clock times the statement is about.",
  })
  .refine((rule) => !rule.from || !rule.to || rule.from <= rule.to, { message: "from is after to." })
  .refine((rule) => !rule.from || !rule.to || Date.parse(rule.to) - Date.parse(rule.from) <= TIME_RULE_MAX_DAYS * 86_400_000, {
    message: `A statement spans at most ${TIME_RULE_MAX_DAYS} days.`,
  })
  .refine((rule) => rule.start === undefined || rule.start !== rule.end, { message: "start and end are the same time." });

export type TimeRule = z.infer<typeof timeRuleSchema>;

export const timeRulesSchema = z.array(timeRuleSchema).max(31);

const EFFECT_WORDS: Record<"en" | "ko", Record<TimeRuleEffect, string>> = {
  en: { avoid: "Rather not", exclude: "Not", only: "Only", prefer: "Preferably" },
  ko: { avoid: "가급적 피함", exclude: "제외", only: "가능", prefer: "선호" },
};
const KO_WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];

// One statement in words, such as "Only Tue 2026-12-01 to Sat 2026-12-05, from
// 15:00": the same text for the cards, the host and the model. Each date shows
// its weekday. Without the effect it reads as the times alone.
export function timeRuleText(rule: TimeRule, options: { readonly language?: "en" | "ko"; readonly effect?: boolean } = {}) {
  const ko = options.language === "ko";
  const weekday = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const short = (index: number) => (ko ? KO_WEEKDAYS[index]! : WEEKDAYS[index]!.slice(0, 1).toUpperCase() + WEEKDAYS[index]!.slice(1, 3));
  const day = (date: string) => (ko ? `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일(${short(weekday(date))})` : `${short(weekday(date))} ${date}`);
  const parts: string[] = [];
  if (rule.from && rule.to) parts.push(rule.from === rule.to ? day(rule.from) : `${day(rule.from)}${ko ? "~" : " to "}${day(rule.to)}`);
  else if (rule.from) parts.push(ko ? `${day(rule.from)}부터` : `from ${day(rule.from)}`);
  else if (rule.to) parts.push(ko ? `${day(rule.to)}까지` : `until ${day(rule.to)}`);
  if (rule.weekdays) parts.push(rule.weekdays.map((name) => short(WEEKDAYS.indexOf(name))).join(ko ? "·" : ", "));
  if (rule.start && rule.end) parts.push(`${rule.start}–${rule.end}${rule.end <= rule.start ? (ko ? " (다음 날)" : " (next day)") : ""}`);
  else if (rule.start) parts.push(ko ? `${rule.start} 이후` : `from ${rule.start}`);
  else if (rule.end) parts.push(ko ? `${rule.end} 이전` : `until ${rule.end}`);
  const text = parts.join(ko ? " " : ", ");
  if (options.effect === false) return text;
  return ko ? `${text} ${EFFECT_WORDS.ko[rule.effect]}` : `${EFFECT_WORDS.en[rule.effect]} ${text}`;
}

// app.requests.details. Unknown values are null until the requester states them.
export type RequestDetails = {
  // An explicit, request-scoped choice; messaging bindings are ended when set.
  readonly notificationPreference?: "email_only";
  readonly purpose: string | null;
  readonly durationMinutes: number | null;
  readonly mode: MeetingMode | null;
  // The meeting place for an in-person request.
  readonly location: string | null;
  // The link plan for an online request.
  readonly linkPlan: LinkPlan | null;
  // When the meeting may happen, as the requester stated it (TimeRule).
  readonly times: readonly TimeRule[];
  // The requester's IANA zone, the one the times are stated in.
  readonly timezone: string;
  readonly language: RequestLanguage;
  readonly travelMode: RequesterTravelMode | null;
  // Times left out of every search (guest-flow-completion U17): the time a host
  // declined and the days they named as no longer working when declining,
  // carried to a revised request. Never a reason.
  readonly excludedTimes?: readonly RequestWindow[];
};

// The fields a review, the meeting details card or request.update_details may
// set. Each omitted key leaves the field unchanged. contactName and contactEmail
// are an explicit contact correction: an empty string is an explicit empty edit,
// kept exactly for protected review and refused when applied.
export type ReviewPatch = Partial<
  Pick<RequestDetails, "purpose" | "durationMinutes" | "mode" | "location" | "linkPlan" | "times" | "travelMode" | "timezone">
> & {
  readonly contactName?: string;
  readonly contactEmail?: string;
};

// What the extraction declared (app.request_reviews.intent).
export const REVIEW_INTENTS = ["details", "availability", "question", "unknown"] as const;
export type ReviewIntent = (typeof REVIEW_INTENTS)[number];

export const REVIEW_STATES = ["pending", "applied", "superseded", "rejected"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export const EVALUATION_STATES = ["pending", "completed", "incomplete", "failed"] as const;
export type EvaluationState = (typeof EVALUATION_STATES)[number];

// One candidate as the requester sees it: instants, display times, duration, mode
// and location plan only. unresolvedRequesterLeg marks a requester trip the
// service could not estimate, which the card offers a requester allowance for.
export type RequesterCandidate = {
  readonly id: string;
  readonly start: string;
  readonly end: string;
  readonly displayTimezone: string;
  readonly durationMinutes: number;
  readonly mode: Exclude<MeetingMode, "either">;
  readonly location: string | null;
  readonly linkPlan: LinkPlan | null;
  readonly unresolvedRequesterLeg: "inbound" | "outbound" | null;
  // For a guest who is a host and uses their host settings: sentences about
  // their own usual hours and weekly limit (#60). Never shown to the host.
  readonly notes?: readonly string[];
};

// app.evaluations.requester_projection.
export type RequesterEvaluation = {
  readonly id: string;
  readonly state: EvaluationState;
  readonly candidates: readonly RequesterCandidate[];
};

// The most candidate times a guest can agree to in one proposal
// (multiple-candidate-times, #146): the host then picks one, and that time is
// booked.
export const MAX_PROPOSAL_TIMES = 3;

// One of the times a proposal offers. A proposal of one time has none of these;
// a proposal of several lists each, earliest first, and its top-level time,
// mode, place and link plan are those of the first.
export type ProposalTime = {
  readonly candidateId: string;
  readonly start: string;
  readonly end: string;
  readonly mode: Exclude<MeetingMode, "either">;
  readonly location: string | null;
  readonly linkPlan: LinkPlan | null;
};

// One immutable proposal version as the requester sees it.
export type RequesterProposal = {
  readonly version: number;
  readonly start: string;
  readonly end: string;
  readonly displayTimezones: readonly string[];
  readonly durationMinutes: number;
  readonly participants: readonly { readonly name: string; readonly role: "host" | "requester" }[];
  readonly mode: Exclude<MeetingMode, "either">;
  readonly location: string | null;
  readonly linkPlan: LinkPlan | null;
  // Two or three times the guest agreed to at once, of which the host books
  // one (multiple-candidate-times). Absent for a proposal of one time.
  readonly times?: readonly ProposalTime[];
  // The proposal of several times this one-time version narrowed, when the
  // host picked one of its times: its version and the picked time's 1-based
  // number. The guest agreed to this time as one of those.
  readonly pickedFrom?: { readonly version: number; readonly option: number };
};

// The times a proposal offers: its listed times, or its one time.
export function proposalTimes(proposal: Pick<RequesterProposal, "start" | "end" | "mode" | "location" | "linkPlan" | "times">): readonly Omit<ProposalTime, "candidateId">[] {
  return proposal.times && proposal.times.length > 1
    ? proposal.times
    : [{ end: proposal.end, linkPlan: proposal.linkPlan, location: proposal.location, mode: proposal.mode, start: proposal.start }];
}

export type RequesterAgreement = {
  readonly proposalVersion: number;
  readonly agreedAt: string;
};

// The first line of a revised request's opening summary (guest-flow-completion
// design 5), which the guest thread shows as a quiet note.
export const REVISED_SUMMARY_PREFIX = "Earlier request summary, written by Find Me a Time";
