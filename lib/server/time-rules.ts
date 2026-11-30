import { WEEKDAYS } from "../contracts/setup";
import type { TimeRule } from "../contracts/request";
import { addDays, localParts, resolveLocalTime, startOfLocalDay } from "./feasibility";

// The times a request's statements describe (TimeRule in contracts/request.ts),
// as instants. This is the one place that turns local dates, weekdays and clock
// times into time: the model states what the guest said and never counts dates.

// The search range when no `only` statement bounds it (guest-flow-completion
// U9): from now to two weeks ahead, within the host's weekly windows as always.
// An `only` statement with a start date and no end date runs this long too.
export const DEFAULT_SEARCH_DAYS = 14;

export type Interval = { readonly start: Date; readonly end: Date };

export type ExpandedTimes = {
  // Where the search looks: the `only` statements (or the default range
  // without one), less the `exclude` statements, from now on.
  readonly windows: Interval[];
  readonly preferred: Interval[];
  readonly lessPreferred: Interval[];
  // Whether an `only` statement bounds the search.
  readonly bounded: boolean;
};

function weekdayOf(date: string) {
  return WEEKDAYS[(new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7]!;
}

// A local clock as an instant. A time a clock change skips moves to the next
// quarter hour that exists; a repeated one takes its first instant for a start
// and its last for an end.
function instantAt(date: string, clock: string, timeZone: string, side: "start" | "end") {
  const [hours, minutes] = clock.split(":").map(Number);
  for (let minute = hours! * 60 + minutes!; minute < 24 * 60; minute += 15) {
    const instants = resolveLocalTime(date, `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`, timeZone);
    if (instants.length) return side === "start" ? instants[0]! : instants[instants.length - 1]!;
  }
  return startOfLocalDay(addDays(date, 1), timeZone);
}

// The interval a statement describes on one local date, or null when the date
// is not one of its days.
function onDate(rule: TimeRule, date: string, timeZone: string): { start: number; end: number } | null {
  if ((rule.from && date < rule.from) || (rule.to && date > rule.to)) return null;
  if (rule.weekdays && !rule.weekdays.includes(weekdayOf(date))) return null;
  const start = rule.start ? instantAt(date, rule.start, timeZone, "start") : startOfLocalDay(date, timeZone);
  const overnight = rule.start !== undefined && rule.end !== undefined && rule.end <= rule.start;
  const end = rule.end ? instantAt(overnight ? addDays(date, 1) : date, rule.end, timeZone, "end") : startOfLocalDay(addDays(date, 1), timeZone);
  return end > start ? { end, start } : null;
}

function dates(first: string, last: string) {
  const list: string[] = [];
  for (let date = first; date <= last; date = addDays(date, 1)) list.push(date);
  return list;
}

function merged(intervals: readonly { start: number; end: number }[]) {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const out: { start: number; end: number }[] = [];
  for (const interval of sorted) {
    const last = out[out.length - 1];
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else out.push({ ...interval });
  }
  return out;
}

function without(intervals: readonly { start: number; end: number }[], removed: readonly { start: number; end: number }[]) {
  let rest = [...intervals];
  for (const cut of removed) {
    rest = rest.flatMap((interval) => {
      if (cut.end <= interval.start || cut.start >= interval.end) return [interval];
      return [
        ...(cut.start > interval.start ? [{ end: cut.start, start: interval.start }] : []),
        ...(cut.end < interval.end ? [{ end: interval.end, start: cut.end }] : []),
      ];
    });
  }
  return rest;
}

// The local dates an `only` statement covers from today: its own dates, or
// DEFAULT_SEARCH_DAYS from its start (or today) when it names no end. Null when
// all of them are past.
function onlyDates(rule: TimeRule, today: string) {
  const first = rule.from && rule.from > today ? rule.from : today;
  const last = rule.to ?? addDays(rule.from && rule.from > today ? rule.from : today, DEFAULT_SEARCH_DAYS - 1);
  return last < first ? null : { first, last };
}

export function expandTimes(times: readonly TimeRule[], timeZone: string, now: Date): ExpandedTimes {
  const today = localParts(now.getTime(), timeZone).date;
  const only = times.filter((rule) => rule.effect === "only");
  const spans = only.map((rule) => onlyDates(rule, today)).filter((span) => span !== null);
  const searched = only.length
    ? merged(only.flatMap((rule) => {
        const span = onlyDates(rule, today);
        // The day before, for an overnight statement's tail into today.
        return span ? dates(addDays(span.first, -1), span.last).flatMap((date) => onDate(rule, date, timeZone) ?? []) : [];
      }))
    : [{ end: now.getTime() + DEFAULT_SEARCH_DAYS * 86_400_000, start: now.getTime() }];
  const first = spans.length ? spans.map((span) => span.first).sort()[0]! : today;
  // With `only` statements that all lie in the past nothing is searched, so the
  // preferences are read over today alone.
  const last = spans.length ? spans.map((span) => span.last).sort().at(-1)! : searched.length ? localParts(searched[0]!.end, timeZone).date : today;
  const over = (effect: TimeRule["effect"]) =>
    merged(times.filter((rule) => rule.effect === effect).flatMap((rule) => dates(addDays(first, -1), last).flatMap((date) => onDate(rule, date, timeZone) ?? [])));
  const asDates = (intervals: readonly { start: number; end: number }[]) => intervals.map((interval) => ({ end: new Date(interval.end), start: new Date(interval.start) }));
  const ahead = without(searched, over("exclude"))
    .map((interval) => ({ end: interval.end, start: Math.max(interval.start, now.getTime()) }))
    .filter((interval) => interval.end > interval.start);

  return { bounded: only.length > 0, lessPreferred: asDates(over("avoid")), preferred: asDates(over("prefer")), windows: asDates(ahead) };
}

// The end of the latest time the `only` statements allow, when every one of
// them names its last date; null when any is open-ended or there is none.
export function timesEnd(times: readonly TimeRule[], timeZone: string): Date | null {
  const only = times.filter((rule) => rule.effect === "only");
  if (only.length === 0 || only.some((rule) => !rule.to)) return null;
  const ends = only.map((rule) => {
    const overnight = rule.start !== undefined && rule.end !== undefined && rule.end <= rule.start;
    const date = overnight ? addDays(rule.to!, 1) : rule.to!;
    return rule.end ? instantAt(date, rule.end, timeZone, "end") : startOfLocalDay(addDays(rule.to!, 1), timeZone);
  });
  return new Date(Math.max(...ends));
}

export type TimesProblem = "past_window" | "too_short";

// Whether the `only` statements still leave a time ahead long enough for the
// meeting: past_window when every one of them lies wholly in the past,
// too_short when what is left is shorter than the meeting everywhere.
export function timesProblem(times: readonly TimeRule[], timeZone: string, now: Date, durationMinutes: number | null): TimesProblem | null {
  const only = times.filter((rule) => rule.effect === "only");
  if (only.length === 0) return null;
  const expanded = expandTimes(only, timeZone, now);
  if (expanded.windows.length === 0) {
    const today = localParts(now.getTime(), timeZone).date;
    return only.every((rule) => rule.to !== undefined && rule.to < today) ? "past_window" : "too_short";
  }
  const longest = Math.max(...expanded.windows.map((window) => window.end.getTime() - window.start.getTime()));
  return durationMinutes && longest < durationMinutes * 60_000 ? "too_short" : null;
}

// The clock bounds a broad time-of-day word is read as, said to the guest as an
// assumption (inferredTime).
export const PARTS_OF_DAY = {
  afternoon: { end: "18:00", start: "12:00" },
  morning: { end: "12:00", start: "09:00" },
} as const;

// What the model is told about the times field, wherever it sends one.
export const TIMES_FIELD_NOTE = [
  "times: when the meeting may happen, as statements in the requester's timezone, sent as the whole new list (read the current one first and keep what still holds; an empty list clears it).",
  "Each statement's fields all hold at once: from and to are local dates YYYY-MM-DD (inclusive), weekdays, and start and end are HH:MM clock times (an end at or before the start is on the next day; leave start or end out for the start or end of the day). Leave out whatever the guest left open.",
  "effect: only = search only there (several only statements add up); prefer and avoid = order the times found, never removing one; exclude = never offer those times.",
  "To narrow a time already stated, such as after 15:00 within next week, put the new condition into that statement rather than adding another only statement.",
  `Without an only statement the search covers the next ${DEFAULT_SEARCH_DAYS} days, so leave dates out when the guest names none; the service works out the days.`,
  `Broad words, read as an assumption the guest confirms: morning ${PARTS_OF_DAY.morning.start}–${PARTS_OF_DAY.morning.end}, afternoon ${PARTS_OF_DAY.afternoon.start}–${PARTS_OF_DAY.afternoon.end}.`,
].join(" ");
