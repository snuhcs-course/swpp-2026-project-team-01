import type { WindowMessage } from "./room-check.ts";

// How an opened chat window's accessibility tree is read (group-chat-scheduling
// design 10), as recorded on the Mac mini on 2026-11-30 with KakaoTalk 26.10.0
// in English (fixtures/ax/chat-window.json, names and texts replaced). The
// helper reads the live window by these same rules (windowMessages and
// inputField in helper/KakaoAX.swift); this module states them where the
// recording can test them, and the two must change together.
//
//   AXWindow (AXTitle: the chat-list label)
//     AXScrollArea > AXTable > AXRow > AXCell     one row per item, every loaded
//                                                 row, on screen or not
//     AXScrollArea > AXTextArea                   the message input field
//     AXButton "Send"                             sends the field's text
//     AXButton "Menu" > AXMenu > AXMenuItem       the window's menu, once shown
//     AXSheet > AXButton "Leave"                  the sheet that confirms leaving
//                                                 (fixtures/ax/leave-sheet.json)
//
// A row's cell holds one of:
//   - a date: one AXButton;
//   - a feed line (an invitation): one AXTextArea with an identifier;
//   - a member's message that starts a run: AXButton (the profile picture),
//     AXStaticText (the name), AXTextArea (the text), then the time;
//   - a member's next message in the same run: the AXTextArea alone (and
//     sometimes the time), at the same left edge, with no name;
//   - the account's own message: the AXTextArea alone, at the right edge.
// Nothing but where the text stands tells the account's own message from a
// member's next one: a member's text starts 60 points from the cell's left
// edge, and the account's ends 18 points from its right edge.

export type AxNode = {
  readonly AXRole?: string;
  readonly AXIdentifier?: string;
  readonly AXTitle?: string;
  readonly AXDescription?: string;
  readonly AXValue?: string | number;
  // x, y, width, height.
  readonly frame?: readonly number[];
  readonly children?: readonly AxNode[];
};

// A member's text starts this far from the cell's left edge.
export const MEMBER_LEFT = 60;
// The account's own text ends this far from the cell's right edge.
export const OWN_RIGHT = 18;
// How far a recorded distance may be off.
export const EDGE_SLACK = 2;

const kids = (node: AxNode) => node.children ?? [];
const value = (node: AxNode) => (typeof node.AXValue === "string" ? node.AXValue : "");

// The window's message table: the one top-level scroll area that holds a table.
export function messageTable(window: AxNode): AxNode | null {
  const tables = kids(window)
    .filter((area) => area.AXRole === "AXScrollArea")
    .flatMap((area) => kids(area).filter((child) => child.AXRole === "AXTable"));
  return tables.length === 1 ? tables[0]! : null;
}

// The window's message input field: the one text area in a top-level scroll
// area that holds no table (as kakaocli finds it).
export function inputField(window: AxNode): AxNode | null {
  const fields = kids(window)
    .filter((area) => area.AXRole === "AXScrollArea" && !kids(area).some((child) => child.AXRole === "AXTable"))
    .flatMap((area) => kids(area).filter((child) => child.AXRole === "AXTextArea"));
  return fields.length === 1 ? fields[0]! : null;
}

// The window's text messages, oldest first, or null when it has no message
// table or a message has no place on screen. A message's sender is null for the account's own, the name its run
// shows for a member's, and "" when the window does not say (a run with no
// name above it, or a text that stands at neither edge): "" matches no one,
// so such a message can never pass the room check.
export function windowMessages(window: AxNode): WindowMessage[] | null {
  const table = messageTable(window);
  if (!table) return null;
  const messages: WindowMessage[] = [];
  // The name the current run of a member's messages shows.
  let run: string | null = null;
  for (const row of kids(table)) {
    if (row.AXRole !== "AXRow") continue;
    const cell = kids(row).find((child) => child.AXRole === "AXCell");
    const parts = cell ? kids(cell) : [];
    const named = parts[0]?.AXRole === "AXButton" && parts[1]?.AXRole === "AXStaticText";
    if (named) run = value(parts[1]!);
    const texts = parts.filter((part) => part.AXRole === "AXTextArea");
    const text = texts.length === 1 && !texts[0]!.AXIdentifier ? texts[0]! : null;
    if (!cell || !text) {
      // A date, a feed line or something that is no text message ends the run,
      // unless it is the member's own row (a picture under their name).
      if (!named) run = null;
      continue;
    }
    if (cell.frame?.length !== 4 || text.frame?.length !== 4) return null;
    const [cellX = 0, , cellWidth = 0] = cell.frame;
    const [textX = 0, , textWidth = 0] = text.frame;
    const left = textX - cellX;
    const right = cellX + cellWidth - (textX + textWidth);
    const member = Math.abs(left - MEMBER_LEFT) <= EDGE_SLACK;
    const own = Math.abs(right - OWN_RIGHT) <= EDGE_SLACK;
    if (own && !member) {
      messages.push({ sender: null, text: value(text) });
      run = null;
    } else if (member && !own) {
      messages.push({ sender: run ?? "", text: value(text) });
    } else {
      messages.push({ sender: "", text: value(text) });
      run = null;
    }
  }
  return messages;
}

// The titles the recording shows: the window's menu button and its leave item.
export const MENU_TITLES = ["Menu"] as const;
export const LEAVE_TITLES = ["Leave chatroom"] as const;
export const CONFIRM_TITLES = ["Leave"] as const;
export const SEND_TITLES = ["Send"] as const;
// The chat-list row menu's item that opens the room, by its identifier.
export const OPEN_ITEM = "openChatRoom:";

const label = (node: AxNode) => [node.AXTitle, node.AXDescription, value(node)].find((entry) => entry) ?? "";

// The window's buttons with one of the titles, among its own children.
export function windowButtons(window: AxNode, titles: readonly string[]) {
  return kids(window).filter((child) => child.AXRole === "AXButton" && titles.includes(label(child)));
}

// The items of a shown menu under an element (a button or a chat-list cell)
// that match, by title or by identifier.
export function menuItems(owner: AxNode, match: (item: AxNode) => boolean) {
  return kids(owner)
    .filter((child) => child.AXRole === "AXMenu")
    .flatMap((menu) => kids(menu).filter((item) => item.AXRole === "AXMenuItem" && match(item)));
}

// The buttons that confirm leaving: those of the window's own sheet.
export function confirmButtons(window: AxNode) {
  return kids(window)
    .filter((child) => child.AXRole === "AXSheet")
    .flatMap((sheet) => kids(sheet).filter((child) => child.AXRole === "AXButton" && (CONFIRM_TITLES as readonly string[]).includes(child.AXTitle ?? "")));
}
