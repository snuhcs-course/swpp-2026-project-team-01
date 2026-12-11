import type { ConfirmedSettings } from "../contracts/setup";
import { addDays } from "../contracts/timezone";
import { eventIdFor } from "./calendar-events";
import type { Database, Queryable, Transaction } from "./database";
import { hostRulesOf } from "./evaluation";
import { type BusyInterval, type EvaluatedCandidate, evaluateFeasibility, type FeasibilityInput, normalizeBusy, spreadOrder, startOfLocalDay } from "./feasibility";
import { type CalendarEvent, type GoogleCalendarConfig, openHostCalendar } from "./google-calendar";
import { emailMeetingHolds } from "./email-meeting-holds";
import { endpointHasher } from "./routes-client";
import type { TokenKey } from "./token-encryption";

// The times an email meeting offers (host-email-cc design 4). The host's free
// times come from the shared feasibility engine, for the host alone, over the
// meeting's length and date range, with the host's other in-flight and
// confirmed bookings, booked group meetings and booking email meetings as
// busy. The first three of its spread order are offered; times beyond them are
// offered when someone asks for more. An attendee's own time is checked
// against the same search. Travel between places is not estimated for an
// email meeting: a time next to a commitment elsewhere is not offered.

export const OFFERS_SHOWN = 3;

export type OfferDependencies = {
  readonly db: Database;
  readonly tokenKeys: readonly TokenKey[];
  readonly calendar: GoogleCalendarConfig;
  readonly now?: () => number;
};

export type MeetingTerms = {
  readonly id: string;
  readonly host_account_id: string;
  readonly duration_minutes: number;
  readonly range_start: string;
  readonly range_end: string;
  readonly timezone: string;
  readonly location_mode: "online" | "in_person" | null;
  readonly place: string | null;
  readonly event_id: string | null;
};

export type Offer = {
  readonly id: string;
  readonly position: number;
  readonly start: Date;
  readonly end: Date;
  readonly source: "evaluation" | "attendee" | "host";
  readonly state: "open" | "gone" | "booked";
};

export async function readTerms(q: Queryable, meetingId: string) {
  const [row] = await q<MeetingTerms[]>`
    select id, host_account_id, duration_minutes, range_start::text as range_start, range_end::text as range_end, timezone,
           location_mode, place, event_id
    from app.email_meetings where id = ${meetingId}
  `;
  return row ?? null;
}

export async function readOffers(q: Queryable, meetingId: string, states: readonly Offer["state"][] = ["open", "booked"]) {
  const rows = await q<{ id: string; position: number; starts_at: Date; ends_at: Date; source: Offer["source"]; state: Offer["state"] }[]>`
    select id, position, starts_at, ends_at, source, state from app.email_meeting_offers
    where meeting_id = ${meetingId} and state = any(${states as string[]}::text[])
    order by position
  `;
  return rows.map((row): Offer => ({ end: row.ends_at, id: row.id, position: row.position, source: row.source, start: row.starts_at, state: row.state }));
}

async function hostSettings(q: Queryable, hostAccountId: string) {
  const [row] = await q<{ settings: ConfirmedSettings | null; host_email: string | null }[]>`
    select s.settings, (select email from app.google_identities g where g.host_account_id = a.id) as host_email
    from app.host_accounts a left join app.host_settings s on s.host_account_id = a.id
    where a.id = ${hostAccountId} and a.status = 'active'
  `;
  return row?.settings ? { hostEmail: row.host_email, settings: row.settings } : null;
}

export function meetingRange(terms: Pick<MeetingTerms, "range_start" | "range_end" | "timezone">) {
  return { end: new Date(startOfLocalDay(addDays(terms.range_end, 1), terms.timezone)), start: new Date(startOfLocalDay(terms.range_start, terms.timezone)) };
}

// The engine's input for the host alone over the windows given (the meeting's
// range by default).
async function searchInput(
  q: Queryable,
  deps: OfferDependencies,
  terms: MeetingTerms,
  windows?: readonly { readonly start: Date; readonly end: Date }[],
): Promise<FeasibilityInput | null> {
  const host = await hostSettings(q, terms.host_account_id);
  if (!host) return null;
  const hash = endpointHasher(deps.tokenKeys[0]!);
  const now = new Date((deps.now ?? Date.now)());
  const range = meetingRange(terms);
  const read = windows?.length
    ? { end: new Date(Math.max(...windows.map((window) => window.end.getTime()))), start: new Date(Math.min(...windows.map((window) => window.start.getTime()))) }
    : range;
  // A day either side, so adjacent commitments still bound their buffers.
  const span = { end: new Date(read.end.getTime() + 86_400_000), start: new Date(read.start.getTime() - 86_400_000) };

  const calendar = await openHostCalendar({ config: deps.calendar, db: q as Database, tokenKeys: deps.tokenKeys }, terms.host_account_id);
  const own = eventIdFor(terms.id);
  const events: CalendarEvent[] = [];
  for (const entry of host.settings.conflictCalendars) {
    events.push(...(await calendar.listEvents(entry.id, span)).filter((event) => !event.id.startsWith(own)));
  }
  let meetAvailable = false;
  try {
    meetAvailable = (await calendar.conferenceSolutionTypes(host.settings.bookingCalendar.id)).includes("hangoutsMeet");
  } catch {
    meetAvailable = false;
  }

  const bookings = await q<{ event_id: string; start_at: Date; end_at: Date }[]>`
    select event_id, start_at, end_at from app.bookings
    where host_account_id = ${terms.host_account_id} and state in ('reserved', 'dispatching', 'confirmed')
      and end_at > ${span.start} and start_at < ${span.end}
  `;
  const held = await emailMeetingHolds(q, terms.host_account_id, span, terms.id);
  const listed = new Set(events.map((event) => event.id));

  const busy = normalizeBusy(events, {
    bookedEventIds: new Set(bookings.map((row) => row.event_id)),
    endpointKey: hash,
    noteExclusions: host.settings.noteExclusions,
    selfEmail: host.hostEmail,
    timezone: host.settings.timezone,
  });
  const mode = terms.location_mode ?? (host.settings.meetingMode === "in_person" ? "in_person" : "online");
  const place = mode === "in_person" ? (terms.place ?? null) : null;

  return {
    allowances: [],
    bookedStarts: bookings.map((row) => row.start_at.getTime()),
    host: hostRulesOf(host.settings, hash),
    hostBusy: [
      ...busy,
      ...held.filter((entry) => !entry.eventId || !listed.has(entry.eventId)).map((entry) => entry.busy),
      // A request's booking holds its time before its event can be read, as
      // the request's own recheck counts its other bookings (calendar-booking).
      ...bookings
        .filter((row) => !listed.has(row.event_id))
        .map((row) => ({ allDay: false, end: row.end_at.getTime(), endpoint: { kind: "unknown", reason: "no_location" }, meeting: false, start: row.start_at.getTime() }) satisfies BusyInterval as BusyInterval),
    ].sort((a, b) => a.start - b.start),
    meetAvailable,
    now,
    request: {
      durationMinutes: terms.duration_minutes,
      linkPlan: mode === "online" ? { kind: "google_meet" } : null,
      location: place ? { key: hash(place), text: place } : null,
      mode,
      timezone: terms.timezone,
      travelMode: null,
      windows: (windows ?? [range]).map((window) => ({ end: window.end, start: new Date(Math.max(window.start.getTime(), now.getTime())) })),
    },
    requesterBusy: null,
  };
}

// The host's offered times over the meeting's range, spread across days.
export async function searchTimes(q: Queryable, deps: OfferDependencies, terms: MeetingTerms) {
  const input = await searchInput(q, deps, terms);
  if (!input) return [];
  const offered = evaluateFeasibility(input).candidates.filter((candidate) => candidate.status === "offered");
  return spreadOrder(offered, { start: (candidate) => Date.parse(candidate.start), tier: (candidate) => (candidate.belowWeeklyLimit ? 0 : 1), timezone: terms.timezone });
}

// Whether the host fits exactly this interval now.
export async function timeFits(q: Queryable, deps: OfferDependencies, terms: MeetingTerms, start: Date, end: Date) {
  const input = await searchInput(q, deps, terms, [{ end, start }]);
  if (!input) return false;
  return evaluateFeasibility(input).candidates.some(
    (candidate: EvaluatedCandidate) => candidate.status === "offered" && Date.parse(candidate.start) === start.getTime() && Date.parse(candidate.end) === end.getTime(),
  );
}

async function nextPosition(tx: Transaction, meetingId: string) {
  const [row] = await tx<{ position: number }[]>`select coalesce(max(position), 0) + 1 as position from app.email_meeting_offers where meeting_id = ${meetingId}`;
  return row!.position;
}

// Records an offer, or returns the open one already at that time.
export async function recordOffer(tx: Transaction, meetingId: string, start: Date, end: Date, source: Offer["source"]) {
  const [existing] = await tx<{ id: string }[]>`
    select id from app.email_meeting_offers where meeting_id = ${meetingId} and starts_at = ${start} and ends_at = ${end} and state <> 'gone'
  `;
  if (existing) return existing.id;
  // Two writers (the meeting's turn and the host's messenger) take positions one at a time.
  await tx`select id from app.email_meetings where id = ${meetingId} for update`;
  const [row] = await tx<{ id: string }[]>`
    insert into app.email_meeting_offers (meeting_id, starts_at, ends_at, source, position, offered_at)
    values (${meetingId}, ${start}, ${end}, ${source}, ${await nextPosition(tx, meetingId)}, now())
    returning id
  `;
  return row!.id;
}

// Offers the next times the search gives that are not open offers yet: three,
// or as many as asked. Returns the offers made.
export async function offerTimes(tx: Transaction, deps: OfferDependencies, meetingId: string, count = OFFERS_SHOWN) {
  const terms = await readTerms(tx, meetingId);
  if (!terms) return [];
  const taken = new Set((await readOffers(tx, meetingId, ["open", "gone", "booked"])).map((offer) => offer.start.getTime()));
  const fresh = (await searchTimes(tx, deps, terms)).filter((candidate) => !taken.has(Date.parse(candidate.start))).slice(0, count);
  const ids: string[] = [];
  for (const candidate of fresh) ids.push(await recordOffer(tx, meetingId, new Date(candidate.start), new Date(candidate.end), "evaluation"));
  return (await readOffers(tx, meetingId, ["open"])).filter((offer) => ids.includes(offer.id));
}

// A time as people on the thread read it: in the host's zone, then in each
// other zone someone named, each with the zone named.
export function offerText(start: Date, end: Date, zones: readonly string[]) {
  return [...new Set(zones)].map((zone) => {
    const day = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: zone, weekday: "short" }).format(start);
    const clock = (at: Date) => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", minute: "2-digit", timeZone: zone }).format(at);
    return `${day}, ${clock(start)}–${clock(end)} (${zone})`;
  });
}
