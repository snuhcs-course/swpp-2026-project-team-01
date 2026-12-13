import { HOST_VISIBLE_REQUEST_SQL } from "./host-request-visibility";
import { z } from "zod";
import { readCalendarRoles } from "./calendar-roles";
import { bookingJoinUrl } from "../contracts/booking";
import type { LinkPlan, RequestState } from "../contracts/request";
import { type ConfirmedSettings, isValidTimeZone, weeklyWindowSchema, type WeeklyWindow } from "../contracts/setup";
import type { Queryable } from "./database";
import { type BusyInterval, hostPreviewIntervals, normalizeBusy } from "./feasibility";
import { CalendarAccessError, type CalendarEvent, openHostCalendar, type GoogleCalendarDependencies } from "./google-calendar";

export type DashboardEvent = {
  readonly id: string;
  readonly source: "google" | "thyme" | "sent" | "received";
  readonly title: string;
  readonly start: string;
  readonly end: string;
  readonly allDay: boolean;
  readonly location: string | null;
  readonly state?: RequestState;
  // A Find Me a Time meeting's details, as the host saw them when approving.
  readonly meeting?: BookedMeeting;
  // A received request awaiting the host's decision, at its current proposed time.
  readonly received?: ReceivedRequest;
};

export type ReceivedRequest = {
  readonly requestId: string;
  readonly requesterName: string;
  readonly purpose: string | null;
};

export type BookedMeeting = {
  readonly requestId: string;
  readonly durationMinutes: number;
  readonly mode: "online" | "in_person";
  // The Meet link Google returned, or the requester's own link; online only.
  readonly joinUrl: string | null;
  readonly guest: { readonly name: string; readonly email: string | null; readonly emailConfirmed: boolean };
  readonly purpose: string | null;
};

export type DashboardData = {
  readonly events: DashboardEvent[];
  readonly timeZone: string;
  // The host's confirmed weekly hours, so the week grid covers every open hour.
  readonly weeklyWindows: readonly WeeklyWindow[];
  // The times still open to guests in the range, as instants: the host's hours
  // (with any week overrides) minus busy time on the conflict calendars widened
  // by the buffers, gaps shorter than the meeting length, and the past. Travel
  // is not counted, since it depends on each request's place. Null when there
  // are no confirmed settings or Google Calendar could not be read, so no free
  // time is ever inferred.
  readonly openTimes?: readonly { readonly start: string; readonly end: string }[] | null;
  readonly googleWarning: string | null;
};

const weeklyWindowsSchema = z.array(weeklyWindowSchema);
type OpenTimes = NonNullable<DashboardData["openTimes"]> | null;

export type BookingRow = {
  state: "reserved" | "dispatching" | "confirmed";
  id: string;
  request_id: string;
  calendar_id: string;
  event_id: string;
  start_at: Date;
  end_at: Date;
  payload: { summary?: unknown; location?: unknown } | null;
  evidence: { iCalUID?: unknown; joinUrl?: unknown } | null;
  details: { mode?: "online" | "in_person"; location?: string | null; linkPlan?: LinkPlan | null } | null;
  requester_name: string | null;
  contact_email: string | null;
  contact_confirmed_email: string | null;
  purpose: string | null;
};

export type ReceivedRow = {
  id: string;
  state: RequestState;
  requester_name: string | null;
  purpose: string | null;
  start_at: Date;
  end_at: Date;
};

// A received request that awaits the host's decision, drawn at its current
// proposal's time: it is not booked, so it never hides a Google event.
export function receivedEvent(request: ReceivedRow): DashboardEvent {
  const requesterName = request.requester_name?.trim() || "Guest";
  return {
    allDay: false,
    end: request.end_at.toISOString(),
    id: `received:${request.id}`,
    location: null,
    received: { purpose: request.purpose?.trim() || null, requestId: request.id, requesterName },
    source: "received",
    start: request.start_at.toISOString(),
    state: request.state,
    title: `Request from ${requesterName}`,
  };
}

type SentRow = {
  id: string;
  state: RequestState;
  host_name: string | null;
  start_at: Date;
  end_at: Date;
  calendar_id: string | null;
  event_id: string | null;
  evidence: { iCalUID?: unknown } | null;
};

// An approved or confirmed booking as a Find Me a Time meeting: its frozen title and place,
// and the details the host approved (length, mode, join link, guest, purpose).
export function bookedEvent(booking: BookingRow): DashboardEvent {
  const mode = booking.details?.mode;
  const known = mode === "online" || mode === "in_person";
  const email = booking.contact_email ?? null;
  return {
    id: `thyme:${booking.id}`,
    source: "thyme",
    ...(booking.state !== "confirmed" ? { state: "booking" as const } : {}),
    title: typeof booking.payload?.summary === "string" && booking.payload.summary ? booking.payload.summary : booking.state !== "confirmed" ? "Approved meeting · Adding to Google Calendar" : "Meeting booked by Thyme",
    start: booking.start_at.toISOString(),
    end: booking.end_at.toISOString(),
    allDay: false,
    location: typeof booking.payload?.location === "string" ? booking.payload.location : mode === "in_person" ? booking.details?.location ?? null : null,
    ...(known ? {
      meeting: {
        durationMinutes: Math.round((booking.end_at.getTime() - booking.start_at.getTime()) / 60_000),
        guest: { email, emailConfirmed: email !== null && booking.contact_confirmed_email === email, name: booking.requester_name ?? "Guest" },
        joinUrl: bookingJoinUrl({ linkPlan: booking.details?.linkPlan ?? null, mode }, booking.evidence),
        mode,
        purpose: booking.purpose?.trim() || null,
        requestId: booking.request_id,
      },
    } : {}),
  };
}

// Confirmed settings complete enough to compute open times; anything else
// (no settings yet, or a row from before a field existed) shows none.
export function validSettings(value: ConfirmedSettings | null | undefined): ConfirmedSettings | null {
  if (!value || typeof value !== "object") return null;
  const numbers = [value.durationMinutes, value.bufferBeforeMinutes, value.bufferAfterMinutes];
  if (numbers.some((number) => typeof number !== "number" || !Number.isFinite(number) || number < 0) || value.durationMinutes <= 0) return null;
  if (typeof value.timezone !== "string" || !isValidTimeZone(value.timezone)) return null;
  if (!weeklyWindowsSchema.safeParse(value.weeklyWindows).success || !Array.isArray(value.conflictCalendars)) return null;
  return { ...value, noteExclusions: Array.isArray(value.noteExclusions) ? value.noteExclusions : [] };
}

// The times still open to guests, as the engine finds them for the host alone
// (hostPreviewIntervals, the same as the setup preview): conflict-calendar busy
// time and the host's live bookings, widened by the buffers, never in the past.
export function openTimesOf(
  settings: ConfirmedSettings,
  events: readonly CalendarEvent[],
  bookings: readonly Pick<BookingRow, "event_id" | "start_at" | "end_at">[],
  selfEmail: string | null,
  range: { start: Date; end: Date },
  now: Date,
): OpenTimes {
  const from = new Date(Math.max(range.start.getTime(), now.getTime()));
  if (from >= range.end) return [];
  const busy: BusyInterval[] = [
    ...normalizeBusy(events, {
      bookedEventIds: new Set(bookings.map((booking) => booking.event_id)),
      endpointKey: (text) => text,
      noteExclusions: settings.noteExclusions,
      selfEmail,
      timezone: settings.timezone,
    }),
    ...bookings.map((booking) => ({
      allDay: false,
      end: booking.end_at.getTime(),
      endpoint: { kind: "unknown" as const, reason: "no_location" as const },
      meeting: true,
      start: booking.start_at.getTime(),
    })),
  ].sort((a, b) => a.start - b.start);
  return hostPreviewIntervals(settings, busy, { end: range.end, start: from }, settings.durationMinutes)
    .map((interval) => ({ end: new Date(interval.end).toISOString(), start: new Date(interval.start).toISOString() }));
}

// Only the signed-in host's approved bookings and selected conflict calendars
// reach this projection. Booking events are shown once, even when Google returns
// the same event from the destination or an attendee copy.
export async function readHostDashboard(
  db: Queryable,
  calendarDeps: GoogleCalendarDependencies,
  hostAccountId: string,
  range: { start: Date; end: Date },
  now: Date = new Date(),
): Promise<DashboardData> {
  const [settings] = await db<{ time_zone: string | null; weekly_windows: unknown; confirmed: ConfirmedSettings | null; email: string | null }[]>`
    select settings ->> 'timezone' as time_zone, settings -> 'weeklyWindows' as weekly_windows, settings as confirmed,
           (select email from app.google_identities g where g.host_account_id = ${hostAccountId}) as email
    from app.host_settings where host_account_id = ${hostAccountId}
  `;
  const bookings = await db<BookingRow[]>`
    select b.id, b.state, b.request_id, b.calendar_id, b.event_id, b.start_at, b.end_at, b.payload, b.evidence,
           p.details, r.requester_name, r.contact_email, r.contact_confirmed_email, r.details ->> 'purpose' as purpose
    from app.bookings b
    join app.proposals p on p.id = b.proposal_id
    join app.requests r on r.id = b.request_id
    where b.host_account_id = ${hostAccountId}
      and (b.state = 'confirmed' or (b.state in ('reserved', 'dispatching') and r.state = 'booking' and not r.is_sample))
      and b.start_at < ${range.end} and b.end_at > ${range.start}
    order by b.start_at
  `;
  const sent = await db<SentRow[]>`
    select r.id, r.state,
           coalesce(s.settings ->> 'displayName', h.display_name, 'Host') as host_name,
           coalesce(b.start_at, p.start_at) as start_at,
           coalesce(b.end_at, p.end_at) as end_at,
           b.calendar_id, b.event_id, b.evidence
    from app.requester_host_profiles match
    join app.requests r on r.id = match.request_id
    join app.host_accounts h on h.id = r.host_account_id
    left join app.host_settings s on s.host_account_id = r.host_account_id
    left join lateral (
      select start_at, end_at from app.proposals where request_id = r.id order by version desc limit 1
    ) p on true
    left join lateral (
      select start_at, end_at, calendar_id, event_id, evidence from app.bookings
      where request_id = r.id and state = 'confirmed' order by updated_at desc limit 1
    ) b on true
    where match.host_account_id = ${hostAccountId}
      and r.state in ('gathering', 'negotiating', 'awaiting_host_approval', 'booking', 'booked')
      and coalesce(b.start_at, p.start_at) < ${range.end}
      and coalesce(b.end_at, p.end_at) > ${range.start}
    order by start_at
  `;
  // Received requests the host has to decide (the inbox's Needs your decision,
  // host-requests.ts), never samples, at the latest proposal's time.
  const received = await db<ReceivedRow[]>`
    select r.id, r.state, r.requester_name, r.details ->> 'purpose' as purpose, p.start_at, p.end_at
    from app.requests r
    join lateral (
      select start_at, end_at from app.proposals where request_id = r.id order by version desc limit 1
    ) p on true
    where r.host_account_id = ${hostAccountId} and not r.is_sample
      and (${db.unsafe(HOST_VISIBLE_REQUEST_SQL)})
      and r.state in ('gathering', 'negotiating', 'awaiting_host_approval')
      and (r.state = 'awaiting_host_approval'
        or exists (select 1 from app.shared_change_drafts d where d.request_id = r.id and d.state = 'pending'))
      and p.start_at < ${range.end} and p.end_at > ${range.start}
    order by p.start_at
  `;
  const bookedIds = new Set([
    ...bookings.map((booking) => `${booking.calendar_id}:${booking.event_id}`),
    ...sent.filter((request) => request.calendar_id && request.event_id).map((request) => `${request.calendar_id}:${request.event_id}`),
  ]);
  const bookedUids = new Set([...bookings, ...sent].map((booking) => booking.evidence?.iCalUID).filter((uid): uid is string => typeof uid === "string"));
  const events: DashboardEvent[] = bookings.map(bookedEvent);
  events.push(...sent.map((request) => ({
    allDay: false,
    end: request.end_at.toISOString(),
    id: `sent:${request.id}`,
    location: null,
    source: "sent" as const,
    start: request.start_at.toISOString(),
    state: request.state,
    title: `With ${request.host_name ?? "Host"}`,
  })));
  events.push(...received.map(receivedEvent));

  let googleWarning: string | null = null;
  let openTimes: OpenTimes = null;
  try {
    const roles = await readCalendarRoles(db, hostAccountId);
    const calendar = await openHostCalendar(calendarDeps, hostAccountId);
    const ids = [...new Set([...(roles?.conflictCalendars.map((item) => item.id) ?? []), ...(roles ? [roles.bookingCalendar.id] : [])])];
    const lists = await Promise.all(ids.map((id) => calendar.listEvents(id, range)));
    const confirmed = validSettings(settings?.confirmed);
    if (confirmed) {
      const conflicts = new Set(confirmed.conflictCalendars.map((item) => item.id));
      openTimes = openTimesOf(confirmed, lists.flat().filter((item) => conflicts.has(item.calendarId)), bookings, settings?.email ?? null, range, now);
    }
    const seen = new Set<string>();
    for (const item of lists.flat()) {
      if (item.status === "cancelled" || bookedIds.has(`${item.calendarId}:${item.id}`) || (item.iCalUID && bookedUids.has(item.iCalUID))) continue;
      const identity = item.iCalUID ?? `${item.calendarId}:${item.id}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      const start = item.start.dateTime ?? item.start.date;
      const end = item.end.dateTime ?? item.end.date;
      if (!start || !end) continue;
      events.push({
        id: `google:${identity}`,
        source: "google",
        title: item.summary?.trim() || "Untitled event",
        start,
        end,
        allDay: !item.start.dateTime,
        location: item.location,
      });
    }
  } catch (error) {
    if (!(error instanceof CalendarAccessError)) throw error;
    googleWarning = error.message;
  }

  return {
    events: events.sort((a, b) => a.start.localeCompare(b.start)),
    timeZone: settings?.time_zone || "UTC",
    weeklyWindows: weeklyWindowsSchema.safeParse(settings?.weekly_windows).data ?? [],
    openTimes,
    googleWarning,
  };
}
