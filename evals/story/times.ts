import type { TimeRuleEffect } from "../../lib/contracts/request";

// Checks on a request's times (TimeRule) for the evals: whether some statement
// with the effect covers a local date, or a weekday, with the clock range given.
// A statement may name the date itself, a range around it or its weekday; a
// missing clock is the start or end of the day, as 00:00 and 23:59 also are.

type Rule = { effect?: string; from?: string; to?: string; weekdays?: string[]; start?: string; end?: string };
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function rules(times: unknown): Rule[] {
  return Array.isArray(times) ? (times.filter((rule) => typeof rule === "object" && rule !== null) as Rule[]) : [];
}

function sameClock(rule: Rule, start?: string, end?: string) {
  const ruleEnd = rule.end === undefined || rule.end === "23:59" ? "24:00" : rule.end;
  const wantedEnd = end === "23:59" ? "24:00" : end;
  return (start === undefined || (rule.start ?? "00:00") === start) && (wantedEnd === undefined || ruleEnd === wantedEnd);
}

export function coversDate(times: unknown, effect: TimeRuleEffect, date: string, start?: string, end?: string) {
  const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]!;
  return rules(times).some((rule) =>
    rule.effect === effect &&
    (!rule.from || rule.from <= date) &&
    (!rule.to || date <= rule.to) &&
    (!rule.weekdays || rule.weekdays.includes(weekday)) &&
    sameClock(rule, start, end));
}

// day: 0 for Sunday to 6 for Saturday, as Date.getUTCDay counts.
export function coversWeekday(times: unknown, effect: TimeRuleEffect, day: number, start?: string, end?: string) {
  return rules(times).some((rule) => {
    if (rule.effect !== effect || !sameClock(rule, start, end)) return false;
    if (rule.weekdays) return rule.weekdays.includes(WEEKDAYS[day]!);
    return rule.from !== undefined && rule.from === rule.to && new Date(`${rule.from}T00:00:00Z`).getUTCDay() === day;
  });
}

// The statements with one effect, for comparing before and after.
export function withEffect(times: unknown, effect: TimeRuleEffect) {
  return JSON.stringify(rules(times).filter((rule) => rule.effect === effect));
}
