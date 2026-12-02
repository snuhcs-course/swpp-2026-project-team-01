import type { DbMessage } from "./kakao-db.ts";

// The room check (group-chat-scheduling design 10, D12). kakaocli and the
// helper open a chat by the label the chat list shows, never by room ID, and
// that label is not unique for an untitled group (it lists the members) or for
// a title another room's name contains. For such a group the relay opens each
// chat-list row with the room's label, one at a time, and acts only in the one
// window that ends with what the database holds for this room:
//   - a post or leave that answers a message (the claim's answersLogId: the
//     call, the command, the /kickout) needs that message, the two text
//     messages before it and every one after it;
//   - a post that answers no message (an introduction after a host's setup is
//     confirmed, the options when the last member finishes) needs the room's
//     three newest text messages;
//   - a post to a room with no text message at all, as the greeting when the
//     account was just invited (design 14), needs a window that shows no text
//     message, and delivery.ts posts it only in a room that is alone under its
//     label, in the database and in the chat list.
// A message matches by its text and its sender: the account's own messages
// show no sender, and a member's sender label must be one of that member's
// names. Only text messages count, on both sides. When no window or more than
// one window matches, nothing is posted or left.

// One message as the helper reads it from an opened chat window: the sender
// label shown for it, or null for the account's own message, and its text.
export type WindowMessage = { readonly sender: string | null; readonly text: string };

// One message the window must show, from the database.
export type ExpectedMessage = {
  // The account wrote it, so the window shows no sender.
  readonly own: boolean;
  // A member's names (NTUser): the window's sender label must be one of them.
  readonly names: readonly string[];
  readonly text: string;
};

// How many of the room's newest messages are read for the check.
export const RECENT_MESSAGES = 30;
// How many text messages before the answered one the window must also show.
export const BEFORE_ANSWERED = 2;
// How many of the room's newest text messages a post that answers nothing needs.
export const NEWEST_SHOWN = 3;

const TEXT_TYPE = 1;
const same = (a: string, b: string) => a.normalize("NFC").trim() === b.normalize("NFC").trim();

// What the window must end with, from the room's newest messages (oldest
// first, as KakaoReader.recentMessages gives them), or why there is nothing
// to check by. A log ID not among this room's newest text messages, one of
// another room included, checks nothing. A post that answers no message in a
// room whose every message was read (fewer than RECENT_MESSAGES) and none of
// them text gets the empty run: the window must show no text message either.
export function expectedRun(
  messages: readonly DbMessage[],
  myUserId: string,
  namesOf: (userId: string) => readonly string[],
  answersLogId: string | null,
): { readonly run: readonly ExpectedMessage[] } | { readonly problem: string } {
  const texts = messages.filter((message) => message.type === TEXT_TYPE && message.text.trim() !== "");
  const expected = texts.map((message) => {
    const own = message.authorId === myUserId;
    return {
      names: own ? [] : namesOf(message.authorId).map((name) => name.trim()).filter((name) => name !== ""),
      own,
      text: message.text,
    };
  });
  if (answersLogId === null) {
    if (expected.length > 0) return { run: expected.slice(-NEWEST_SHOWN) };
    return messages.length > 0 && messages.length < RECENT_MESSAGES ? { run: [] } : { problem: "the room has no message to check by" };
  }
  const at = texts.findIndex((message) => message.logId === answersLogId);
  if (at < 0) return { problem: "the message being answered is not among the room's newest messages" };
  return { run: expected.slice(Math.max(0, at - BEFORE_ANSWERED)) };
}

// Whether a window's messages end with the run, message for message; for the
// empty run, whether it shows no text message.
export function windowShows(window: readonly WindowMessage[], run: readonly ExpectedMessage[]) {
  if (run.length === 0) return window.length === 0;
  if (window.length < run.length) return false;
  const tail = window.slice(window.length - run.length);
  return tail.every((shown, index) => {
    const wanted = run[index]!;
    if (!same(shown.text, wanted.text)) return false;
    if (wanted.own) return shown.sender === null;
    const sender = shown.sender;
    return sender !== null && wanted.names.some((name) => same(name, sender));
  });
}

// Whether a window might show the run: as windowShows, but a message whose
// sender the window does not give ("", as after a picture in a member's run)
// may be any member's. A member can make their own room's window unreadable
// this way and copy the run into another room with the same label, so a
// window that might be the room's counts against acting in any other.
export function windowMayShow(window: readonly WindowMessage[], run: readonly ExpectedMessage[]) {
  if (run.length === 0) return window.length === 0;
  if (window.length < run.length) return false;
  const tail = window.slice(window.length - run.length);
  return tail.every((shown, index) => {
    const wanted = run[index]!;
    if (!same(shown.text, wanted.text)) return false;
    if (wanted.own) return shown.sender === null;
    const sender = shown.sender;
    return sender === "" || (sender !== null && wanted.names.some((name) => same(name, sender)));
  });
}

export function possibleWindows(windows: readonly (readonly WindowMessage[])[], run: readonly ExpectedMessage[]) {
  return windows.flatMap((window, index) => (windowMayShow(window, run) ? [index] : []));
}

// The windows, by their place among the rows scanned, that show the run.
export function matchingWindows(windows: readonly (readonly WindowMessage[])[], run: readonly ExpectedMessage[]) {
  return windows.flatMap((window, index) => (windowShows(window, run) ? [index] : []));
}
