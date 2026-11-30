import type { TimeRule } from "@lib/contracts/request";
import type { WeeklyWindow } from "@lib/contracts/setup";

// The two kinds of statement the cards edit directly, within a request's times
// (TimeRule): a free time on one date, and a weekly preferred time. Saving one
// kind keeps every other statement as it is.

export type DayTime = { readonly date: string; readonly start: string; readonly end: string };

type DayRule = TimeRule & { readonly from: string; readonly start: string; readonly end: string };

function isDayTime(rule: TimeRule): rule is DayRule {
  return rule.effect === "only" && rule.from !== undefined && rule.from === rule.to && !rule.weekdays && rule.start !== undefined && rule.end !== undefined;
}

function isWeeklyPreference(rule: TimeRule): rule is TimeRule & { readonly weekdays: readonly [WeeklyWindow["weekday"]]; readonly start: string; readonly end: string } {
  return rule.effect === "prefer" && rule.weekdays?.length === 1 && !rule.from && !rule.to && rule.start !== undefined && rule.end !== undefined;
}

export function dayTimes(times: readonly TimeRule[]): DayTime[] {
  return times.filter(isDayTime).map((rule) => ({ date: rule.from, end: rule.end, start: rule.start }));
}

export function withDayTimes(times: readonly TimeRule[], days: readonly DayTime[]): TimeRule[] {
  return [...days.map(({ date, end, start }) => ({ effect: "only" as const, end, from: date, start, to: date })), ...times.filter((rule) => !isDayTime(rule))];
}

export function weeklyPreferences(times: readonly TimeRule[]): WeeklyWindow[] {
  return times.filter(isWeeklyPreference).map((rule) => ({ end: rule.end, start: rule.start, weekday: rule.weekdays[0] }));
}

export function withWeeklyPreferences(times: readonly TimeRule[], windows: readonly WeeklyWindow[]): TimeRule[] {
  return [...times.filter((rule) => !isWeeklyPreference(rule)), ...windows.map(({ end, start, weekday }) => ({ effect: "prefer" as const, end, start, weekdays: [weekday] }))];
}

// The statements other than the ones the card edits, which it shows as text.
export function otherTimes(times: readonly TimeRule[]): TimeRule[] {
  return times.filter((rule) => !isDayTime(rule) && !isWeeklyPreference(rule));
}

export function sameTimes(a: readonly TimeRule[], b: readonly TimeRule[]) {
  const key = (times: readonly TimeRule[]) => times.map((rule) => JSON.stringify(rule, Object.keys(rule).sort())).sort().join("|");
  return key(a) === key(b);
}
