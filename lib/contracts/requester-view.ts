import type { GroupParticipantView } from "./group-meeting";
import type { BookingStatusView } from "./booking";
import type { RequesterEvaluationView } from "./feasibility";
import type { MeetingMode } from "./setup";
import type {
  ClarificationCategory,
  RequestDetails,
  RequesterAgreement,
  RequesterProposal,
  RequestState,
  ReviewIntent,
  ReviewPatch,
} from "./request";

// What GET /api/requests/{bookingId}/state returns to the guest thread on the
// booking page, and what its cards read. It is the requester projection: their
// own details and contact, connection state and status, and the meeting the
// host offers (guest-flow-completion U9); nothing else from the host's
// settings, and nothing from their calendar or private discussion.

export type RequesterReviewView = {
  readonly id: string;
  readonly baseRevision: number;
  readonly intent: ReviewIntent;
  // The fields the review would set; null for question and unknown.
  readonly patch: ReviewPatch | null;
  readonly clarifications: readonly ClarificationCategory[];
  // The authored question for each clarification, in the request's language.
  readonly questions: readonly string[];
};

export type RequesterConfirmationView = {
  readonly confirmed: boolean;
  readonly delivery: "queued" | "sent" | "rejected" | "uncertain" | "suppressed" | null;
  readonly retryAt: string | null;
};

export type RequesterConnectionView = {
  readonly identity: boolean;
  readonly calendar: boolean;
  readonly calendarIds: readonly string[];
  readonly canUseGoogleEmail: boolean;
};

export type HostMeetingView = {
  readonly durationMinutes: number;
  readonly meetingMode: MeetingMode;
  readonly venue: string | null;
};

export type RequesterConversationView = {
  readonly generation: number | null;
  readonly state: "none" | "active" | "failed";
  readonly pendingInputs: number;
};

// One card in the guest thread (design decision 12, D13). Every card sits
// inside the thread, anchored at `at`, the moment the conversation called for
// it (the tool result, the gated answer or the action that raised it), and
// stays in the history. At most one card is open: the current next step's
// (DESIGN.md: one thing to think about at once). Every other one is a one-line
// receipt: answered (what was offered and chosen), waiting (called for, not
// yet the current step) or superseded by a newer card of its kind (marked out
// of date). A status card is a line, never an open card.
// A group participant's request (group-scheduling design 3) has no meeting,
// times or proposal cards: after Calendar come group_question (Thyme's one
// question, answered in conversation), group_review (the unavailable times to
// confirm) and group_done (with the optional messenger link).
export const THREAD_CARD_KINDS = [
  "identity",
  "review",
  "host_profile",
  "status",
  "calendar",
  "meeting",
  "times",
  "proposal",
  "group_question",
  "group_review",
  "group_done",
] as const;
export type ThreadCardKind = (typeof THREAD_CARD_KINDS)[number];

export type ThreadCard = {
  readonly id: string;
  readonly kind: ThreadCardKind;
  readonly at: string;
  readonly status: "open" | "answered" | "waiting" | "superseded";
  // For a receipt: what was chosen, as text and, for a time, its instants.
  readonly receipt?: { readonly text: string; readonly start?: string; readonly end?: string; readonly patch?: ReviewPatch };
};

export type OpenRequesterView = {
  readonly open: true;
  readonly request: {
    readonly state: RequestState;
    readonly revision: number;
    readonly expiresAt: string;
    readonly details: Partial<RequestDetails>;
  };
  readonly host: { readonly displayName: string; readonly handle: string | null };
  // The meeting the host offers, as the page's fixed question names it (U13):
  // its length, the modes it allows and, for in person, the host's venue when
  // they named one.
  readonly meeting: HostMeetingView;
  // Null while the request is a draft: the guest has not given a name and email.
  readonly contact: { readonly name: string; readonly email: string; readonly confirmed: boolean } | null;
  readonly confirmation: RequesterConfirmationView | null;
  readonly connection: RequesterConnectionView;
  // Set when the guest's Google account belongs to another active host
  // (guest-flow-completion design 6): the items offered, the ones in use, and
  // whether the guest has decided.
  readonly hostProfile: RequesterHostProfileView | null;
  readonly pendingReview: RequesterReviewView | null;
  readonly conversation: RequesterConversationView;
  // Whether the fixed steps have handed the guest over to Thyme
  // (guest-flow-completion U9): the Calendar step was settled, the request has
  // a purpose, or the guest has written in this conversation. It stays true
  // when the Calendar step reopens later (#373), so the composer locks only
  // before the first handover.
  readonly handedOver: boolean;
  // Whether the request began as a public-page intake whose transcript the page shows.
  readonly hasIntakeTranscript: boolean;
  // The latest evaluation at the request's current revision (pending included),
  // or null when there is none, as the candidate times card shows it.
  readonly evaluation: RequesterEvaluationView | null;
  // The current proposal version while it still rests on the current
  // evaluation, with the agreement to it once given.
  readonly proposal: RequesterProposal | null;
  readonly agreement: RequesterAgreement | null;
  // Populated by the agreement email flow (#178) only after delivery is
  // confirmed. The waiting card must not infer a sent email from agreement.
  readonly agreementEmailSentTo?: string | null;
  // Who moved an agreed request back to choosing a time (#321): the host by
  // sharing a change after the latest agreement, or the requester with Change
  // (guest-flow-completion D10). Null while nothing reopened it.
  readonly waitingForGuestChange?: boolean;
  readonly reopenedBy?: "host" | "requester" | null;
  // Restoring an edit requires a saved baseline or an unchanged legacy opening.
  readonly canCancelChanges?: boolean;
  // The thread's cards in order.
  readonly thread: readonly ThreadCard[];
  // The booking once the host approved: in progress, failed, or confirmed with
  // its receipt (host-review-and-booking design 10).
  readonly booking: BookingStatusView | null;
  // A group meeting's participant (group-scheduling); null for any other request.
  readonly group: GroupParticipantView | null;
};

// A closed request with an unexpired link: only its final status and, once
// booked, the confirmed receipt in the requester's timezone.
export type ClosedRequesterView = {
  readonly open: false;
  // The revision a booked meeting's cancellation is made at (post-booking-changes).
  readonly request: { readonly state: RequestState; readonly revision?: number };
  readonly host: { readonly displayName: string; readonly handle: string | null };
  readonly booking: BookingStatusView | null;
  readonly timezone: string;
  // A booked meeting's conversation, which stays open to the guest on the web
  // so they can ask about, cancel or change it (post-booking-changes, #329).
  readonly conversation?: RequesterConversationView;
  // A group's participant whose group closed before they were done.
  readonly groupFull?: boolean;
};

export type RequesterView = OpenRequesterView | ClosedRequesterView;

// The host settings a guest who is a host may use for one request (design 6):
// busy time from their host calendars, and their timezone and travel mode as a
// review. iMessage and Preferences items are host-side issues.
export const HOST_PROFILE_ITEMS = ["calendars", "details"] as const;
export type HostProfileItem = (typeof HOST_PROFILE_ITEMS)[number];

export type RequesterHostProfileView = {
  readonly offered: readonly HostProfileItem[];
  readonly items: readonly HostProfileItem[];
  readonly decided: boolean;
  // The request's notices and replies in the guest-host's own linked host
  // conversation (#61): offered while the account has one; on while this
  // request is bound to it.
  readonly messenger: { readonly offered: boolean; readonly on: boolean };
};

// The commands the booking page posts to /api/requests/{bookingId}/commands, as
// { operation, input, expectedRevision, retryKey }, registered in
// lib/server/requester-routes.ts.
export const REQUESTER_OPERATIONS = [
  "request.identify",
  "request.identify_account",
  "request.apply_review",
  "request.dismiss_review",
  "request.update_details",
  "request.evaluate",
  "request.allow_trip",
  "request.choose_candidate",
  "request.agree",
  "request.withdraw",
  "contact.resend_confirmation",
  "contact.change_email",
  "contact.use_google_email",
  "calendar.disconnect",
  "calendar.select",
  "request.set_manual_availability",
  "request.host_profile.decide",
  "booking.check",
  "booking.cancel",
  "booking.change",
  "request.group.answer",
  "request.group.confirm",
] as const;
export type RequesterOperation = (typeof REQUESTER_OPERATIONS)[number];
