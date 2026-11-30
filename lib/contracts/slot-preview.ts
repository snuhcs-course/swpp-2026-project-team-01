import type { MeetingMode, TravelMode, Weekday } from "./setup";

// The chat onboarding's shapes shared by the setup service, the fixed texts and
// the slot image (host-onboarding-in-chat design 3 and 5).

// A local time range on one day, HH:MM in the host's timezone; end "24:00" is midnight.
export type LocalRange = { readonly start: string; readonly end: string };

// The hours suggestion the hours question states (design 3).
export type HoursSuggestion = {
  readonly weekdays: LocalRange;
  readonly weekend: readonly (LocalRange & { readonly weekday: "saturday" | "sunday" })[];
  readonly source: "inferred" | "starter_default";
  readonly sampleSize: number;
};

export type SlotPreviewDay = {
  readonly date: string;
  readonly weekday: Weekday;
  readonly open: readonly LocalRange[];
};

export type RecommendedSlot = {
  readonly date: string;
  readonly start: string;
  readonly end: string;
  readonly reason: "room_around" | "another_day" | "available" | "coffee_chat_pattern" | "meeting_pattern";
};

// Next week's open slots for one settings review, as the image and its summary show them (design 5).
export type SlotPreview = {
  readonly week?: "this_week" | "next_week";
  readonly fallbackFromThisWeek?: boolean;
  readonly informational?: boolean;
  readonly timezone: string;
  // The Monday the week starts on, YYYY-MM-DD.
  readonly weekStart: string;
  // The hours the grid spans.
  readonly grid: LocalRange;
  // Monday to Sunday.
  readonly days: readonly SlotPreviewDay[];
  // Up to three feasible meeting-length starts, spread across days.
  readonly recommended?: readonly RecommendedSlot[];
  // The place the host stated, as one display string, or null when online only.
  readonly place: string | null;
  readonly meetingMode: MeetingMode;
  readonly travelMode: TravelMode | null;
  readonly durationMinutes: number;
  readonly reviewRef: string;
  // True when these are the host's saved settings (guests already book these
  // times), so the caption shows them instead of asking whether to open them.
  readonly saved?: boolean;
  // A host's open times for another host's group meeting (group-scheduling):
  // days outside the group's range show nothing, and the caption asks whether
  // to send them to the group's host.
  readonly group?: true;
};
