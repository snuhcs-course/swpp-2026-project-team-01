import { describe, expect, it } from "vitest";
import type { DbMessage } from "./kakao-db.ts";
import { expectedRun, matchingWindows, NEWEST_SHOWN, RECENT_MESSAGES, type WindowMessage, windowMayShow, windowShows } from "./room-check.ts";

// The room check's window matching (group-chat-scheduling design 10): which
// opened chat window, among the rows with a room's label, shows what the
// database holds for the room. The account is 900000001; Kim and Park are
// members, and Kim also goes by a friend nickname.

const ACCOUNT = "900000001";
const KIM = "900000003";
const PARK = "900000004";
const names = new Map([
  [KIM, ["김민지", "민지"]],
  [PARK, ["박서준"]],
]);
const namesOf = (userId: string) => names.get(userId) ?? [];

let log = 3_990_000_000_000_000_000n;
function message(authorId: string, text: string, type = 1): DbMessage {
  log += 1000n;
  return { authorId, chatId: "100000000000010", logId: log.toString(), sentAt: 1_795_700_000, text, type };
}

// What a window shows for database messages: the account's own with no
// sender, a member's under the first of their names.
const shown = (messages: readonly DbMessage[]): WindowMessage[] =>
  messages
    .filter((entry) => entry.type === 1)
    .map((entry) => ({ sender: entry.authorId === ACCOUNT ? null : (namesOf(entry.authorId)[0] ?? ""), text: entry.text }));

function run(messages: readonly DbMessage[], answersLogId: string | null) {
  const expected = expectedRun(messages, ACCOUNT, namesOf, answersLogId);
  if ("problem" in expected) throw new Error(expected.problem);
  return expected.run;
}

describe("a post or leave that answers a message", () => {
  const room = [
    message(PARK, "다음 주 언제 돼?"),
    message(KIM, "화요일 저녁"),
    message(PARK, "나도 화요일"),
    message(KIM, "/kickout"),
    message(ACCOUNT, "타임래빗이 이 방에서 나갈게요."),
  ];
  const kickout = room[3]!.logId;

  it("needs the answered message, the two before it and every one after it, at the window's end", () => {
    expect(run(room, kickout).map((entry) => entry.text)).toEqual(["화요일 저녁", "나도 화요일", "/kickout", "타임래빗이 이 방에서 나갈게요."]);
    expect(windowShows(shown(room), run(room, kickout))).toBe(true);
    // A window that also shows older messages still ends with the run.
    expect(windowShows([{ sender: "박서준", text: "옛날 얘기" }, ...shown(room)], run(room, kickout))).toBe(true);
  });

  it("does not match another room whose newest message copies the one being answered", () => {
    // The hostile room has the same label, a member with Kim's name, and ends
    // with the same "/kickout" and the account's same goodbye.
    const copy: WindowMessage[] = [
      { sender: "박서준", text: "아무 말" },
      { sender: "김민지", text: "다른 말" },
      { sender: "박서준", text: "또 다른 말" },
      { sender: "김민지", text: "/kickout" },
      { sender: null, text: "타임래빗이 이 방에서 나갈게요." },
    ];
    expect(windowShows(copy, run(room, kickout))).toBe(false);
    expect(matchingWindows([copy, shown(room)], run(room, kickout))).toEqual([1]);
  });

  it("matches neither window, or both, when a copy is the whole run: the relay then acts in none", () => {
    // Copied message for message, the two windows cannot be told apart.
    expect(matchingWindows([shown(room), shown(room)], run(room, kickout))).toEqual([0, 1]);
    // The real room's window scrolled away from its newest messages: only the copy would match.
    const scrolled = shown(room).slice(0, 2);
    expect(matchingWindows([scrolled], run(room, kickout))).toEqual([]);
  });

  it("needs every message after the answered one, so a window that missed one does not match", () => {
    const later = [...room, message(PARK, "잘 가")];
    expect(windowShows(shown(room), run(later, kickout))).toBe(false);
    expect(windowShows(shown(later), run(later, kickout))).toBe(true);
  });

  it("matches a sender by any of the member's names, and the account's own messages by showing none", () => {
    const window = shown(room).map((entry) => (entry.sender === "김민지" ? { ...entry, sender: "민지" } : entry));
    expect(windowShows(window, run(room, kickout))).toBe(true);
    // The same text under another member's name is another message.
    const other = shown(room).map((entry) => (entry.text === "/kickout" ? { ...entry, sender: "박서준" } : entry));
    expect(windowShows(other, run(room, kickout))).toBe(false);
    // The goodbye shown under a member's name is not the account's.
    const forged = shown(room).map((entry) => (entry.sender === null ? { ...entry, sender: "김민지" } : entry));
    expect(windowShows(forged, run(room, kickout))).toBe(false);
  });

  it("checks nothing for a log ID that is not among the room's newest text messages", () => {
    expect(expectedRun(room, ACCOUNT, namesOf, "3990000000000000001")).toEqual({ problem: "the message being answered is not among the room's newest messages" });
    // A picture's log ID is not a text message the window can show.
    const picture = message(KIM, "", 2);
    expect("problem" in expectedRun([...room, picture], ACCOUNT, namesOf, picture.logId)).toBe(true);
  });

  it("skips anything but text on both sides", () => {
    const withPicture = [...room.slice(0, 4), message(PARK, "", 2), room[4]!];
    expect(windowShows(shown(withPicture), run(withPicture, kickout))).toBe(true);
  });

  it("takes fewer messages before the answered one when the room has fewer", () => {
    const first = [message(KIM, "/kickout")];
    expect(run(first, first[0]!.logId)).toHaveLength(1);
    expect(windowShows(shown(first), run(first, first[0]!.logId))).toBe(true);
  });
});

describe("a post that answers no message", () => {
  const room = [message(PARK, "타임래빗, 다음 주 스터디 잡아줘"), message(ACCOUNT, "링크 열어 주세요"), message(KIM, "누가 열었어?"), message(ACCOUNT, "주최자가 정해졌어요")];

  it("needs the room's three newest text messages, in order, at the window's end", () => {
    expect(run(room, null).map((entry) => entry.text)).toEqual(["링크 열어 주세요", "누가 열었어?", "주최자가 정해졌어요"]);
    expect(run(room, null)).toHaveLength(NEWEST_SHOWN);
    expect(windowShows(shown(room), run(room, null))).toBe(true);
    // Out of order, or with the newest missing, is another window.
    const swapped = [...shown(room)];
    [swapped[2], swapped[3]] = [swapped[3]!, swapped[2]!];
    expect(windowShows(swapped, run(room, null))).toBe(false);
    expect(windowShows(shown(room).slice(0, 3), run(room, null))).toBe(false);
  });

  it("does not match a room whose newest message alone is the same", () => {
    const copy: WindowMessage[] = [
      { sender: "박서준", text: "다른 방" },
      { sender: "김민지", text: "다른 말" },
      { sender: null, text: "주최자가 정해졌어요" },
    ];
    expect(matchingWindows([copy, shown(room)], run(room, null))).toEqual([1]);
  });

  it("needs a window with no text message for a room whose every message was read and none is text (design 14)", () => {
    // A room the account was just invited into: the invitation's feed line, and a picture.
    const invited = [message(KIM, '{"feedType":1}', 0), message(PARK, "", 2)];
    expect(run(invited, null)).toEqual([]);
    expect(windowShows([], run(invited, null))).toBe(true);
    expect(windowMayShow([], run(invited, null))).toBe(true);
    expect(windowShows([{ sender: "김민지", text: "옛날 얘기" }], run(invited, null))).toBe(false);
    expect(windowMayShow([{ sender: "", text: "옛날 얘기" }], run(invited, null))).toBe(false);
    expect(matchingWindows([[{ sender: "박서준", text: "다른 방" }], []], run(invited, null))).toEqual([1]);
    // A message that answers the feed line checks nothing: only text is answered.
    expect(expectedRun(invited, ACCOUNT, namesOf, invited[0]!.logId)).toEqual({ problem: "the message being answered is not among the room's newest messages" });
  });

  it("has nothing to check by in a room with no message, or with more messages than were read and none of them text", () => {
    expect(expectedRun([], ACCOUNT, namesOf, null)).toEqual({ problem: "the room has no message to check by" });
    const pictures = Array.from({ length: RECENT_MESSAGES }, () => message(KIM, "", 2));
    expect(expectedRun(pictures, ACCOUNT, namesOf, null)).toEqual({ problem: "the room has no message to check by" });
  });
});
