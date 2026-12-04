// The group meeting contract shared by the server and the booking page
// (group-scheduling). A participant request carries the group's terms in its
// details like any request; these are what only a group adds.

// The expiry a collecting group's participant requests and booking links
// carry, so neither expires while the group is open (D14). The close sets both
// again.
export const GROUP_OPEN_EXPIRY = new Date("9999-12-31T00:00:00.000Z");

// The participant's steps after identity and Calendar (design 3).
export const GROUP_STEPS = ["question", "review", "done"] as const;
export type GroupStep = (typeof GROUP_STEPS)[number];

// One unavailable time on the participant's review: from their calendar or
// what they said. An all-day time has local dates, end exclusive; a timed one
// has instants. The place is never shown to anyone else.
export type GroupUnavailableTime = {
  readonly source: "calendar" | "stated";
  readonly start: string;
  readonly end: string;
  readonly allDay: boolean;
};

export type GroupReview = {
  readonly times: readonly GroupUnavailableTime[];
  // A hash of the listed times; confirming names it, so what is stored is
  // what was shown (D11).
  readonly fingerprint: string;
};

// What the participant's page knows of the group.
export type GroupParticipantView = {
  readonly purpose: string;
  readonly durationMinutes: number;
  readonly rangeStart: string;
  readonly rangeEnd: string;
  readonly step: GroupStep | null;
  // The group stopped admitting before this participant was done.
  readonly full: boolean;
};

// ---------------------------------------------------------------------------
// A room meeting's link (group-chat-scheduling design 4): a group meeting
// started from a KakaoTalk group, bound to its room.

// What the link's page says about the meeting.
export type RoomMeetingTerms = {
  readonly purpose: string;
  // Null for a meeting with no host (group-chat-scheduling design 12).
  readonly hostName: string | null;
  readonly durationMinutes: number;
  // Local dates in the meeting's time zone, both included.
  readonly rangeStart: string;
  readonly rangeEnd: string;
  readonly timezone: string;
  readonly language: "en" | "ko";
  // Whether the account still posts about the meeting in its room: false once
  // the room was detached by a stop or a /kickout, when nothing is posted
  // there and the page must not say to wait for it (design 19).
  readonly roomPosts: boolean;
};

// The done count: every done participant, painted answers included, against
// the set number; open while the link still admits answers. Never who.
export type RoomProgress = {
  readonly done: number;
  readonly participants: number;
  readonly open: boolean;
};

// A Google member's answer on their own link. Before they send, busy is what
// their chosen calendars show now, with the fingerprint sending names, and
// events holds the same times one event at a time, so the member can mark a
// single event as a time they can make. While their browser holds the titles
// cookie their Google return set (as long as the marker, until they sign out of the browser), named is true and each event
// carries the titles of the events it stands for, so they can tell which
// event a block is; without it, no title is read or sent. The titles go to
// this member's own page alone and are never stored. Once done, busy is what
// they sent, events is empty, and their calendar is not read again (D11).
export type RoomAnswerView = {
  readonly progress: RoomProgress;
  readonly done: boolean;
  // read: busy holds the calendar's busy times; missing: no Calendar grant,
  // so Calendar is asked for again; unavailable: it could not be read now.
  readonly calendar: "read" | "missing" | "unavailable";
  readonly busy: readonly { readonly start: string; readonly end: string }[];
  readonly events: readonly RoomCalendarEvent[];
  // Whether events carry their titles.
  readonly named: boolean;
  // The extra times they painted as ones they cannot make.
  readonly unavailable: readonly { readonly start: string; readonly end: string }[];
  readonly fingerprint: string | null;
  // Before the first send, the member's calendar list with the events of each
  // calendar on it (2026-12-02), so a tick redraws the grid on the page at
  // once while the choice is saved behind it; null when the list could not be
  // read, and after the send. events, busy and fingerprint stay the saved
  // choice's, read from the ticked calendars alone as the send reads them.
  readonly calendars: readonly RoomCalendar[] | null;
};

// One calendar on a Google member's list, as their own grid offers it: its
// events in the range, shaped as RoomAnswerView.events (titles only on a named
// view), when it was read (state "read"); otherwise events is null and state
// says why: it could not be read ("failed"), it was not read in time
// ("late"), or it was past the calendars one view reads ("skipped"). An
// unticked calendar that is late or skipped is read once ticked. listed is
// false for a ticked calendar no longer on the member's Google list, so it can
// still be unticked; its summary is then empty.
export type RoomCalendar = {
  readonly id: string;
  readonly summary: string;
  readonly primary: boolean;
  readonly selected: boolean;
  readonly listed: boolean;
  readonly state: "read" | "failed" | "late" | "skipped";
  readonly events: readonly RoomCalendarEvent[] | null;
};

// The most calendars a member may tick (calendar.select's own limit), which is
// also the most one view reads.
export const ROOM_CALENDAR_LIMIT = 20;

// One block of a Google member's calendar on their grid: the events with this
// start and end. On a named view it also carries their titles (deduplicated,
// at most ROOM_EVENT_TITLE_LIMIT of at most ROOM_EVENT_TITLE_LENGTH graphemes
// each; empty when none has a title) and how many of its events those leave
// unnamed (more: untitled ones and any past the limit); otherwise neither.
export type RoomCalendarEvent = {
  readonly start: string;
  readonly end: string;
  readonly titles?: readonly string[];
  readonly more?: number;
};

export const ROOM_EVENT_TITLE_LIMIT = 5;
export const ROOM_EVENT_TITLE_LENGTH = 100;

/**
 * The events of several calendars as one grid shows them: entries with the
 * same start and end merged, each title once and at most
 * ROOM_EVENT_TITLE_LIMIT, the rest counted in more with the entries' own
 * more; in order of start, then end. The server makes a view's events for its
 * choice this way and the page its grid for a tick, so the two agree.
 */
export function mergeCalendarEvents(lists: readonly (readonly RoomCalendarEvent[])[]): RoomCalendarEvent[] {
  const merged = new Map<string, { start: string; end: string; titles?: string[]; more?: number }>();
  for (const list of lists) {
    for (const event of list) {
      const key = `${event.start}|${event.end}`;
      const entry = merged.get(key);
      if (!entry) {
        merged.set(key, { end: event.end, start: event.start, ...(event.titles ? { more: event.more ?? 0, titles: [...event.titles] } : {}) });
        continue;
      }
      if (!entry.titles || !event.titles) continue;
      let more = (entry.more ?? 0) + (event.more ?? 0);
      for (const title of event.titles) {
        if (entry.titles.includes(title)) continue;
        if (entry.titles.length < ROOM_EVENT_TITLE_LIMIT) entry.titles.push(title);
        else more += 1;
      }
      entry.more = more;
    }
  }
  return [...merged.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || Date.parse(a.end) - Date.parse(b.end));
}

// A painted answer as the device that sent it sees it: the typed name and the
// times painted as ones they can make. No other device or member sees it.
export type RoomPaintedAnswer = {
  readonly answerId: string;
  readonly name: string;
  // The address typed for the meeting's invitation (group-chat-scheduling
  // design 20), only ever given back to the device that holds the answer.
  readonly email: string | null;
  readonly available: readonly { readonly start: string; readonly end: string }[];
};
