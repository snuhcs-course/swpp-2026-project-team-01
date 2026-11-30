import { describe, expect, it } from "vitest";
import { type TimeRule, timeRuleText } from "../contracts/request";
import { DEFAULT_SEARCH_DAYS, expandTimes, timesEnd, timesProblem } from "./time-rules";

const SEOUL = "Asia/Seoul";
// Monday 30 November 2026, 09:00 in Seoul.
const NOW = new Date("2026-11-30T00:00:00Z");
const iso = (window: { start: Date; end: Date }) => [window.start.toISOString(), window.end.toISOString()];

describe("expandTimes", () => {
  it("searches the next two weeks when no statement bounds the search", () => {
    const expanded = expandTimes([], SEOUL, NOW);
    expect(expanded.bounded).toBe(false);
    expect(expanded.windows.map(iso)).toEqual([[NOW.toISOString(), new Date(NOW.getTime() + DEFAULT_SEARCH_DAYS * 86_400_000).toISOString()]]);
  });

  it("searches nothing, without failing, when every only statement is past", () => {
    const times: TimeRule[] = [
      { effect: "only", from: "2026-11-20", to: "2026-11-21" },
      { effect: "prefer", start: "12:00", end: "18:00" },
    ];
    const expanded = expandTimes(times, SEOUL, NOW);
    expect(expanded.bounded).toBe(true);
    expect(expanded.windows).toEqual([]);
  });

  it("narrows a stated week to after 15:00 on every one of its days", () => {
    // "다다음주 중에" then "15시 이후로 다시 찾아줘": one statement with both.
    const times: TimeRule[] = [{ effect: "only", from: "2026-12-07", to: "2026-12-13", start: "15:00" }];
    const { windows } = expandTimes(times, SEOUL, NOW);
    expect(windows).toHaveLength(7);
    expect(iso(windows[0]!)).toEqual(["2026-12-07T06:00:00.000Z", "2026-12-07T15:00:00.000Z"]);
    expect(iso(windows[6]!)).toEqual(["2026-12-13T06:00:00.000Z", "2026-12-13T15:00:00.000Z"]);
  });

  it("applies a clock range with no dates to every day of the default range, from now", () => {
    const { bounded, windows } = expandTimes([{ effect: "only", start: "15:00" }], SEOUL, NOW);
    expect(bounded).toBe(true);
    expect(windows).toHaveLength(DEFAULT_SEARCH_DAYS);
    expect(iso(windows[0]!)).toEqual(["2026-11-30T06:00:00.000Z", "2026-11-30T15:00:00.000Z"]);
  });

  it("starts at now inside a time already under way", () => {
    const { windows } = expandTimes([{ effect: "only", from: "2026-11-30", to: "2026-11-30", start: "08:00", end: "10:00" }], SEOUL, NOW);
    expect(windows.map(iso)).toEqual([["2026-11-30T00:00:00.000Z", "2026-11-30T01:00:00.000Z"]]);
  });

  it("leaves excluded days out of the search, also without an only statement", () => {
    const { windows } = expandTimes([{ effect: "exclude", weekdays: ["monday"] }], SEOUL, NOW);
    const mondays = (window: { start: Date; end: Date }) =>
      ["2026-11-30", "2026-12-07"].some((date) => {
        const start = Date.parse(`${date}T00:00:00+09:00`);
        return window.start.getTime() < start + 86_400_000 && window.end.getTime() > start;
      });
    expect(windows.length).toBeGreaterThan(0);
    expect(windows.some(mondays)).toBe(false);
  });

  it("turns weekday preferences into dated intervals, overnight included", () => {
    const { preferred, windows } = expandTimes(
      [{ effect: "only", from: "2026-11-30", to: "2026-12-01" }, { effect: "prefer", weekdays: ["monday"], start: "23:00", end: "02:00" }],
      SEOUL,
      NOW,
    );
    expect(windows).toHaveLength(1);
    expect(preferred.map(iso)).toContainEqual(["2026-11-30T14:00:00.000Z", "2026-11-30T17:00:00.000Z"]);
  });

  it("keeps avoided times in the search and only orders them", () => {
    const { lessPreferred, windows } = expandTimes([{ effect: "avoid", weekdays: ["monday"] }], SEOUL, NOW);
    expect(windows.map(iso)).toEqual(expandTimes([], SEOUL, NOW).windows.map(iso));
    expect(lessPreferred.length).toBeGreaterThan(0);
  });

  it("moves a clock time a daylight-saving change skips to the next one that exists", () => {
    const { windows } = expandTimes([{ effect: "only", from: "2027-03-14", to: "2027-03-14", start: "02:30", end: "04:00" }], "America/New_York", new Date("2027-03-01T00:00:00Z"));
    // 03:00 EDT is 07:00 UTC.
    expect(iso(windows[0]!)).toEqual(["2027-03-14T07:00:00.000Z", "2027-03-14T08:00:00.000Z"]);
  });
});

describe("timesEnd and timesProblem", () => {
  it("ends at the last allowed time only when every only statement names its last date", () => {
    expect(timesEnd([{ effect: "only", from: "2026-12-07", to: "2026-12-13", start: "15:00", end: "18:00" }], SEOUL)?.toISOString()).toBe("2026-12-13T09:00:00.000Z");
    expect(timesEnd([{ effect: "only", start: "15:00" }], SEOUL)).toBeNull();
    expect(timesEnd([{ effect: "prefer", to: "2026-12-13" }], SEOUL)).toBeNull();
  });

  it("names a past range and one too short for the meeting", () => {
    expect(timesProblem([{ effect: "only", from: "2026-11-20", to: "2026-11-21" }], SEOUL, NOW, 30)).toBe("past_window");
    expect(timesProblem([{ effect: "only", from: "2026-12-01", to: "2026-12-01", start: "10:00", end: "10:30" }], SEOUL, NOW, 60)).toBe("too_short");
    expect(timesProblem([{ effect: "only", from: "2026-12-01", to: "2026-12-01", start: "10:00", end: "11:00" }], SEOUL, NOW, 60)).toBeNull();
  });
});

describe("timeRuleText", () => {
  it("shows each date with its weekday, so a day off by one is visible", () => {
    const week: TimeRule = { effect: "only", from: "2026-12-07", to: "2026-12-13", start: "15:00" };
    expect(timeRuleText(week)).toBe("Only Mon 2026-12-07 to Sun 2026-12-13, from 15:00");
    expect(timeRuleText(week, { language: "ko", effect: false })).toBe("12월 7일(월)~12월 13일(일) 15:00 이후");
    expect(timeRuleText({ effect: "avoid", weekdays: ["monday"] })).toBe("Rather not Mon");
  });
});
