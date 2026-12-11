// The host's email meetings in /app (host-email-cc task 5.3; host-email-delegation:
// email meetings in /app). Browser-safe: attendee display names and times, never
// a participant address.

export const EMAIL_MEETING_STATES = ["offering", "awaiting_host", "booking", "booked", "stopped", "expired", "cancelled"] as const;
export type EmailMeetingState = (typeof EMAIL_MEETING_STATES)[number];

export type EmailMeetingItem = {
  readonly id: string;
  readonly attendees: readonly string[];
  readonly subject: string | null;
  readonly state: EmailMeetingState;
  readonly timezone: string;
  // The time everyone agreed to, while it waits for the host.
  readonly settled: { readonly start: string; readonly end: string } | null;
  readonly booked: { readonly start: string; readonly end: string } | null;
  readonly createdAt: string;
};

export const EMAIL_MEETING_ACTIONS = ["settle", "cancel"] as const;
export type EmailMeetingAction = (typeof EMAIL_MEETING_ACTIONS)[number];

export const EMAIL_MEETING_STATE_LABELS: Readonly<Record<EmailMeetingState, string>> = {
  awaiting_host: "Waiting for you",
  booked: "Booked",
  booking: "Booking in progress",
  cancelled: "Cancelled",
  expired: "Expired",
  offering: "Finding a time",
  stopped: "Stopped",
};

// Name this time: a meeting whose attendees all agreed and that waits for the host.
export const canNameTime = (item: Pick<EmailMeetingItem, "state" | "settled">) => item.state === "awaiting_host" && item.settled !== null;
// Cancel: any meeting not already ended or mid-booking.
export const canCancel = (item: Pick<EmailMeetingItem, "state" | "booked">) =>
  item.state === "offering" || item.state === "awaiting_host" || item.state === "booked" || (item.state === "stopped" && item.booked !== null);
