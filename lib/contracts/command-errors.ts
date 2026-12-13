// Stable, audience-safe error categories every interface shows for a failed
// command. Messages are fixed per category, so no error detail, secret, private
// calendar content or foreign resource existence can reach a caller.
export const COMMAND_ERROR_MESSAGES = {
  unauthenticated: "Sign in to continue.",
  forbidden: "You do not have access to this.",
  invalid_input: "The request is not valid.",
  stale_revision: "This changed since you last saw it. Refresh and try again.",
  retry_conflict: "This retry key was already used for a different request.",
  unavailable_configuration: "This is not available yet because the service is not fully configured.",
  // A request command after the request closed (withdrawn, expired or decided);
  // the caller reads the current status instead.
  request_closed: "This request is closed.",
  // A guest in a draft request asked for something that needs their name and
  // email first (candidate times, choosing one, agreeing); the identity card
  // in the thread collects them.
  identity_required: "Give your name and email first, with or without Google.",
  // A withdrawal, decline or change after a booking's dispatch may have begun:
  // the event may exist, so nothing is undone and the outcome follows
  // (host-review-and-booking design 11).
  booking_pending: "Booking is already in progress. Its outcome will show here.",
  // A temporary bound, such as request creation per source address.
  rate_limited: "This is temporarily limited. Try again later.",
  internal: "Something went wrong. Try again later.",
} as const;

export type CommandErrorCategory = keyof typeof COMMAND_ERROR_MESSAGES;

// A fixed, audience-safe refinement of a category, for a failure the caller can
// act on differently: the booking destination can no longer take events, so the
// host must choose a writable one; a newer proposal version replaced the one
// named; a proposed or reviewed time has already started; a cancellation named
// a request with no booked meeting; an approval of a proposal of several times
// named none of them, or the one it named is no longer free on the host's
// calendar (multiple-candidate-times). A group participant who is done can no
// longer change their answers; the unavailable times they were shown changed
// before they confirmed them; a participant connects Calendar before anything
// else; a group's terms are the host's and nobody picks a time in it; an
// address that already has an open participation in a group cannot take
// another seat (group-scheduling). A painted answer changes only from the
// device that sent it, a room meeting takes a bounded number of them, a
// painted name is a plain name, a painted answer's typed address is an email
// address (design 20), a browser that answered with Google paints no
// second answer, an answer changes at most every few seconds, and a write that
// cannot have the meeting's lock at once is refused as busy
// (group-chat-scheduling design 4).
export const COMMAND_ERROR_REASONS = [
  "destination_not_writable",
  "awaiting_guest_change_decision",
  "proposal_superseded",
  "start_passed",
  "not_booked",
  "time_choice_required",
  "time_unavailable",
  "group_participant_done",
  "group_review_changed",
  "calendar_required",
  "group_terms_fixed",
  "group_already_joined",
  "painted_answer_not_yours",
  "painted_answers_full",
  "painted_name_invalid",
  "painted_email_invalid",
  "answered_with_google",
  "answer_changed_recently",
  "answer_busy",
] as const;
export type CommandErrorReason = (typeof COMMAND_ERROR_REASONS)[number];

export type CommandFailure = {
  readonly category: CommandErrorCategory;
  readonly correlationId: string;
  readonly message: string;
  readonly reason?: CommandErrorReason;
};
