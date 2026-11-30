import { expect, it } from "vitest";
import { computeSlotPreview, recommendSlots } from "./slot-preview";
import { STARTER_DEFAULTS } from "../contracts/setup";

it("shows all next week's ranges, removing busy time with buffers and short gaps", () => {
  const preview = computeSlotPreview({
    timezone: "Asia/Seoul", weeklyWindows: STARTER_DEFAULTS.weeklyWindows,
    durationMinutes: 30, bufferBeforeMinutes: 10, bufferAfterMinutes: 10,
    meetingMode: "online", travelMode: null, place: null, reviewRef: "ABCD1234",
  }, [{ start: Date.parse("2026-11-16T03:00:00Z"), end: Date.parse("2026-11-16T04:00:00Z"),
    allDay: false, meeting: false, endpoint: { kind: "unknown", reason: "no_location" } }], new Date("2026-11-09T12:00:00Z"));
  expect(preview.weekStart).toBe("2026-11-16");
  expect(preview.days).toHaveLength(7);
  expect(preview.days[0]?.open).toEqual([{ start: "10:00", end: "11:45" }, { start: "13:15", end: "20:00" }]);
  expect(preview.days[4]?.open).toEqual([{ start: "10:00", end: "20:00" }]);
  expect(preview.days[5]?.open).toEqual([]);
});

it("uses the host's Monday, even when UTC is still Sunday, and excludes all-day busy time", () => {
  const preview = computeSlotPreview({ timezone: "Asia/Seoul", weeklyWindows: STARTER_DEFAULTS.weeklyWindows,
    durationMinutes: 30, bufferBeforeMinutes: 0, bufferAfterMinutes: 0, meetingMode: "online", travelMode: null, place: null, reviewRef: "ABCD1234",
  }, [{ start: Date.parse("2026-11-22T15:00:00Z"), end: Date.parse("2026-11-23T15:00:00Z"), allDay: true, meeting: false, endpoint: { kind: "unknown", reason: "no_location" } }], new Date("2026-11-15T16:00:00Z"));
  expect(preview.weekStart).toBe("2026-11-23");
  expect(preview.days[0]?.open).toEqual([]);
});

it("splits overnight availability at midnight and leaves gaps shorter than the meeting closed", () => {
  const settings = { timezone: "UTC", weeklyWindows: [{ weekday: "monday" as const, start: "22:00", end: "02:00" }],
    durationMinutes: 60, bufferBeforeMinutes: 0, bufferAfterMinutes: 0, meetingMode: "online" as const, travelMode: null, place: null, reviewRef: "ABCD1234" };
  const preview = computeSlotPreview(settings, [], new Date("2026-11-09T12:00:00Z"));
  expect(preview.days.slice(0, 2).map(day => day.open)).toEqual([[{ start: "22:00", end: "24:00" }], [{ start: "00:00", end: "02:00" }]]);
  expect(computeSlotPreview({ ...settings, weeklyWindows: [{ weekday: "monday", start: "10:00", end: "10:45" }] }, [], new Date("2026-11-09T12:00:00Z")).days[0]?.open).toEqual([]);
});

it("uses feasibility's rule that an ambiguous DST boundary has no open window", () => {
  const preview = computeSlotPreview({ timezone: "America/New_York", weeklyWindows: [{ weekday: "sunday", start: "01:30", end: "02:30" }],
    durationMinutes: 30, bufferBeforeMinutes: 0, bufferAfterMinutes: 0, meetingMode: "online", travelMode: null, place: null, reviewRef: "ABCD1234",
  }, [], new Date("2026-10-25T12:00:00Z"));
  expect(preview.weekStart).toBe("2026-10-26");
  expect(preview.days[6]?.open).toEqual([]);
});

it("recommends meeting-length times on separate days inside genuinely open ranges", () => {
  const days = [
    { date: "2026-11-30", weekday: "monday" as const, open: [{ start: "10:00", end: "13:00" }] },
    { date: "2026-12-01", weekday: "tuesday" as const, open: [{ start: "10:00", end: "11:30" }] },
    { date: "2026-12-02", weekday: "wednesday" as const, open: [{ start: "16:00", end: "18:00" }] },
  ];
  expect(recommendSlots(days, 60)).toEqual([
    { date: "2026-11-30", start: "11:00", end: "12:00", reason: "room_around" },
    { date: "2026-12-02", start: "16:30", end: "17:30", reason: "room_around" },
    { date: "2026-12-01", start: "10:00", end: "11:00", reason: "another_day" },
  ]);
  expect(recommendSlots([{ ...days[0]!, open: [{ start: "10:15", end: "10:45" }] }], 60)).toEqual([]);
});

it("prefers a repeated past conversation time only when that start is open", () => {
  const days = [
    { date: "2026-11-30", weekday: "monday" as const, open: [{ start: "10:00", end: "14:00" }] },
    { date: "2026-12-01", weekday: "tuesday" as const, open: [{ start: "14:00", end: "16:30" }] },
  ];
  const pattern = [{ kind: "coffee_chat" as const, sampleSize: 3, distinctWeeks: 3,
    cells: [{ weekday: "tuesday" as const, startMinute: 15 * 60, count: 3, distinctWeeks: 3 }] }];
  expect(recommendSlots(days, 30, pattern)[0]).toEqual({
    date: "2026-12-01", start: "15:00", end: "15:30", reason: "coffee_chat_pattern",
  });
  expect(recommendSlots([{ ...days[1]!, open: [{ start: "14:00", end: "14:30" }] }], 30, pattern)[0]?.reason).not.toBe("coffee_chat_pattern");
  expect(recommendSlots(days, 30, [{ ...pattern[0]!, sampleSize: 2 }])[0]?.reason).not.toBe("coffee_chat_pattern");
  expect(recommendSlots(days, 30, [{ ...pattern[0]!, cells: [{ ...pattern[0]!.cells[0]!, distinctWeeks: 1 }] }])[0]?.reason).not.toBe("coffee_chat_pattern");
});
