import type { RequesterTravelMode } from "../contracts/request";
import { ROOM_GRID_HOURS, ROOM_SLOT_MINUTES } from "../contracts/room-grid";
import { ROOM_COUNT_MINIMUM } from "./channel-texts";
import { WEEKDAYS } from "../contracts/setup";
import {
  type BusyInterval,
  CANDIDATE_LIMIT,
  type EvaluatedCandidate,
  evaluateFeasibility,
  type FeasibilityInput,
  type HostRules,
  type LegQuery,
  legQueryKey,
  localParts,
  type RouteOutcome,
  spreadOrder,
  travelQueries,
  tripQueries,
} from "./feasibility";

// The options of a closed group meeting (group-scheduling design 5): times in
// the group's range that fit the host and every done participant under the
// feasibility rules, each with a place everyone's travel legs reach, or online.
// The engine checks one guest at a time, so the search runs it once for the
// host alone, then once per participant over the host's candidates, with that
// participant's confirmed unavailable times (and their places) as their busy
// time, their usual place standing in for an event without one, and their own
// travel mode. Participant calendars are never read here (D11).
//
// In person, place candidates come in tiers (D16): the host's venue and areas,
// then the participants' usual places, then a station between their places; a
// later tier is searched only while the earlier ones give fewer than
// OPTIONS_SHOWN options that fit everyone. Online options join when the
// in-person ones that fit everyone are still fewer. Options that fit everyone
// come first, by tier, then by how many participants' preferred hours they fall
// in, spread across the range, one place per time; when none fits everyone,
// the options are those that fit the most participants (D5).
//
// The engine keeps at most CANDIDATE_LIMIT of the host's candidates, spread
// across the range, so over a long range the few times that fit everyone could
// be cut before any participant is checked. The search therefore first looks
// only within the times no participant is busy (ignoring travel, which the
// engine then checks), and searches the whole range again only when nothing
// fits everyone there.
//
// A meeting with no host (group-chat-scheduling design 12) is searched the
// same way with no host at all: unplaced, with the room grid's hours as its
// rules (hostlessRules: 08:00 to midnight every day, no buffers, no limit, no
// busy time, no places), one tier of times with neither a place nor a link.
// Each start is on the grid's half hour inside 08:00 to midnight, given to
// the engine as one window per start (halfHourWindows). Before the engine
// sees them, they are ranked by how many participants are free then and,
// within a rank, across the parts of the day before the days (byPartOfDay:
// evening, afternoon and morning in turn, each on a day not yet used where
// it can be, and the hours before 10:00 and after 22:00 only after those);
// only the first CANDIDATE_LIMIT go in, so the engine's own cap drops none
// of the best ones. The options are ordered the same way.
//
// A meeting with no host whose call named a place (group-chat-scheduling
// design 24) is searched the same way, but in person at that one place
// (meetingPlace): each done participant's trips from and to their adjacent
// events' places are checked by the engine, so a time a participant cannot
// reach drops them from it, and a trip the route service cannot estimate
// keeps the time (the engine holds such a candidate as unresolved, never
// excluded). Each option says whether, among the participants who answered
// with Google, no trip to or from the place is too long and none could not be
// estimated (travelChecked); a member with no event that day has no trip and
// does not withhold it. It is set only when at least ROOM_COUNT_MINIMUM
// participants answered with Google, so it is never a fact about one person;
// the room line also needs that many done.

export const OPTIONS_SHOWN = 3;
export const OPTIONS_KEPT = 30;
export const PLACE_TIER_LIMIT = 6;

export type PlaceRef = { readonly text: string; readonly key: string };

export type GroupParticipantInput = {
  readonly requestId: string;
  readonly timezone: string;
  readonly busy: readonly BusyInterval[];
  readonly usualPlace: PlaceRef | null;
  readonly travelMode: RequesterTravelMode | null;
  readonly preferredHours: readonly { readonly start: string; readonly end: string }[];
  // Painted by hand with no calendar: never counted for travelChecked.
  readonly painted?: boolean;
};

export type GroupSearch = {
  readonly now: Date;
  readonly host: HostRules;
  readonly hostBusy: readonly BusyInterval[];
  readonly bookedStarts: readonly number[];
  readonly hostPlaces: readonly PlaceRef[];
  readonly durationMinutes: number;
  readonly range: { readonly start: Date; readonly end: Date };
  readonly timezone: string;
  // Whether the booking destination can create Google Meet; online options need it.
  readonly meetAvailable: boolean;
  readonly participants: readonly GroupParticipantInput[];
  // Whether participants' usual places, and points between them, may be
  // option places. A room meeting's options are posted in its room and read by
  // its group conversation, so a participant's usual place (a host who joined
  // from their own chat has one) is never offered there (group-chat-scheduling
  // design 5). They still anchor that participant's travel.
  readonly participantPlaces?: boolean;
  // A meeting with no host: times only (mode unplaced), on the half hour.
  readonly unplaced?: boolean;
  // A meeting with no host whose call named a place: its times on the half
  // hour as unplaced, but in person at this place (design 24).
  readonly meetingPlace?: PlaceRef | null;
};

// The "host" of a meeting with no host: the hours the room's grid draws,
// every day in the meeting's zone, and nothing else.
// The part of the day a meeting's purpose names (the owner, 2026-12-10: a
// dinner was offered at 10:00 and 13:00). A purpose that names a meal or a
// drink keeps the options in its hours; any other purpose leaves them as they are.
// The label is the word an option's reason names the meal by (design 24).
const MEALS: readonly { readonly words: RegExp; readonly start: string; readonly end: string; readonly label: string }[] = [
  { end: "11:00", label: "아침", start: "08:00", words: /아침|조식|breakfast/iu },
  { end: "15:00", label: "브런치", start: "10:00", words: /브런치|brunch/iu },
  { end: "14:00", label: "점심", start: "11:00", words: /점심|중식|런치|lunch/iu },
  { end: "22:00", label: "저녁", start: "17:00", words: /저녁|석식|디너|dinner|회식|술|맥주|한잔|저녁식사/iu },
];

export function mealHours(purpose: string | null | undefined) {
  if (!purpose) return null;
  const meal = MEALS.filter((entry) => entry.words.test(purpose));
  // Two meals named ("점심이나 저녁") say nothing about the hour.
  return meal.length === 1 ? { end: meal[0]!.end, label: meal[0]!.label, start: meal[0]!.start } : null;
}

// The weekly windows narrowed to a meal's hours; the windows as they were when
// no window meets those hours, so a host whose hours miss them still gets options.
export function withinMeal<W extends { readonly start: string; readonly end: string }>(windows: readonly W[], meal: { readonly start: string; readonly end: string } | null): readonly W[] {
  if (!meal) return windows;
  const narrowed = windows.flatMap((window) => {
    const start = window.start > meal.start ? window.start : meal.start;
    const end = window.end < meal.end ? window.end : meal.end;
    return start < end ? [{ ...window, end, start }] : [];
  });
  return narrowed.length > 0 ? narrowed : windows;
}

export function hostlessRules(timezone: string): HostRules {
  const clock = (hour: number) => `${String(hour % 24).padStart(2, "0")}:00`;
  return {
    bufferAfterMinutes: 0,
    bufferBeforeMinutes: 0,
    meetingMode: "online",
    timezone,
    travelBufferMinutes: null,
    travelMode: null,
    weeklyLimit: null,
    weeklyLimitCounts: "bookings",
    weeklyWindows: WEEKDAYS.map((weekday) => ({ end: clock(ROOM_GRID_HOURS[1]), start: clock(ROOM_GRID_HOURS[0]), weekday })),
  };
}

export type GroupOption = {
  readonly start: Date;
  readonly end: Date;
  readonly mode: "in_person" | "online" | "unplaced";
  readonly place: string | null;
  // The done participants who cannot make it.
  readonly missing: readonly string[];
  // Whether at least ROOM_COUNT_MINIMUM participants answered with Google and
  // none of their trips to or from its place is too long or unestimated (design 24).
  readonly travelChecked: boolean;
};

export type Estimator = (queries: readonly LegQuery[]) => Promise<ReadonlyMap<string, RouteOutcome>>;
// A station between the given places, or null (place-lookup.ts).
export type BetweenLookup = (places: readonly string[]) => Promise<string | null>;

type Found = {
  readonly start: number;
  readonly end: number;
  readonly mode: "in_person" | "online";
  readonly place: PlaceRef | null;
  readonly tier: number;
  readonly missing: readonly string[];
  readonly preferred: number;
  readonly travelChecked: boolean;
};

function baseInput(search: GroupSearch, mode: "in_person" | "online", places: readonly PlaceRef[], windows: FeasibilityInput["request"]["windows"]): FeasibilityInput {
  return {
    allowances: [],
    bookedStarts: search.bookedStarts,
    host: search.host,
    hostBusy: search.hostBusy,
    meetAvailable: search.meetAvailable,
    now: search.now,
    request: {
      durationMinutes: search.durationMinutes,
      linkPlan: mode === "online" ? { kind: "google_meet" } : null,
      location: null,
      mode,
      places,
      timezone: search.timezone,
      travelMode: null,
      windows,
    },
    requesterBusy: null,
  };
}

// The engine's result with every leg it needs estimated first, as an evaluation does.
async function evaluated(input: FeasibilityInput, estimate: Estimator) {
  const trips = await estimate(tripQueries(input));
  const lookup = (more: ReadonlyMap<string, RouteOutcome>) => (query: LegQuery) => more.get(legQueryKey(query)) ?? trips.get(legQueryKey(query));
  const legs = await estimate(travelQueries({ ...input, estimate: lookup(new Map()) }).filter((query) => !trips.has(legQueryKey(query))));
  return evaluateFeasibility({ ...input, estimate: lookup(legs) });
}

function key(start: number, place: string | null) {
  return `${start}|${place ?? ""}`;
}

function inPreferredHours(participant: GroupParticipantInput, start: number, end: number) {
  if (participant.preferredHours.length === 0) return false;
  const from = localParts(start, participant.timezone);
  const until = localParts(end, participant.timezone);
  if (from.date !== until.date && until.minute !== 0) return false;
  const last = until.minute === 0 && from.date !== until.date ? 24 * 60 : until.minute;
  return participant.preferredHours.some((window) => {
    const [startHour, startMinute] = window.start.split(":").map(Number) as [number, number];
    const [endHour, endMinute] = window.end.split(":").map(Number) as [number, number];
    const open = startHour * 60 + startMinute;
    const close = endHour * 60 + endMinute || 24 * 60;
    return from.minute >= open && last <= close;
  });
}

// One mode over one set of places: the host's candidates, and for each the
// participants it does not fit.
type Windows = FeasibilityInput["request"]["windows"];

async function searchTier(
  search: GroupSearch,
  mode: "in_person" | "online",
  places: readonly PlaceRef[],
  tier: number,
  estimate: Estimator,
  windows: Windows,
): Promise<Found[]> {
  const host = await evaluated(baseInput(search, mode, places, windows), estimate);
  const candidates = host.candidates;
  if (candidates.length === 0) return [];

  const fits = new Map<string, Set<string>>();
  // Per participant, the candidates with a trip that could not be estimated (design 24).
  const unresolved = new Map<string, Set<string>>();
  const groups = mode === "online" ? [{ candidates, place: null as PlaceRef | null }] : places.map((place) => ({ candidates: candidates.filter((candidate) => candidate.location === place.text), place }));

  for (const participant of search.participants) {
    const fit = new Set<string>();
    const unknown = new Set<string>();
    for (const group of groups) {
      if (group.candidates.length === 0) continue;
      const windows = group.candidates.map((candidate) => ({ end: new Date(candidate.end), start: new Date(candidate.start) }));
      const base = baseInput(search, mode, group.place ? [group.place] : [], windows);
      const input: FeasibilityInput = {
        ...base,
        request: { ...base.request, timezone: participant.timezone, travelMode: participant.travelMode },
        requesterBusy: participant.busy,
        requesterPreferences: participant.usualPlace
          ? { timezone: participant.timezone, usualPlace: participant.usualPlace, weekCounts: {}, weeklyLimit: null, weeklyWindows: [] }
          : null,
      };
      for (const candidate of (await evaluated(input, estimate)).candidates) {
        fit.add(key(Date.parse(candidate.start), candidate.location));
        if (candidate.legs.some((leg) => leg.party === "requester" && leg.status === "unresolved")) unknown.add(key(Date.parse(candidate.start), candidate.location));
      }
    }
    fits.set(participant.requestId, fit);
    unresolved.set(participant.requestId, unknown);
  }
  const google = search.participants.filter((participant) => !participant.painted);
  const busyAt = (participant: GroupParticipantInput, start: number, end: number) => participant.busy.some((interval) => interval.start < end && interval.end > start);
  // No Google member's trip is too long (a member who is not busy then but
  // cannot make it was dropped by a trip) and none is unresolved.
  const travelFits = (start: number, end: number, location: string | null) =>
    google.every((participant) => {
      const at = key(start, location);
      if (!fits.get(participant.requestId)?.has(at)) return busyAt(participant, start, end);
      return !unresolved.get(participant.requestId)?.has(at);
    });

  return candidates.map((candidate: EvaluatedCandidate) => {
    const start = Date.parse(candidate.start);
    const end = Date.parse(candidate.end);
    const place = mode === "in_person" ? (places.find((entry) => entry.text === candidate.location) ?? null) : null;
    return {
      end,
      missing: search.participants.filter((participant) => !fits.get(participant.requestId)?.has(key(start, candidate.location))).map((participant) => participant.requestId),
      mode,
      place,
      preferred: search.participants.filter((participant) => inPreferredHours(participant, start, end)).length,
      start,
      tier,
      travelChecked: Boolean(search.meetingPlace) && mode === "in_person" && google.length >= ROOM_COUNT_MINIMUM && travelFits(start, end, candidate.location),
    };
  });
}

function distinctPlaces(texts: readonly (string | null)[], hash: (text: string) => string, taken: ReadonlySet<string>) {
  const seen = new Set(taken);
  const places: PlaceRef[] = [];
  for (const text of texts) {
    const trimmed = text?.trim();
    if (!trimmed) continue;
    const placeKey = hash(trimmed);
    if (seen.has(placeKey)) continue;
    seen.add(placeKey);
    places.push({ key: placeKey, text: trimmed });
  }
  return places.slice(0, PLACE_TIER_LIMIT);
}

// The parts of the range in which no participant has a confirmed busy time.
export function commonFree(search: Pick<GroupSearch, "range" | "participants">): { start: Date; end: Date }[] {
  const busy = search.participants.flatMap((participant) => participant.busy).toSorted((a, b) => a.start - b.start);
  const free: { start: Date; end: Date }[] = [];
  let cursor = search.range.start.getTime();
  const end = search.range.end.getTime();
  for (const interval of busy) {
    if (interval.start > cursor) free.push({ end: new Date(Math.min(interval.start, end)), start: new Date(cursor) });
    cursor = Math.max(cursor, interval.end);
    if (cursor >= end) break;
  }
  if (cursor < end) free.push({ end: new Date(end), start: new Date(cursor) });
  return free.filter((window) => window.end > window.start);
}

type Providers = { readonly estimate: Estimator; readonly between: BetweenLookup; readonly hash: (text: string) => string };

const fitsEveryone = (entry: Found) => entry.missing.length === 0;

const SLOT = ROOM_SLOT_MINUTES * 60_000;
const QUARTER = 15 * 60_000;
const GRID_OPENS = ROOM_GRID_HOURS[0] * 60;

// One window per start on the grid's half hour, from 08:00, that leaves room
// for the meeting inside the given windows: the engine then has no other
// start to keep under its candidate cap.
export function halfHourWindows(windows: Windows, durationMinutes: number, timezone: string): { start: Date; end: Date }[] {
  const length = durationMinutes * 60_000;
  const starts: { start: Date; end: Date }[] = [];
  for (const window of windows) {
    let at = Math.ceil(window.start.getTime() / QUARTER) * QUARTER;
    while (localParts(at, timezone).minute % ROOM_SLOT_MINUTES !== 0) at += QUARTER;
    for (; at + length <= window.end.getTime(); at += SLOT) {
      const minute = localParts(at, timezone).minute;
      if (minute >= GRID_OPENS && minute + durationMinutes <= 24 * 60) starts.push({ end: new Date(at + length), start: new Date(at) });
    }
  }
  return starts;
}

// The tiers in order over the given windows, each only while fewer than
// OPTIONS_SHOWN distinct times fit everyone.
async function collect(search: GroupSearch, providers: Providers, windows: Windows): Promise<Found[]> {
  // With no host, one tier of times: the online search, with no link, over
  // the grid's half-hour starts; in person at the meeting's place when it has one.
  if (search.unplaced) {
    const starts = bestStarts(search, halfHourWindows(windows, search.durationMinutes, search.timezone));
    if (starts.length === 0) return [];
    return search.meetingPlace ? searchTier(search, "in_person", [search.meetingPlace], 0, providers.estimate, starts) : searchTier(search, "online", [], 0, providers.estimate, starts);
  }
  const found: Found[] = [];
  const fullCount = () => new Set(found.filter(fitsEveryone).map((entry) => entry.start)).size;
  const inPerson = search.host.meetingMode !== "online";
  const online = search.host.meetingMode !== "in_person" && search.meetAvailable;

  if (inPerson) {
    const taken = new Set<string>();
    const participantPlaces = search.participantPlaces !== false;
    const tiers: (() => Promise<PlaceRef[]>)[] = [
      async () => [...search.hostPlaces],
      async () => (participantPlaces ? distinctPlaces(search.participants.map((participant) => participant.usualPlace?.text ?? null), providers.hash, taken) : []),
      async () => {
        if (!participantPlaces) return [];
        const places = search.participants.map((participant) => participant.usualPlace?.text).filter((text): text is string => Boolean(text));
        const between = await providers.between(places);
        return between ? distinctPlaces([between], providers.hash, taken) : [];
      },
    ];
    for (const [tier, places] of tiers.entries()) {
      if (fullCount() >= OPTIONS_SHOWN) break;
      const tierPlaces = await places();
      for (const place of tierPlaces) taken.add(place.key);
      if (tierPlaces.length > 0) found.push(...(await searchTier(search, "in_person", tierPlaces, tier, providers.estimate, windows)));
    }
  }
  if (online && fullCount() < OPTIONS_SHOWN) found.push(...(await searchTier(search, "online", [], 3, providers.estimate, windows)));
  return found;
}

// The parts of a day a meeting with no host's options take in turn, by their
// local start: evening, afternoon, morning; then the grid's early and late
// hours, which come only after them.
const PARTS: readonly (readonly [number, number])[] = [
  [18 * 60, 22 * 60],
  [13 * 60, 18 * 60],
  [10 * 60, 13 * 60],
  [0, 10 * 60],
  [22 * 60, 24 * 60],
];
const PREFERRED_PARTS = 3;

// Orders times of one rank across the parts of the day, then the days: each
// turn takes the earliest time of the next part on a day no earlier pick has
// used, or its earliest time when every day it has was used.
export function byPartOfDay<T>(entries: readonly T[], start: (entry: T) => number, timezone: string): T[] {
  const parts = PARTS.map(() => [] as T[]);
  const local = (entry: T) => localParts(start(entry), timezone);
  for (const entry of [...entries].sort((a, b) => start(a) - start(b))) {
    const minute = local(entry).minute;
    parts[Math.max(0, PARTS.findIndex(([from, to]) => minute >= from && minute < to))]!.push(entry);
  }
  const ordered: T[] = [];
  for (const group of [parts.slice(0, PREFERRED_PARTS), parts.slice(PREFERRED_PARTS)]) {
    const used = new Set<string>();
    while (group.some((part) => part.length > 0)) {
      for (const part of group) {
        if (part.length === 0) continue;
        const fresh = part.findIndex((entry) => !used.has(local(entry).date));
        const [picked] = part.splice(Math.max(0, fresh), 1);
        used.add(local(picked!).date);
        ordered.push(picked!);
      }
    }
  }
  return ordered;
}

// The CANDIDATE_LIMIT starts a meeting with no host hands the engine: the
// most participants free first, then byPartOfDay.
function bestStarts(search: GroupSearch, starts: readonly { start: Date; end: Date }[]) {
  const busy = (participant: GroupParticipantInput, start: { start: Date; end: Date }) =>
    participant.busy.some((interval) => interval.start < start.end.getTime() && interval.end > start.start.getTime());
  const missing = (start: { start: Date; end: Date }) => search.participants.filter((participant) => busy(participant, start)).length;
  const counted = starts.map((start) => ({ missing: missing(start), start }));
  return [...new Set(counted.map((entry) => entry.missing))]
    .sort((a, b) => a - b)
    .flatMap((value) => byPartOfDay(counted.filter((entry) => entry.missing === value), (entry) => entry.start.start.getTime(), search.timezone))
    .slice(0, CANDIDATE_LIMIT)
    .map((entry) => entry.start);
}

export async function findGroupOptions(search: GroupSearch, providers: Providers): Promise<GroupOption[]> {
  const free = commonFree(search);
  let found = free.length > 0 ? await collect(search, providers, free) : [];
  if (!found.some(fitsEveryone)) found = await collect(search, providers, [search.range]);

  const full = found.filter(fitsEveryone);
  const chosen = full.length > 0 ? full : found;
  const rank = (entry: Found) => (full.length > 0 ? 0 : entry.missing.length) * 1000 + entry.tier * 100 - entry.preferred;
  const ordered = search.unplaced
    ? [...new Set(chosen.map(rank))].sort((a, b) => a - b).flatMap((value) => byPartOfDay(chosen.filter((entry) => rank(entry) === value), (entry) => entry.start, search.timezone))
    : spreadOrder(
        [...chosen].sort((a, b) => rank(a) - rank(b) || a.start - b.start || (a.place?.text ?? "").localeCompare(b.place?.text ?? "")),
        { start: (entry) => entry.start, tier: (entry) => -rank(entry), timezone: search.timezone },
      );

  // One place per time: the first in tier order.
  const times = new Set<number>();
  const unique = ordered.filter((entry) => !times.has(entry.start) && times.add(entry.start));

  return unique.slice(0, OPTIONS_KEPT).map((entry) => ({
    end: new Date(entry.end),
    missing: entry.missing,
    mode: search.unplaced && !search.meetingPlace ? ("unplaced" as const) : entry.mode,
    place: entry.place?.text ?? null,
    start: new Date(entry.start),
    travelChecked: entry.travelChecked,
  }));
}
