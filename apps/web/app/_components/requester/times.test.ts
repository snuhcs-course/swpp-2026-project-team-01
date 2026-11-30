import type { TimeRule } from "@lib/contracts/request";
import { describe, expect, it } from "vitest";
import { dayTimes, otherTimes, sameTimes, weeklyPreferences, withDayTimes, withWeeklyPreferences } from "./times";

const afterThree: TimeRule = { effect: "only", from: "2026-12-07", start: "15:00", to: "2026-12-13" };
const tuesday: TimeRule = { effect: "only", end: "12:00", from: "2026-12-01", start: "10:00", to: "2026-12-01" };
const mondays: TimeRule = { effect: "prefer", end: "18:00", start: "12:00", weekdays: ["monday"] };

describe("the times the cards edit", () => {
  it("edits free days and keeps every other statement", () => {
    const times = [tuesday, afterThree, mondays];
    expect(dayTimes(times)).toEqual([{ date: "2026-12-01", end: "12:00", start: "10:00" }]);
    expect(otherTimes(times)).toEqual([afterThree]);
    const next = withDayTimes(times, [{ date: "2026-12-02", end: "11:00", start: "09:00" }]);
    expect(next).toContainEqual(afterThree);
    expect(next).toContainEqual(mondays);
    expect(next).not.toContainEqual(tuesday);
  });

  it("edits weekly preferences and keeps every other statement", () => {
    const times = [afterThree, mondays];
    expect(weeklyPreferences(times)).toEqual([{ end: "18:00", start: "12:00", weekday: "monday" }]);
    expect(withWeeklyPreferences(times, [])).toEqual([afterThree]);
  });

  it("compares lists regardless of order and key order", () => {
    expect(sameTimes([tuesday, mondays], [{ ...mondays }, { to: "2026-12-01", start: "10:00", from: "2026-12-01", end: "12:00", effect: "only" }])).toBe(true);
    expect(sameTimes([tuesday], [afterThree])).toBe(false);
  });
});
