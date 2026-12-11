import { describe, expect, it } from "vitest";
import { FINAL_MEETING_LINES, LINE_PART_PATTERN, MEETING_LINE_PATTERN } from "./kakaotalk-outbox";

// The dedupe-key patterns the retry rules apply in SQL (host-kakaotalk-mac-relay
// design 10). They are plain POSIX patterns, read the same way here.
const meetingLine = (key: string) => new RegExp(MEETING_LINE_PATTERN).exec(key)?.slice(1, 3) ?? null;
const linePart = (key: string) => new RegExp(LINE_PART_PATTERN).exec(key)?.slice(1, 4) ?? null;

describe("the retry rules' dedupe keys", () => {
  const meeting = "0b5e2a4c-1d2e-4f3a-8b9c-0d1e2f3a4b5c";

  it("reads a room meeting's line and its meeting", () => {
    expect(meetingLine(`group-room:${meeting}:options:1-3`)).toEqual([meeting, "options"]);
    expect(meetingLine(`group-room:${meeting}:options:1-3:repost:${meeting}`)).toEqual([meeting, "options"]);
    expect(meetingLine(`group-room:${meeting}:introduction:2`)).toEqual([meeting, "introduction"]);
    expect(meetingLine(`group-room:${meeting}:done:4`)).toEqual([meeting, "done"]);
    expect(meetingLine(`group-room:${meeting}:claim-confirmed:9`)).toEqual([meeting, "claim-confirmed"]);
    expect(FINAL_MEETING_LINES).toEqual(["cancelled", "confirmed", "ended", "lapsed"]);
  });

  it("finds no meeting in a line keyed by the message it answers, or in a limited line", () => {
    expect(meetingLine("group-room:kickout:123")).toBeNull();
    expect(meetingLine("group-room:failed:123")).toBeNull();
    expect(meetingLine(`group-room:limited:${meeting}:no-option:123`)).toBeNull();
    expect(meetingLine("notice:awaiting_approval:x:v2")).toBeNull();
  });

  it("ties the later parts of a split line to its first part, which alone carries limited:", () => {
    // ROOM_LINES.replaced(introduction) is a limited line sent as several messages.
    expect(linePart(`group-room:limited:${meeting}:introduction:1`)).toEqual(["limited:", `${meeting}:introduction`, "1"]);
    expect(linePart(`group-room:${meeting}:introduction:2`)).toEqual([undefined, `${meeting}:introduction`, "2"]);
    expect(linePart(`group-room:${meeting}:introduction:3`)).toEqual([undefined, `${meeting}:introduction`, "3"]);
  });

  it("does not read a long number at the end of a key as a part", () => {
    expect(linePart("group-room:failed:12345678901234567890")).toBeNull();
    expect(linePart(`group-room:${meeting}:confirmed`)).toBeNull();
  });
});
