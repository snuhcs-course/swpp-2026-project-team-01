import { addDays, instantFromLocal } from "./timezone";

// The grid of a room meeting's shared link (group-chat-scheduling design 4,
// D4 and D15): the meeting's date range as day columns of 30-minute slots in
// the meeting's time zone, from 08:00 to midnight. A member who continues with
// Google sees their calendar's busy times filled in and may paint more times
// they cannot make; a member who paints without Google paints the times they
// can make, and every other time of the range counts as one they cannot.
// Slots are named by their start instant (an ISO string); a span is a run of
// slots, start inclusive and end exclusive.

export const ROOM_SLOT_MINUTES = 30;
export const ROOM_SLOT_MS = ROOM_SLOT_MINUTES * 60_000;
// The drawn hours. A painted answer leaves every time outside them unpainted,
// so it counts as one the member cannot make.
export const ROOM_GRID_HOURS: readonly [number, number] = [8, 24];
// The most separate runs a real answer can paint: the grid draws 32 slots a
// day (08:00 to midnight), whose runs, merged, number at most 16 (every other
// slot), over the longest range of 31 days. The gaps between them, which a
// painted answer stores, are at most one more.
export const MAX_ROOM_SPANS = 31 * 16;

/** Each day's drawn hours as instants, from 08:00 to the next local midnight; a span must lie inside one. */
export function bandWindows(rangeStartDay: string, rangeEndDay: string, timeZone: string): MsSpan[] {
  return rangeDays(rangeStartDay, rangeEndDay).flatMap((day) => {
    const start = slotStart(day, `${String(ROOM_GRID_HOURS[0]).padStart(2, "0")}:00`, timeZone);
    const end = slotStart(addDays(day, 1), "00:00", timeZone);
    return start && end ? [{ end: Date.parse(end), start: Date.parse(start) }] : [];
  });
}

export type RoomSpan = { readonly start: string; readonly end: string };
export type MsSpan = { readonly start: number; readonly end: number };

/** The local dates from start to end, both included. */
export function rangeDays(start: string, end: string) {
  const days: string[] = [];
  for (let day = start; day <= end && days.length < 31; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The grid's rows as local clocks ("08:00", "08:30", … "23:30"). */
export function gridClocks(hours: readonly [number, number] = ROOM_GRID_HOURS) {
  const clocks: string[] = [];
  for (let minute = hours[0] * 60; minute < hours[1] * 60; minute += ROOM_SLOT_MINUTES) {
    clocks.push(`${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`);
  }
  return clocks;
}

/** The slot a local date and clock name, or null where a clock change skips that time. */
export function slotStart(day: string, clock: string, timeZone: string) {
  return instantFromLocal(day, clock, timeZone);
}

/** Spans sorted by start, with overlapping and touching ones joined. */
export function mergeSpans(spans: readonly MsSpan[]): MsSpan[] {
  const sorted = [...spans].filter((span) => span.end > span.start).sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: { start: number; end: number }[] = [];
  for (const span of sorted) {
    const last = merged.at(-1);
    if (last && span.start <= last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ end: span.end, start: span.start });
  }
  return merged;
}

/** The runs of the given slots, merged. */
export function spansOfSlots(starts: Iterable<string>): RoomSpan[] {
  const spans = [...starts].map((start) => Date.parse(start)).filter(Number.isFinite).map((start) => ({ end: start + ROOM_SLOT_MS, start }));
  return mergeSpans(spans).map((span) => ({ end: new Date(span.end).toISOString(), start: new Date(span.start).toISOString() }));
}

/** The parts of [from, to) that no span covers. */
export function complementSpans(spans: readonly MsSpan[], from: number, to: number): MsSpan[] {
  const gaps: MsSpan[] = [];
  let cursor = from;
  for (const span of mergeSpans(spans)) {
    if (span.end <= cursor) continue;
    if (span.start >= to) break;
    if (span.start > cursor) gaps.push({ end: Math.min(span.start, to), start: cursor });
    cursor = Math.max(cursor, span.end);
  }
  if (cursor < to) gaps.push({ end: to, start: cursor });
  return gaps;
}

/** Whether a slot shares any time with a span. */
export function slotOverlaps(start: string, spans: readonly MsSpan[]) {
  const begin = Date.parse(start);
  const end = begin + ROOM_SLOT_MS;
  return spans.some((span) => span.start < end && begin < span.end);
}

/** Spans as milliseconds, dropping any that do not parse. */
export function msSpans(spans: readonly RoomSpan[]): MsSpan[] {
  return spans
    .map((span) => ({ end: Date.parse(span.end), start: Date.parse(span.start) }))
    .filter((span) => Number.isFinite(span.start) && Number.isFinite(span.end) && span.end > span.start);
}
