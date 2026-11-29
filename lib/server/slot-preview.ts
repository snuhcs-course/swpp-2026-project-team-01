import type { RecommendedSlot, SlotPreview, SlotPreviewDay } from "../contracts/slot-preview";
import type { AnalysisEvidence } from "../contracts/analysis";
import { WEEKDAYS, type WeeklyWindow } from "../contracts/setup";
import { addDays, type BusyInterval, hostPreviewIntervals, localParts, startOfLocalDay } from "./feasibility";

type PreviewSettings = Pick<SlotPreview, "timezone" | "meetingMode" | "travelMode" | "place" | "durationMinutes" | "reviewRef"> & {
  readonly weeklyWindows: readonly WeeklyWindow[];
  readonly scheduleOverrides?: import("../contracts/setup").ScheduleOverrides;
  readonly bufferBeforeMinutes: number;
  readonly bufferAfterMinutes: number;
};

const clockMinutes = (clock: string) => {
  const [hour, minute] = clock.split(":").map(Number);
  return hour * 60 + minute;
};
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

// The preview has no requester yet. Recommend only host-feasible starts, with
// room inside an open range and different days before a second time on one day.
type TitlePattern = NonNullable<AnalysisEvidence["titlePatterns"]>[number];

export function recommendSlots(days: readonly SlotPreviewDay[], durationMinutes: number, patterns: readonly TitlePattern[] = []): readonly RecommendedSlot[] {
  const supported = patterns.filter(pattern => pattern.sampleSize >= 3 && pattern.distinctWeeks >= 2);
  const byDay = days.map(day => {
    const choices = day.open.flatMap(range => {
      const from = clockMinutes(range.start);
      const until = clockMinutes(range.end);
      const first = Math.ceil(from / 30) * 30;
      const starts: { start: number; room: number; patternScore: number; pattern: TitlePattern["kind"] | null }[] = [];
      for (let start = first; start + durationMinutes <= until; start += 30) {
        const matches = supported.flatMap(pattern => pattern.cells
          .filter(cell => cell.weekday === day.weekday && cell.startMinute === start && cell.count >= 2 && cell.distinctWeeks >= 2)
          .map(cell => ({ kind: pattern.kind, score: cell.count })));
        matches.sort((a, b) => b.score - a.score);
        starts.push({ start, room: Math.min(start - from, until - start - durationMinutes),
          patternScore: matches[0]?.score ?? 0, pattern: matches[0]?.kind ?? null });
      }
      return starts;
    });
    choices.sort((a, b) => b.patternScore - a.patternScore || b.room - a.room || a.start - b.start);
    return { date: day.date, choices };
  });
  byDay.sort((a, b) => (b.choices[0]?.patternScore ?? 0) - (a.choices[0]?.patternScore ?? 0)
    || (b.choices[0]?.room ?? -1) - (a.choices[0]?.room ?? -1) || a.date.localeCompare(b.date));
  const picked: RecommendedSlot[] = [];
  const seenDays = new Set<string>();
  for (const day of byDay) {
    const best = day.choices[0];
    if (!best) continue;
    picked.push({ date: day.date, start: clock(best.start), end: clock(best.start + durationMinutes),
      reason: best.pattern ? `${best.pattern}_pattern` : best.room >= 30 ? "room_around" : seenDays.size ? "another_day" : "available" });
    seenDays.add(day.date);
    if (picked.length === 3) return picked;
  }
  for (const day of byDay) {
    for (const choice of day.choices.slice(1)) {
      if (picked.length === 3) return picked;
      if (picked.some(slot => slot.date === day.date && Math.abs(clockMinutes(slot.start) - choice.start) < durationMinutes)) continue;
      picked.push({ date: day.date, start: clock(choice.start), end: clock(choice.start + durationMinutes),
        reason: choice.pattern ? `${choice.pattern}_pattern` : choice.room >= 30 ? "room_around" : "available" });
    }
  }
  return picked;
}

export function nextWeekRange(timezone: string, now: Date, week: "this_week" | "next_week" = "next_week") {
  const today = localParts(now.getTime(), timezone).date;
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const weekStart = addDays(today, (week === "this_week" ? 0 : 7) - weekday);
  return { weekStart, start: new Date(startOfLocalDay(weekStart, timezone)), end: new Date(startOfLocalDay(addDays(weekStart, 7), timezone)) };
}

export function computeSlotPreview(settings: PreviewSettings, busy: readonly BusyInterval[], now: Date, week: "this_week" | "next_week" = "next_week", patterns: readonly TitlePattern[] = []): SlotPreview {
  const { timezone } = settings;
  const range = nextWeekRange(timezone, now, week);
  const intervals = hostPreviewIntervals(settings, busy, { ...range, start: new Date(Math.max(range.start.getTime(), now.getTime())) }, settings.durationMinutes);
  const clock = (instant: number) => {
    const parts = localParts(instant, timezone);
    return `${String(Math.floor(parts.minute / 60)).padStart(2, "0")}:${String(parts.minute % 60).padStart(2, "0")}`;
  };
  const days = WEEKDAYS.map((weekday, index) => {
    const date = addDays(range.weekStart, index);
    const start = startOfLocalDay(date, timezone);
    const end = startOfLocalDay(addDays(date, 1), timezone);
    return { date, weekday, open: intervals.flatMap(interval => {
      const from = Math.max(start, interval.start);
      const until = Math.min(end, interval.end);
      return from < until ? [{ start: clock(from), end: until === end ? "24:00" : clock(until) }] : [];
    }) };
  });
  const open = days.flatMap(day => day.open);
  return {
    timezone, weekStart: range.weekStart, days, week, informational: week === "this_week",
    recommended: recommendSlots(days, settings.durationMinutes, patterns),
    grid: { start: open.length ? open.reduce((a, b) => a < b.start ? a : b.start, "24:00") : "10:00",
      end: open.length ? open.reduce((a, b) => a > b.end ? a : b.end, "00:00") : "20:00" },
    place: settings.place, meetingMode: settings.meetingMode, travelMode: settings.travelMode,
    durationMinutes: settings.durationMinutes, reviewRef: settings.reviewRef,
  };
}
