import { meetsInPerson, type SetupFieldName } from "@lib/contracts/setup";
import { SETUP_STEP_NAMES } from "@lib/contracts/setup-progress";
import { FIELD_LABELS } from "./format";
import type { SetupState } from "@/lib/setup/client";

// The setup steps, derived from server state on the client: one open card at a
// time, in a fixed order, starting at the first step whose value the host has
// not accepted. Answered steps stay in the conversation as receipts, and Edit on
// a receipt asks that step again at the bottom. Skipping is client-side only; the
// server's rules for what confirmation needs are unchanged.

export const STEP_IDS = [
  "timezone",
  "windows",
  "limit",
  "duration",
  "notes",
  "mode",
  "location",
  "transport",
  "travelBuffer",
  "trips",
  "identity",
  "assistantNotes",
] as const;

export type StepId = (typeof STEP_IDS)[number];
export type StepTarget = StepId | "review";

// The notes for Thyme hold no draft field: they are saved at once to the account
// (host-preference-notes), so the step is answered once they exist.
export const STEP_FIELDS: Readonly<Record<StepId, readonly SetupFieldName[]>> = {
  assistantNotes: [],
  duration: ["durationMinutes", "bufferBeforeMinutes", "bufferAfterMinutes"],
  identity: ["displayName", "handle"],
  limit: ["weeklyLimit", "weeklyLimitCounts"],
  location: ["location"],
  mode: ["meetingMode"],
  notes: ["noteExclusions"],
  timezone: ["timezone"],
  transport: ["travelMode"],
  travelBuffer: ["travelBufferMinutes"],
  trips: ["groupTrips"],
  windows: ["weeklyWindows"],
};

export const STEP_CARD_IDS: Readonly<Record<StepTarget, string>> = {
  assistantNotes: "setup-assistant-notes",
  duration: "setup-duration",
  identity: "setup-identity",
  limit: "setup-limit",
  location: "setup-location",
  mode: "setup-mode",
  notes: "setup-notes",
  review: "setup-review",
  timezone: "setup-timezone",
  transport: "setup-transport",
  travelBuffer: "setup-travel-buffer",
  trips: "setup-trips",
  windows: "setup-windows",
};

type StepState = Pick<SetupState, "analysis" | "assistantNotes" | "fields" | "missingFields">;

// The host's accepted meeting mode, which decides whether the in-person steps exist.
export function acceptedMode(state: Pick<SetupState, "fields" | "webReview">) {
  const proposed = state.fields.meetingMode.proposed;
  return proposed && (proposed.accepted || (state.webReview && proposed.source === "stated")) ? proposed.value : null;
}

// The note-like entries a completed scan found; the step exists only for them.
export function noteEntries(state: Pick<SetupState, "analysis">) {
  return state.analysis?.state === "completed" ? (state.analysis.evidence?.noteLike.entries ?? []) : [];
}

// Whether grouping trips by day can apply: an in-person mode with places, not a
// place decided per meeting (same-day-trips).
export function tripsApply(state: Pick<SetupState, "fields" | "webReview">) {
  return meetsInPerson(acceptedMode(state)) && state.fields.location.proposed?.value?.kind !== "decide_per_meeting";
}

// The steps this host walks through, in order.
export function setupSteps(state: StepState): StepId[] {
  const inPerson = meetsInPerson(acceptedMode(state));
  return STEP_IDS.filter((step) => {
    if (step === "notes") return noteEntries(state).length > 0;
    if (step === "location" || step === "transport" || step === "travelBuffer") return inPerson;
    if (step === "trips") return tripsApply(state);
    return true;
  });
}

// Whether the host has accepted every value of a step. The identity step also
// needs a valid display name and an available handle.
export function stepAccepted(state: StepState, step: StepId) {
  if (step === "assistantNotes") return state.assistantNotes !== null;
  const accepted = STEP_FIELDS[step].every((field) => state.fields[field].proposed?.accepted === true);
  if (step !== "identity") return accepted;
  return accepted && !state.missingFields.includes("handle") && !state.missingFields.includes("displayName");
}

// The first step neither accepted nor skipped, or the review once there is none.
export function firstOpenStep(state: StepState, skipped: ReadonlySet<StepId>): StepTarget {
  return setupSteps(state).find((step) => !skipped.has(step) && !stepAccepted(state, step)) ?? "review";
}

// The review's position: after the last step.
export function stepIndex(steps: readonly StepId[], target: StepTarget) {
  return target === "review" ? steps.length : steps.indexOf(target);
}

// The step that owns a field, for the review's Edit links and missing values.
export function stepForField(field: SetupFieldName): StepId {
  return STEP_IDS.find((step) => STEP_FIELDS[step].includes(field)) ?? "timezone";
}

// A step's name in receipts, the review's missing list and its Edit links.
export const STEP_LABELS: Readonly<Record<StepId, string>> = {
  assistantNotes: "Notes for Thyme",
  duration: "Meeting length",
  identity: "Booking page",
  limit: FIELD_LABELS.weeklyLimit,
  location: SETUP_STEP_NAMES.en.place,
  mode: FIELD_LABELS.meetingMode,
  notes: FIELD_LABELS.noteExclusions,
  timezone: FIELD_LABELS.timezone,
  transport: FIELD_LABELS.travelMode,
  travelBuffer: FIELD_LABELS.travelBufferMinutes,
  trips: FIELD_LABELS.groupTrips,
  // The chat setup's step names where a step is the same (issue #368).
  windows: SETUP_STEP_NAMES.en.hours,
};
