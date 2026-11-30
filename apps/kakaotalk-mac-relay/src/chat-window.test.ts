import { describe, expect, it } from "vitest";
import { type AxNode, confirmButtons, inputField, LEAVE_TITLES, MENU_TITLES, menuItems, messageTable, OPEN_ITEM, SEND_TITLES, windowButtons, windowMessages } from "./chat-window.ts";
import { expectedRun, windowShows } from "./room-check.ts";
import { RECORDED } from "./testing.ts";

// The chat window recorded on the Mac mini on 2026-11-30 (KakaoTalk 26.10.0,
// English): a group of five, with a feed line, three dates, 22 text messages
// from the account and two members, and the window's menu shown once. Kim
// wrote messages 1, 3, 4, 6, 7, 9, 11, 15, 17 and 19; Park 10, 13 and 21; the
// account the rest. Message 7 follows message 6 in one run, so it shows no name.

const window = RECORDED.chatWindow();
const KIM = "김민지";
const PARK = "박서준";

describe("the recorded chat window", () => {
  it("is titled with the chat-list label", () => {
    expect(window.AXTitle).toBe("테스트 그룹");
  });

  it("holds every loaded row in one table, on screen or not", () => {
    const table = messageTable(window)!;
    const rows = (table.children ?? []).filter((row) => row.AXRole === "AXRow");
    expect(rows).toHaveLength(27);
    // Most rows are above the window's top edge, and are read all the same.
    expect(rows.filter((row) => (row.frame?.[1] ?? 0) < 0).length).toBeGreaterThan(10);
  });

  it("gives its text messages oldest first, each with its sender", () => {
    const messages = windowMessages(window)!;
    expect(messages.map((message) => message.text.split(" ").slice(0, 2).join(" "))).toEqual(Array.from({ length: 22 }, (_, index) => `메시지 ${index + 1}`));
    const by = (sender: string | null) => messages.flatMap((message, index) => (message.sender === sender ? [index + 1] : []));
    expect(by(KIM)).toEqual([1, 3, 4, 6, 7, 9, 11, 15, 17, 19]);
    expect(by(PARK)).toEqual([10, 13, 21]);
    expect(by(null)).toEqual([2, 5, 8, 12, 14, 16, 18, 20, 22]);
  });

  it("leaves out the feed line and the dates", () => {
    const texts = windowMessages(window)!.map((message) => message.text);
    expect(texts.some((text) => text.includes("invited"))).toBe(false);
    expect(texts.some((text) => text.includes("2026"))).toBe(false);
  });

  it("names a member's next message in a run by the name above it", () => {
    const table = messageTable(window)!;
    const cells = (table.children ?? []).map((row) => row.children?.[0]);
    const next = cells.find((cell) => cell?.children?.[0]?.AXValue === "메시지 7")!;
    // The row itself shows no name and no profile picture.
    expect(next.children?.some((part) => part.AXRole === "AXButton" || part.AXValue === KIM)).toBe(false);
    expect(windowMessages(window)![6]).toEqual({ sender: KIM, text: "메시지 7" });
  });

  it("keeps a message's whole text when it holds a link", () => {
    expect(windowMessages(window)![7]).toEqual({ sender: null, text: "메시지 8 findmeatime.com 에서 볼 수 있어요." });
  });

  it("passes the room check against the messages the database would hold", () => {
    const ACCOUNT = "900000001";
    const authors = new Map([
      [KIM, "900000003"],
      [PARK, "900000004"],
    ]);
    const names = new Map([...authors].map(([name, userId]) => [userId, [name]]));
    const shown = windowMessages(window)!;
    const rows = shown.map((message, index) => ({
      authorId: message.sender === null ? ACCOUNT : authors.get(message.sender)!,
      chatId: "100000000000002",
      logId: String(3_990_000_000_000_000_000n + BigInt(index)),
      sentAt: 1_795_700_000 + index,
      text: message.text,
      type: 1,
    }));
    const expected = expectedRun(rows, ACCOUNT, (userId) => names.get(userId) ?? [], rows[20]!.logId);
    if ("problem" in expected) throw new Error(expected.problem);
    expect(expected.run).toHaveLength(4);
    expect(windowShows(shown, expected.run)).toBe(true);
    // The same run under another member's name is not shown.
    const other = expected.run.map((entry) => (entry.own ? entry : { ...entry, names: ["이서연"] }));
    expect(windowShows(shown, other)).toBe(false);
  });

  it("has one input field, one send button and one menu button", () => {
    expect(inputField(window)?.AXDescription).toBe("Enter a message");
    expect(windowButtons(window, SEND_TITLES)).toHaveLength(1);
    expect(windowButtons(window, MENU_TITLES)).toHaveLength(1);
  });

  it("has one leave item in the window's menu", () => {
    const [menu] = windowButtons(window, MENU_TITLES);
    const items = menuItems(menu!, (item) => (LEAVE_TITLES as readonly string[]).includes(item.AXTitle ?? ""));
    expect(items).toHaveLength(1);
    // A submenu's items are not the menu's own.
    expect(menuItems(menu!, (item) => item.AXTitle === "Files")).toHaveLength(0);
  });
});

describe("the recorded leave sheet", () => {
  it("has one button that confirms, in the window's own sheet", () => {
    const leaving: AxNode = { ...window, children: [...(window.children ?? []), RECORDED.leaveSheet()] };
    const buttons = confirmButtons(leaving);
    expect(buttons.map((button) => button.AXTitle)).toEqual(["Leave"]);
    // "Cancel" and the "Leave Quietly" box are never taken for it, and a window with no sheet has none.
    expect(RECORDED.leaveSheet().children!.map((child) => child.AXTitle).filter(Boolean)).toEqual(["Leave Quietly", "Cancel", "Leave"]);
    expect(confirmButtons(window)).toEqual([]);
  });
});

describe("a window the rules do not cover", () => {
  const cell = (frame: number[], ...children: AxNode[]): AxNode => ({ AXRole: "AXRow", children: [{ AXRole: "AXCell", children, frame }] });
  const text = (value: string, x: number, width: number): AxNode => ({ AXRole: "AXTextArea", AXValue: value, frame: [x, 0, width, 16] });
  const WIDE = [0, 0, 380, 40];
  it("reads nothing from a window whose message has no place on screen", () => {
    expect(windowMessages(windowOf(cell(WIDE, { AXRole: "AXTextArea", AXValue: "자리 없는 말" })))).toBeNull();
  });

  const windowOf = (...rows: AxNode[]): AxNode => ({ AXRole: "AXWindow", children: [{ AXRole: "AXScrollArea", children: [{ AXRole: "AXTable", children: rows }] }] });
  const profile: AxNode = { AXRole: "AXButton", AXDescription: "Profile" };
  const name = (value: string): AxNode => ({ AXRole: "AXStaticText", AXValue: value });


  it("gives no sender to a run with no name above it", () => {
    // The window's first loaded row is the middle of a member's run.
    expect(windowMessages(windowOf(cell(WIDE, text("이어지는 말", 60, 100))))).toEqual([{ sender: "", text: "이어지는 말" }]);
  });

  it("ends a run at the account's own message, a date and a feed line", () => {
    const own = cell(WIDE, text("내 말", 262, 100));
    const date = cell(WIDE, { AXRole: "AXButton", AXDescription: "Monday, November 30, 2026" });
    const feed = cell(WIDE, { ...text("김민지 left.", 100, 180), AXIdentifier: "_NS:30" });
    const first = cell(WIDE, profile, name(KIM), text("첫 말", 60, 100));
    const next = cell(WIDE, text("다음 말", 60, 100));
    for (const between of [own, date, feed]) {
      const messages = windowMessages(windowOf(first, between, next))!;
      expect(messages.at(-1)).toEqual({ sender: "", text: "다음 말" });
    }
    expect(windowMessages(windowOf(first, next))!.at(-1)).toEqual({ sender: KIM, text: "다음 말" });
  });

  it("keeps a run across the member's own row with no text", () => {
    const picture = cell(WIDE, profile, name(PARK), { AXRole: "AXImage" });
    expect(windowMessages(windowOf(picture, cell(WIDE, text("사진 설명", 60, 100))))).toEqual([{ sender: PARK, text: "사진 설명" }]);
  });

  it("gives no sender to a text that stands at neither edge, or at both", () => {
    expect(windowMessages(windowOf(cell(WIDE, text("가운데", 120, 100))))).toEqual([{ sender: "", text: "가운데" }]);
    expect(windowMessages(windowOf(cell(WIDE, text("꽉 찬 말", 60, 302))))).toEqual([{ sender: "", text: "꽉 찬 말" }]);
  });

  it("reads nothing from a window with no message table, or with two", () => {
    expect(windowMessages({ AXRole: "AXWindow", children: [] })).toBeNull();
    const table: AxNode = { AXRole: "AXScrollArea", children: [{ AXRole: "AXTable", children: [] }] };
    expect(windowMessages({ AXRole: "AXWindow", children: [table, table] })).toBeNull();
    expect(inputField({ AXRole: "AXWindow", children: [table] })).toBeNull();
  });
});

describe("the recorded chat-list row", () => {
  it("has one item that opens the room in its menu, told by its identifier", () => {
    const cell = RECORDED.chatListRow().children![0]!;
    expect(menuItems(cell, (item) => item.AXIdentifier === OPEN_ITEM)).toHaveLength(1);
    // The leave item of the same menu is never the one pressed.
    expect(menuItems(cell, (item) => item.AXIdentifier === OPEN_ITEM)[0]!.AXTitle).toBe("Enter chatroom");
  });
});
