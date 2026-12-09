import { icsDate, icsText, fold } from "./booking-emails";
import { googleMeetLink, roomPurpose } from "./channel-texts";
import { type Database, database } from "./database";
import { readOptions } from "./group-close";
import { groupMeetingUid } from "./group-invitations";
import { findGroupByToken, roomBound } from "./group-meetings";

// GET /g/<token>/calendar/ics: a booked room meeting's calendar file
// (the page at /g/<token>/calendar, which the room links since design 23,
// offers it beside Google Calendar's own add page)
// (group-chat-scheduling design 5 and 6, D15). The room's one confirmation
// links it, so a member who gets no invitation (one who painted their times
// and left no email) can add the meeting to their calendar. It holds what the
// confirmation already says, the purpose, the time and the place or Meet
// link, and no organizer, attendee or email. Only a room meeting that is
// booked has one; anything else is not found, as for any unknown link.
//
// The service also emails its own invitation (design 20,
// group-invitations.ts) to every address of a meeting with no host and to an
// address typed on a painted answer of a hosted one; its calendar part has
// this file's UID, so a calendar that holds both keeps one event.

const HEADERS = { "cache-control": "private, no-store", "referrer-policy": "no-referrer", "x-robots-tag": "noindex" } as const;

type Evidence = { readonly iCalUID?: string | null; readonly joinUrl?: string | null };

export function groupCalendarFile(meeting: {
  readonly id: string;
  readonly purpose: string;
  readonly start: Date;
  readonly end: Date;
  readonly place: string | null;
  readonly joinUrl: string | null;
  readonly uid: string | null;
  readonly stamp: Date;
}) {
  const location = meeting.place ?? meeting.joinUrl;
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//Find Me a Time//Group meeting//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${meeting.uid ?? groupMeetingUid(meeting.id)}`,
    `DTSTAMP:${icsDate(meeting.stamp.toISOString())}`,
    `DTSTART:${icsDate(meeting.start.toISOString())}`,
    `DTEND:${icsDate(meeting.end.toISOString())}`,
    `SUMMARY:${icsText(roomPurpose(meeting.purpose))}`,
    ...(location ? [`LOCATION:${icsText(location)}`] : []),
    "STATUS:CONFIRMED",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

// What a booked room meeting's calendar page and file show (design 23):
// null for anything else, as for an unknown link.
export type BookedRoomMeeting = {
  readonly id: string;
  readonly purpose: string;
  readonly start: Date;
  readonly end: Date;
  readonly timezone: string;
  readonly language: "en" | "ko";
  readonly place: string | null;
  readonly joinUrl: string | null;
  readonly uid: string | null;
  readonly stamp: Date;
};

export async function bookedRoomMeeting(db: Database, token: string): Promise<BookedRoomMeeting | null> {
  const group = await findGroupByToken(db, token);
  if (!group || group.state !== "booked" || !(await roomBound(db, group.id))) return null;
  const option = (await readOptions(db, group.id)).find((entry) => entry.position === group.chosen_position);
  if (!option) return null;
  const [row] = await db<{ booked_at: Date | null; event_evidence: Evidence | null }[]>`
    select booked_at, event_evidence from app.group_meetings where id = ${group.id}
  `;
  return {
    end: option.end,
    id: group.id,
    // Only Google's own Meet link, as the room's confirmation names it.
    joinUrl: option.mode === "online" ? googleMeetLink(row?.event_evidence?.joinUrl) : null,
    language: group.language,
    place: option.mode === "online" ? null : option.place,
    purpose: group.purpose,
    stamp: row?.booked_at ?? new Date(),
    start: option.start,
    timezone: group.timezone,
    uid: row?.event_evidence?.iCalUID ?? null,
  };
}

// Google Calendar's own "add an event" page for the meeting, which the
// member's Google account saves to their calendar; nothing passes through us.
export function googleCalendarAddUrl(meeting: Pick<BookedRoomMeeting, "purpose" | "start" | "end" | "place" | "joinUrl">) {
  const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const url = new URL("https://calendar.google.com/calendar/render");
  url.searchParams.set("action", "TEMPLATE");
  url.searchParams.set("text", roomPurpose(meeting.purpose));
  url.searchParams.set("dates", `${stamp(meeting.start)}/${stamp(meeting.end)}`);
  const location = meeting.place ?? meeting.joinUrl;
  if (location) url.searchParams.set("location", location);
  return url.toString();
}

export function createGroupCalendarHandler(load: () => { readonly db: Database } = () => ({ db: database() })) {
  return async (_request: Request, context: { readonly params: Promise<{ readonly token: string }> }) => {
    const { db } = load();
    const { token } = await context.params;
    const meeting = await bookedRoomMeeting(db, token);
    if (!meeting) return new Response(null, { headers: HEADERS, status: 404 });
    const body = groupCalendarFile(meeting);
    return new Response(body, {
      headers: { ...HEADERS, "content-disposition": 'attachment; filename="meeting.ics"', "content-type": "text/calendar; charset=utf-8" },
      status: 200,
    });
  };
}
