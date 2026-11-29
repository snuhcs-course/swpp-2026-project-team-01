import { describe, expect, it } from "vitest";
import { bandWindows, complementSpans, gridClocks, MAX_ROOM_SPANS, mergeSpans, rangeDays, slotOverlaps, slotStart, spansOfSlots } from "./room-grid";

describe("the room meeting's grid", () => {
  it("draws the range's days and 30-minute rows from 08:00 to midnight", () => {
    expect(rangeDays("2026-12-28", "2027-01-02")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    const clocks = gridClocks();
    expect(clocks).toHaveLength(32);
    expect([clocks[0], clocks[1], clocks.at(-1)]).toEqual(["08:00", "08:30", "23:30"]);
    expect(slotStart("2026-12-07", "19:00", "Asia/Seoul")).toBe("2026-12-07T10:00:00.000Z");
    // A clock change that skips 02:30 leaves no slot there.
    expect(slotStart("2026-03-08", "02:30", "America/New_York")).toBeNull();
  });

  it("joins painted slots into runs and finds what they leave out", () => {
    const slots = ["2026-12-07T10:30:00.000Z", "2026-12-07T10:00:00.000Z", "2026-12-07T12:00:00.000Z"];
    expect(spansOfSlots(slots)).toEqual([
      { end: "2026-12-07T11:00:00.000Z", start: "2026-12-07T10:00:00.000Z" },
      { end: "2026-12-07T12:30:00.000Z", start: "2026-12-07T12:00:00.000Z" },
    ]);
    expect(mergeSpans([{ end: 5, start: 3 }, { end: 3, start: 1 }, { end: 9, start: 8 }])).toEqual([{ end: 5, start: 1 }, { end: 9, start: 8 }]);
    expect(complementSpans([{ end: 5, start: 3 }, { end: 12, start: 8 }], 0, 10)).toEqual([{ end: 3, start: 0 }, { end: 8, start: 5 }]);
    expect(complementSpans([], 0, 10)).toEqual([{ end: 10, start: 0 }]);
    expect(slotOverlaps("2026-12-07T10:00:00.000Z", [{ end: Date.parse("2026-12-07T10:10:00.000Z"), start: Date.parse("2026-12-07T09:00:00.000Z") }])).toBe(true);
    expect(slotOverlaps("2026-12-07T10:00:00.000Z", [{ end: Date.parse("2026-12-07T10:00:00.000Z"), start: Date.parse("2026-12-07T09:00:00.000Z") }])).toBe(false);
  });

  it("bounds an answer by what the grid can paint", () => {
    expect(bandWindows("2026-12-07", "2026-12-08", "Asia/Seoul")).toEqual([
      { end: Date.parse("2026-12-07T15:00:00.000Z"), start: Date.parse("2026-12-06T23:00:00.000Z") },
      { end: Date.parse("2026-12-08T15:00:00.000Z"), start: Date.parse("2026-12-07T23:00:00.000Z") },
    ]);
    // Every other slot of 31 days of 08:00 to midnight.
    expect(MAX_ROOM_SPANS).toBe(31 * (gridClocks().length / 2));
  });
});
