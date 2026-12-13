import type { BookingStatusView } from "./booking";
import type { LinkPlan, RequestState, TimeRule } from "./request";
import type { MeetingMode } from "./setup";

// The host's view of a request (host-review-and-booking design 3): the inbox
// item and the projection behind the request view in /app. It carries the host's
// own private context (the evaluation's basis, exclusions, unresolved trips, the
// weekly-limit hold and the exceptions), which the requester never sees, and no
// booking link.

export type HostRequestItem = {
  readonly sample: boolean;
  readonly requestId: string;
  readonly requesterName: string;
  readonly purpose: string | null;
  readonly state: RequestState;
  readonly proposalStart: string | null;
  // The start of the confirmed booking, which stands while a change is negotiated.
  readonly bookedStart: string | null;
  readonly needsDecision: boolean;
  readonly waitingForGuestChange?: boolean;
  readonly updatedAt: string;
};

export type HostProposal = {
  readonly version: number;
  readonly start: string;
  readonly end: string;
  readonly durationMinutes: number;
  readonly mode: Exclude<MeetingMode, "either">;
  readonly location: string | null;
  readonly linkPlan: LinkPlan | null;
  readonly agreedAt: string | null;
  // The two or three times the guest agreed to at once, earliest first; the
  // host approves one of them by its 1-based number (multiple-candidate-times).
  // Absent for a proposal of one time.
  readonly times?: readonly HostProposalTime[];
  // The version of several times the host picked this one from, and the
  // picked time's number.
  readonly pickedFrom?: { readonly version: number; readonly option: number };
};

export type HostProposalTime = {
  readonly start: string;
  readonly end: string;
  readonly mode: Exclude<MeetingMode, "either">;
  readonly location: string | null;
  readonly linkPlan: LinkPlan | null;
};

export type HostSuggestion = {
  readonly id: string;
  readonly source: "assistant" | "host";
  readonly state: "pending" | "checking" | "shared" | "rejected" | "dismissed" | "superseded";
  readonly changes: {
    readonly start?: string;
    readonly durationMinutes?: number;
    readonly mode?: Exclude<MeetingMode, "either">;
    readonly location?: string;
    readonly linkPlan?: LinkPlan;
  };
  readonly rejectionReason: string | null;
  // The proposal version current when the suggestion was made, and the one
  // sharing it wrote.
  readonly baseProposalVersion: number | null;
  readonly proposalVersion: number | null;
};

export type HostCandidateLeg = {
  readonly direction: "inbound" | "outbound";
  readonly status: "fits" | "too_long" | "unresolved";
  readonly travelMinutes: number | null;
  readonly canAllow: boolean;
};

export type HostCandidate = {
  readonly id: string;
  readonly start: string;
  readonly end: string;
  readonly status: "offered" | "requester_unresolved" | "host_unresolved";
  readonly belowWeeklyLimit: boolean;
  readonly basis: readonly string[];
  readonly hostLegs: readonly HostCandidateLeg[];
};

export type HostEvaluationSummary = {
  readonly id: string;
  readonly state: "pending" | "completed" | "incomplete" | "failed";
  readonly failureCategory: string | null;
  readonly candidates: readonly HostCandidate[];
  readonly exclusions: readonly { readonly start: string; readonly end: string; readonly explanation: string }[];
  // Every offered candidate falls in a week at or above the weekly limit and no
  // waiver applies, so the requester is offered none (D8).
  readonly weeklyLimitHold: boolean;
};

export type HostRequestView = {
  readonly sample: boolean;
  readonly requestId: string;
  readonly state: RequestState;
  readonly revision: number;
  readonly expiresAt: string;
  readonly hostTimezone: string;
  readonly requester: {
    readonly name: string;
    readonly email: string | null;
    readonly emailConfirmed: boolean;
    readonly timezone: string;
    readonly language: "en" | "ko";
  };
  readonly details: {
    readonly purpose: string | null;
    readonly durationMinutes: number | null;
    readonly mode: MeetingMode | null;
    readonly location: string | null;
    readonly linkPlan: LinkPlan | null;
    // When the guest said the meeting may happen, in their timezone.
    readonly times: readonly TimeRule[];
  };
  readonly proposal: HostProposal | null;
  readonly booking: BookingStatusView | null;
  readonly suggestion: HostSuggestion | null;
  readonly evaluation: HostEvaluationSummary | null;
  readonly weeklyLimitWaived: boolean;
  readonly weeklyLimit: number | null;
  readonly needsDecision: boolean;
  readonly waitingForGuestChange?: boolean;
  // The earlier request a revised request follows (guest-flow-completion
  // design 5), by its reference, and how that one ended.
  readonly revisedFrom: { readonly ref: string; readonly outcome: RevisedFromOutcome } | null;
};

// How the earlier request of a revised request ended: the host declined it, it
// expired, or the guest withdrew it (guest-flow-completion U16, #59). A revised
// request follows only these closed states.
export type RevisedFromOutcome = "declined" | "expired" | "withdrawn";

export function revisedFromOutcome(state: RequestState | null): RevisedFromOutcome | null {
  return state === "declined" || state === "expired" || state === "withdrawn" ? state : null;
}

// The line /app shows above a revised request's card.
export function revisedFromText(revisedFrom: { readonly ref: string; readonly outcome: RevisedFromOutcome }): string {
  switch (revisedFrom.outcome) {
    case "declined":
      return `Follows request ${revisedFrom.ref}, which you declined.`;
    case "expired":
      return `Follows request ${revisedFrom.ref}, which expired.`;
    case "withdrawn":
      return `Follows request ${revisedFrom.ref}, which the guest withdrew.`;
  }
}

// The host commands of the request view, each a card action.
export const HOST_REQUEST_OPERATIONS = [
  "tutorial.finish",
  "request.approve",
  "request.decline",
  "request.suggest_changes",
  "request.share_changes",
  "request.dismiss_changes",
  "request.allow_host_trip",
  "request.waive_weekly_limit",
  "request.host_evaluate",
  "booking.check",
  "booking.cancel",
  "booking.change",
] as const;
export type HostRequestOperation = (typeof HOST_REQUEST_OPERATIONS)[number];
