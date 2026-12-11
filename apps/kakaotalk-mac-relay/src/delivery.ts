import { type KakaoReader, logIdAfter, type Room } from "./kakao-db.ts";
import { expectedRun, matchingWindows, possibleWindows, RECENT_MESSAGES, type WindowMessage } from "./room-check.ts";
import { chatListName, chatListPicks, labeledDirectRooms, listedOnce, memberRooms, nameIsUnique, sameLabelRooms, sendableGroupRooms, sendableRooms, shownLabel } from "./rooms.ts";

// Sending and leaving with the wrong-room checks (host-kakaotalk-mac-relay
// designs 5 and 7). kakaocli opens a chat by name, never by room ID, so:
//   1. the room must be sendable now (its name picks it and no other room in
//      the database, and for a 1:1 room the other person wrote first);
//   2. just before sending, exactly one chat-list label must contain the
//      name, and that label must be the name;
//   3. after sending, the text must appear from the account in that room.
// A message that shows up in another room is uncertain with reason
// wrong_room, which the service records as an alert.
//
// A group the name rule cannot address (no title of its own, or a title
// another room's name contains) goes through the room check instead
// (group-chat-scheduling design 10, room-check.ts): the helper opens each
// chat-list row with the room's label, the relay picks the one window that
// shows what the database holds for this room, and the helper posts or leaves
// in that window only, after checking that it still shows what was read.
// Check 3 and the leave's database check apply as before. A leave this way
// needs the message that asked for it (the claim's answersLogId).
//
// While the helper can do the room check, a titled group the name rule
// addresses is opened by the helper instead of kakaocli, and kakaocli sends
// to 1:1 rooms (and open chats) only, with the helper opening a 1:1 room's row
// when kakaocli opened no window (see sendToRoom): kakaocli opens a chat by double-clicking
// its row, which KakaoTalk 26 did not always take (from 2026-12-10, every send
// to two titled groups ended "no window or input field" while their members'
// messages kept arriving), and the helper opens the row through its own menu
// with every other chat window closed. Checks 1 to 3 stay as they are; the
// helper must find exactly one row under the name, and posts in its window
// only while that window still shows what it read. The room check's content
// match is not needed: the name already picks this room and no other.
//
// A 1:1 room the name rule cannot address because another room's names
// contain its name (an untitled group that lists the person) is reached by
// its exact label instead (design 5, labeledDirectRooms): no other room may
// have a name equal to it, case ignored, the chat list must show exactly one
// label equal to it, and the helper posts in the one row under that label
// while its window still shows what it read. kakaocli is never used for it.
// Check 3 applies as before.

export type Outcome = {
  readonly outcome: "accepted" | "failed" | "uncertain" | "not_started";
  readonly reason?: "wrong_room";
  // For the log only: never message text.
  readonly detail: string;
};

export type SendAttempt =
  | { readonly status: "sent" }
  // Nothing was typed: no chat-list row matched.
  | { readonly status: "chat_not_found"; readonly detail: string }
  // Nothing was typed: no window, or no input field in the opened chat.
  | { readonly status: "not_started"; readonly detail: string }
  // Nothing was typed, and trying again will not help: the helper cannot
  // read or type in a chat window yet.
  | { readonly status: "refused"; readonly detail: string }
  // Anything else, a crash or a timeout: the text may have been typed.
  | { readonly status: "error"; readonly detail: string };

export interface Messenger {
  send(name: string, text: string): Promise<SendAttempt>;
}

export type LeaveAttempt = {
  // not_found: no single row; no_menu or no_item: nothing pressed; pressed:
  // leave pressed and confirmed in the alert, which may or may not have taken.
  // From the room check: changed, the window no longer shows what the scan
  // read (nothing pressed); unrecorded, the helper cannot read a chat window yet.
  readonly stage: "not_found" | "no_menu" | "no_item" | "no_confirm" | "pressed" | "changed" | "unrecorded";
  readonly detail: string;
};

export type Probe = {
  readonly trusted: boolean;
  readonly locked: boolean;
  readonly kakaoRunning: boolean;
  readonly kakaoVersion: string | null;
  // Whether the helper can read an opened chat window and type in it, which
  // the room check needs; false until both are recorded on the Mac mini.
  readonly roomCheck: boolean;
};

// What the helper read from the rows labeled as asked, one window each, in the
// chat list's order: the window's messages, oldest first, and its digest of
// them, which a post or leave in that window must find again.
export type ScannedWindow = { readonly messages: readonly WindowMessage[]; readonly digest: string };

export type WindowScan =
  | { readonly status: "scanned"; readonly windows: readonly ScannedWindow[] }
  // Nothing could be read now (no chat list, a window that did not open): later.
  | { readonly status: "unavailable"; readonly detail: string }
  // The helper cannot read a chat window yet: never.
  | { readonly status: "unrecorded"; readonly detail: string };

export interface Ui {
  probe(): Promise<Probe>;
  // Starts KakaoTalk when it is not running.
  open(): Promise<void>;
  // The chat list's name labels, or null when the list cannot be read.
  chatListNames(): Promise<string[] | null>;
  leave(name: string): Promise<LeaveAttempt>;
  // The room check: opens each row labeled exactly `label` and reads its window.
  scanRooms(label: string): Promise<WindowScan>;
  // Reopens the index-th row labeled `label`, and types or leaves only when its
  // window's digest is still `digest`.
  postInRoom(label: string, index: number, digest: string, text: string): Promise<SendAttempt>;
  leaveInRoom(label: string, index: number, digest: string): Promise<LeaveAttempt>;
}

export type DeliveryDeps = {
  readonly db: KakaoReader;
  readonly ui: Ui;
  readonly messenger: Messenger;
  readonly myUserId: string;
  readonly sleep: (ms: number) => Promise<void>;
  // How long the landing check looks, and how often.
  readonly landingMs?: number;
  readonly landingStepMs?: number;
  // Whether the helper can do the room check now (Probe.roomCheck): then the
  // helper opens a titled group instead of kakaocli.
  readonly roomCheck?: boolean;
  // Tests only: the 1:1 fallback's time budget (DIRECT_FALLBACK_BUDGET_MS).
  readonly directFallbackBudgetMs?: number;
};

const same = (a: string, b: string) => a === b || a.trim() === b.trim();

// Looks for the sent text from the account after `before`: in the room, in another room, or nowhere.
async function landing(deps: DeliveryDeps, roomId: string, text: string, before: string): Promise<"room" | "other" | "none"> {
  const deadline = deps.landingMs ?? 10_000;
  const step = deps.landingStepMs ?? 1_000;
  for (let waited = 0; ; waited += step) {
    const own = (await deps.db.ownMessagesAfter(deps.myUserId, before)).filter((message) => logIdAfter(message.logId, before) && same(message.text, text));
    if (own.some((message) => message.chatId !== roomId)) return "other";
    if (own.some((message) => message.chatId === roomId)) return "room";
    if (waited >= deadline) return "none";
    await deps.sleep(step);
  }
}

async function checkedName(deps: DeliveryDeps, room: Room, rooms: readonly Room[]): Promise<{ name: string } | Outcome> {
  const name = chatListName(room);
  const labels = await deps.ui.chatListNames();
  if (labels === null) return { detail: "chat list unavailable", outcome: "not_started" };
  if (!chatListPicks(name, labels)) return { detail: "chat list does not show the name exactly once", outcome: "failed" };
  if (!nameIsUnique(room, rooms)) return { detail: "name not unique", outcome: "failed" };
  return { name };
}

// The room check: the one window, among the rows with the room's label, that
// ends with what the database holds for the room. The room's newest message
// must be the same before and after the scan, so a window read while a new
// message arrived is never taken for the room's. A room with no text message
// (the account was just invited, group-chat-scheduling design 14) has only an
// empty window to be known by, which another room's window can also show
// while it loads, so it is posted in only as the one room under its label,
// in the database and in the chat list (`bare`; sendToRoom checks it again
// just before the post). Its row may not be drawn yet when the claim comes, so
// a label the list does not show, or a scan that finds no row, is tried again.
async function checkedWindow(
  deps: DeliveryDeps,
  room: Room,
  rooms: readonly Room[],
  answersLogId: string | null,
): Promise<{ label: string; index: number; digest: string; bare: boolean } | Outcome> {
  const users = await deps.db.users();
  const labels = await deps.ui.chatListNames();
  if (labels === null) return { detail: "chat list unavailable", outcome: "not_started" };
  const before = await deps.db.recentMessages(room.chatId, RECENT_MESSAGES);
  const expected = expectedRun(before, deps.myUserId, (userId) => users.get(userId) ?? [], answersLogId);
  if ("problem" in expected) return { detail: expected.problem, outcome: "failed" };
  const bare = expected.run.length === 0;
  const label = shownLabel(room, users, labels);
  // A line that answers no message, in a room so new that the relay read every
  // row it holds (the greeting at its first message, design 17): the row may
  // not be listed yet either, so it is tried again.
  const young = answersLogId === null && before.length < RECENT_MESSAGES;
  if (!label) return { detail: "no chat-list label", outcome: bare || young ? "not_started" : "failed" };
  if (bare && sameLabelRooms(room, rooms, users).length !== 1) return { detail: "another room has the label of a room with no message", outcome: "failed" };
  const scan = await deps.ui.scanRooms(label);
  if (scan.status !== "scanned") return { detail: scan.detail, outcome: scan.status === "unavailable" ? "not_started" : "failed" };
  if (bare && scan.windows.length === 0) return { detail: "no row shows the label of a room with no message yet", outcome: "not_started" };
  if (bare && scan.windows.length !== 1) return { detail: `${scan.windows.length} rows show the label of a room with no message`, outcome: "failed" };
  const matches = matchingWindows(
    scan.windows.map((window) => window.messages),
    expected.run,
  );
  const after = await deps.db.recentMessages(room.chatId, RECENT_MESSAGES);
  if (after.at(-1)?.logId !== before.at(-1)?.logId) return { detail: "the room changed during the check", outcome: "not_started" };
  if (matches.length !== 1) {
    return { detail: matches.length === 0 ? "no window shows the room's messages" : `${matches.length} windows show the room's messages`, outcome: "failed" };
  }
  // Another window that might show the run, with a sender it does not give,
  // could be the room's own: then the one that matched may be a copy.
  const possible = possibleWindows(
    scan.windows.map((window) => window.messages),
    expected.run,
  );
  if (possible.length !== 1) return { detail: `${possible.length} windows might show the room's messages`, outcome: "failed" };
  const index = matches[0]!;
  return { bare, digest: scan.windows[index]!.digest, index, label };
}

// A titled group's one row, as the chat list shows its name (checkedName made
// sure exactly one label is the name), opened by the helper: its window's
// digest, which the post must find again.
async function namedWindow(deps: DeliveryDeps, name: string): Promise<{ label: string; digest: string } | Outcome> {
  const labels = await deps.ui.chatListNames();
  if (labels === null) return { detail: "chat list unavailable", outcome: "not_started" };
  const label = labels.find((shown) => shown.trim() === name);
  if (label === undefined) return { detail: "no chat-list label is the name", outcome: "not_started" };
  const scan = await deps.ui.scanRooms(label);
  if (scan.status !== "scanned") return { detail: scan.detail, outcome: scan.status === "unavailable" ? "not_started" : "failed" };
  if (scan.windows.length !== 1) return { detail: `${scan.windows.length} rows show the name`, outcome: "not_started" };
  return { digest: scan.windows[0]!.digest, label };
}

// kakaocli's detail when it typed nothing because no window or input field opened.
const NO_WINDOW = "no window or input field";
// How long a 1:1 send may have run before the helper's fallback posts: well
// inside the service's 120-second lease, leaving room for the post itself.
const DIRECT_FALLBACK_BUDGET_MS = 60_000;

export async function sendToRoom(deps: DeliveryDeps, roomId: string, text: string, answersLogId: string | null = null): Promise<Outcome> {
  const rooms = await deps.db.rooms();
  const named = [...sendableRooms(rooms), ...sendableGroupRooms(rooms)].find((candidate) => candidate.chatId === roomId);
  let send: () => Promise<SendAttempt>;
  if (named) {
    const checked = await checkedName(deps, named, rooms);
    if ("outcome" in checked) return checked;
    if (deps.roomCheck && named.kind === "group" && !named.openChat) {
      const opened = await namedWindow(deps, checked.name);
      if ("outcome" in opened) return opened;
      send = () => deps.ui.postInRoom(opened.label, 0, opened.digest, text);
    } else if (deps.roomCheck && named.kind === "direct" && !named.openChat) {
      // kakaocli opens a 1:1 room by double-clicking its row, which now and
      // then opens no window (a new sender's room on 2026-12-11). Nothing was
      // typed then, so the helper opens the same row through its menu and
      // posts once its one window is found.
      // Only kakaocli's "no window or input field" falls back: "KakaoTalk not
      // ready" (login, update, 2FA) would fail the helper too. The fallback
      // gives up, typing nothing, once the attempt has run past
      // DIRECT_FALLBACK_BUDGET_MS, so a post never comes after the service's
      // 120-second lease has ended the attempt as uncertain.
      send = async () => {
        const started = Date.now();
        const first = await deps.messenger.send(checked.name, text);
        if (first.status !== "not_started" || first.detail !== NO_WINDOW) return first;
        const opened = await namedWindow(deps, checked.name);
        if ("outcome" in opened) {
          const detail = `${first.detail}; helper: ${opened.detail}`;
          return opened.outcome === "not_started" ? { detail, status: "not_started" } : { detail, status: "refused" };
        }
        if (Date.now() - started > (deps.directFallbackBudgetMs ?? DIRECT_FALLBACK_BUDGET_MS)) {
          return { detail: `${first.detail}; helper: out of time before posting`, status: "not_started" };
        }
        return deps.ui.postInRoom(opened.label, 0, opened.digest, text);
      };
    } else {
      send = () => deps.messenger.send(checked.name, text);
    }
  } else if (deps.roomCheck && labeledDirectRooms(rooms, await deps.db.users()).some((candidate) => candidate.chatId === roomId)) {
    // A 1:1 room whose name another room's names contain, while no other
    // room is listed under exactly that name (design 5): kakaocli would pick
    // any row containing the name, so the helper opens the one row whose
    // label is the name and posts only while its window still shows what it
    // read. The landing check below still applies.
    const labeled = rooms.find((candidate) => candidate.chatId === roomId)!;
    const labels = await deps.ui.chatListNames();
    if (labels === null) return { detail: "chat list unavailable", outcome: "not_started" };
    if (!listedOnce(chatListName(labeled), labels)) return { detail: "chat list does not show the name exactly once", outcome: "not_started" };
    const opened = await namedWindow(deps, chatListName(labeled));
    if ("outcome" in opened) return opened;
    send = () => deps.ui.postInRoom(opened.label, 0, opened.digest, text);
  } else {
    const group = memberRooms(rooms).find((candidate) => candidate.chatId === roomId);
    if (!group || group.openChat) return { detail: "room not sendable", outcome: "failed" };
    const window = await checkedWindow(deps, group, rooms, answersLogId);
    if ("outcome" in window) return window;
    send = async () => {
      // A group of the same members that came since the scan would show the
      // same empty window, and might now be the row the helper reopens. This
      // narrows that moment to the helper's own reopening; it cannot close it.
      if (window.bare) {
        const labels = await deps.ui.chatListNames();
        const alone =
          labels !== null &&
          labels.filter((shown) => shown === window.label).length === 1 &&
          sameLabelRooms(group, await deps.db.rooms(), await deps.db.users()).length === 1;
        if (!alone) return { detail: "another room took the label of a room with no message", status: "not_started" };
      }
      return deps.ui.postInRoom(window.label, window.index, window.digest, text);
    };
  }

  const before = await deps.db.maxLogId();
  const attempt = await send();
  if (attempt.status === "chat_not_found" || attempt.status === "refused") return { detail: attempt.detail, outcome: "failed" };
  if (attempt.status === "not_started") return { detail: attempt.detail, outcome: "not_started" };

  // From here the text may have gone out: any error is uncertain, never a retry.
  let landed: "room" | "other" | "none";
  try {
    landed = await landing(deps, roomId, text, before);
  } catch (error) {
    return { detail: `landing check failed: ${error instanceof Error ? error.message : "error"}`, outcome: "uncertain" };
  }
  if (landed === "other") return { detail: "message found in another room", outcome: "uncertain", reason: "wrong_room" };
  if (landed === "room") return { detail: attempt.status === "sent" ? "landed" : `landed after ${attempt.detail}`, outcome: "accepted" };
  return { detail: attempt.status === "sent" ? "not seen in the database" : attempt.detail, outcome: "uncertain" };
}

export async function leaveRoom(deps: DeliveryDeps, roomId: string, answersLogId: string | null = null): Promise<Outcome> {
  const rooms = await deps.db.rooms();
  const room = memberRooms(rooms).find((candidate) => candidate.chatId === roomId);
  // Already gone: the account is not in the room, which is what was asked.
  if (!room) return { detail: "not a member", outcome: "accepted" };

  const others = rooms.filter((candidate) => candidate.chatId !== roomId).map((candidate) => candidate.chatId);
  let attempt: LeaveAttempt;
  if (nameIsUnique(room, rooms)) {
    const checked = await checkedName(deps, room, rooms);
    if ("outcome" in checked) return checked;
    attempt = await deps.ui.leave(checked.name);
  } else {
    // Leaving cannot be undone: a room the name rule cannot address is left
    // only in the window that shows the message that asked for it.
    if (answersLogId === null || room.openChat) return { detail: "name not unique and no message to check the room by", outcome: "failed" };
    const window = await checkedWindow(deps, room, rooms, answersLogId);
    if ("outcome" in window) return window;
    attempt = await deps.ui.leaveInRoom(window.label, window.index, window.digest);
  }
  if (attempt.stage === "not_found" || attempt.stage === "unrecorded") return { detail: attempt.detail, outcome: "failed" };
  if (attempt.stage !== "pressed" && attempt.stage !== "no_confirm") return { detail: attempt.detail, outcome: "not_started" };

  const deadline = deps.landingMs ?? 10_000;
  const step = deps.landingStepMs ?? 1_000;
  for (let waited = 0; ; waited += step) {
    const after = new Set((await deps.db.rooms()).map((candidate) => candidate.chatId));
    // Another room vanished: the helper left the wrong one. Final, so it is never retried.
    if (others.some((chatId) => !after.has(chatId))) return { detail: "another room disappeared", outcome: "failed" };
    if (!after.has(roomId)) return { detail: "left", outcome: "accepted" };
    // Leaving twice does no harm, so a room still listed is tried again rather than given up as uncertain.
    if (waited >= deadline) return { detail: attempt.stage === "no_confirm" ? "leave not confirmed" : "room still listed", outcome: "not_started" };
    await deps.sleep(step);
  }
}
