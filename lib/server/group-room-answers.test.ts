import { describe, expect, it } from "vitest";
import { ROOM_EVENT_TITLE_LENGTH, ROOM_EVENT_TITLE_LIMIT } from "../contracts/group-meeting";
import type { ListedTime } from "./group-participants";
import { roomEvents } from "./group-room-answers";

// The events on a room meeting member's own grid (group-chat-scheduling design
// 4, "As built (2026-12-02)"): one entry per start and end, named by the
// titles of the events it stands for.

const at = (clock: string) => Date.parse(`2026-12-07T${clock}:00+09:00`);

function time(start: string, end: string, title: string | null | undefined, source: "calendar" | "stated" = "calendar"): ListedTime {
  const startAt = at(start);
  const endAt = at(end);
  return {
    allDay: false,
    end: new Date(endAt).toISOString(),
    endAt,
    place: null,
    source,
    start: new Date(startAt).toISOString(),
    startAt,
    ...(title === undefined ? {} : { title }),
  };
}

describe("a room meeting member's calendar events", () => {
  it("merges events of the same start and end into one entry that carries each distinct title once", () => {
    const events = roomEvents([
      time("19:00", "21:00", "동아리 회식"),
      time("19:00", "21:00", "스터디"),
      time("19:00", "21:00", "동아리 회식"),
      time("19:00", "21:00", null),
      time("20:00", "21:00", "겹치는 약속"),
    ]);
    expect(events).toEqual([
      { end: new Date(at("21:00")).toISOString(), start: new Date(at("19:00")).toISOString(), titles: ["동아리 회식", "스터디"] },
      { end: new Date(at("21:00")).toISOString(), start: new Date(at("20:00")).toISOString(), titles: ["겹치는 약속"] },
    ]);
  });

  it("gives an untitled event no title, and leaves out the times the member stated", () => {
    expect(roomEvents([time("09:00", "10:00", null), time("11:00", "12:00", "  ​ "), time("13:00", "14:00", "말한 일정", "stated")])).toEqual([
      { end: new Date(at("10:00")).toISOString(), start: new Date(at("09:00")).toISOString(), titles: [] },
      { end: new Date(at("12:00")).toISOString(), start: new Date(at("11:00")).toISOString(), titles: [] },
    ]);
  });

  it("cleans titles as room text and bounds their number and length", () => {
    const many = Array.from({ length: ROOM_EVENT_TITLE_LIMIT + 2 }, (_, index) => time("09:00", "10:00", `일정 ${index + 1}`));
    const [first] = roomEvents([...many, time("09:00", "10:00", "‮뒤집힌\n제목\t")]);
    expect(first!.titles).toEqual(["일정 1", "일정 2", "일정 3", "일정 4", "일정 5"]);
    expect(roomEvents([time("09:00", "10:00", "‮뒤집힌\n제목\t")])[0]!.titles).toEqual(["뒤집힌 제목"]);

    const long = "가".repeat(ROOM_EVENT_TITLE_LENGTH + 20);
    const [cut] = roomEvents([time("09:00", "10:00", long)])[0]!.titles;
    expect(Array.from(cut!)).toHaveLength(ROOM_EVENT_TITLE_LENGTH);
    expect(cut!.endsWith("…")).toBe(true);
    const exact = "나".repeat(ROOM_EVENT_TITLE_LENGTH);
    expect(roomEvents([time("09:00", "10:00", exact)])[0]!.titles).toEqual([exact]);
  });
});
