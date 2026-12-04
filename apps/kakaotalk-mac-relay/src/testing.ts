import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { AxNode } from "./chat-window.ts";
import type { LeaveAttempt, Messenger, Probe, SendAttempt, Ui, WindowScan } from "./delivery.ts";
import { type DbMessage, type KakaoReader, logIdAfter, parseMessages, parseRooms, type Room } from "./kakao-db.ts";
import { RECENT_MESSAGES, type WindowMessage } from "./room-check.ts";
import { chatListLabel, chatListName } from "./rooms.ts";

// Test doubles for the Mac relay, shared by its unit tests and the integration
// test (tests/integration/kakaotalk-mac-relay.test.ts). FakeKakao starts from the
// rows recorded on the Mac mini on 2026-11-26 (fixtures/db, IDs and names
// replaced): the 1:1 chat with "Test Host" (486083133936417, the phone's room ID
// too), the group "테스트 그룹" and 카카오계정. The account is 900000001.

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8")) as unknown;

export const RECORDED = {
  account: "900000001",
  group: "100000000000002",
  host: "900000002",
  hostRoom: "486083133936417",
  kakaoAccount: "100000000000003",
  messages: () => fixture("db/messages.json") as unknown[][],
  rooms: () => fixture("db/rooms.json") as unknown[][],
  rows: () => fixture("ax/rows.json") as { names: string[] },
  // A group's chat window and its chat-list row with the row's menu shown,
  // recorded on 2026-11-30 (names and texts replaced).
  chatListRow: () => fixture("ax/chat-list-row.json") as AxNode,
  chatWindow: () => fixture("ax/chat-window.json") as AxNode,
  // The sheet a chat window shows when "Leave chatroom" is chosen.
  leaveSheet: () => fixture("ax/leave-sheet.json") as AxNode,
};

export class FakeKakao implements KakaoReader {
  rooms_: Room[];
  messages_: DbMessage[];
  readonly account: string;
  // Log IDs grow with time, so two fakes in one run never reuse one.
  #nextLog = 3990000000000000000n + BigInt(Date.now()) * 10_000n + BigInt(Math.floor(Math.random() * 1000)) * 1_000n;

  constructor(rooms: Room[] = parseRooms(RECORDED.rooms()), messages: DbMessage[] = parseMessages(RECORDED.messages()), account = RECORDED.account) {
    this.rooms_ = rooms;
    this.messages_ = messages;
    this.account = account;
  }

  // Adds a message as KakaoTalk would: a new log ID, and the room's last log ID moves.
  add(chatId: string, authorId: string, text: string, type = 1, sentAt = Date.now() / 1000) {
    this.#nextLog += 1000n;
    const message = { authorId, chatId, logId: this.#nextLog.toString(), sentAt, text, type };
    this.messages_.push(message);
    this.rooms_ = this.rooms_.map((room) =>
      room.chatId === chatId
        ? { ...room, lastLogId: message.logId, memberWrote: room.memberWrote || (room.kind === "direct" && authorId === room.directMemberUserId) }
        : room,
    );
    return message;
  }

  addRoom(room: Partial<Room> & Pick<Room, "chatId">) {
    const full: Room = {
      activeMembersCount: 2,
      chatName: "",
      directMemberUserId: "0",
      kind: "direct",
      lastLogId: "0",
      memberNames: [],
      memberUserIds: [],
      memberWrote: false,
      openChat: false,
      ...room,
    };
    this.rooms_.push(full);
    return full;
  }

  removeRoom(chatId: string) {
    this.rooms_ = this.rooms_.filter((room) => room.chatId !== chatId);
  }

  async rooms() {
    return this.rooms_.map((room) => ({ ...room }));
  }

  // Each user's names: the recorded 1:1 friend, the recorded group's members, and any set here.
  users_ = new Map<string, string[]>([
    [RECORDED.host, ["Test Host"]],
    ["900000003", ["Member Three"]],
    ["900000004", ["Member Four"]],
    ["900000005", ["Member Five"]],
  ]);

  async users() {
    return new Map(this.users_);
  }

  async myUserId() {
    return this.account;
  }

  async maxLogId() {
    return this.messages_.reduce((max, message) => (logIdAfter(message.logId, max) ? message.logId : max), "0");
  }

  async oldestLogId(chatId: string) {
    return this.#sorted(this.messages_.filter((message) => message.chatId === chatId))[0]?.logId ?? "0";
  }

  async messagesAfter(chatId: string, afterLogId: string) {
    return this.#sorted(this.messages_.filter((message) => message.chatId === chatId && logIdAfter(message.logId, afterLogId)));
  }

  async messagesSince(chatId: string, sinceSeconds: number) {
    return this.#sorted(this.messages_.filter((message) => message.chatId === chatId && message.sentAt >= Math.floor(sinceSeconds)));
  }

  // Makes the landing check's read fail, as a kakaocli query timeout would.
  failOwnReads = false;

  async ownMessagesAfter(myUserId: string, afterLogId: string) {
    if (this.failOwnReads) throw new Error("kakaocli query failed (timeout)");
    return this.#sorted(this.messages_.filter((message) => message.authorId === myUserId && logIdAfter(message.logId, afterLogId)));
  }

  // Runs once after each read of a room's newest messages, as a message that
  // arrives while the room check runs would.
  afterRecentRead: (() => void) | null = null;

  async recentMessages(chatId: string, limit: number) {
    const all = this.messages_.filter((message) => message.chatId === chatId).sort((a, b) => (BigInt(a.logId) < BigInt(b.logId) ? -1 : 1));
    const read = all.slice(-limit);
    const after = this.afterRecentRead;
    this.afterRecentRead = null;
    after?.();
    return read;
  }

  #sorted(messages: DbMessage[]) {
    return [...messages].sort((a, b) => (BigInt(a.logId) < BigInt(b.logId) ? -1 : 1)).slice(0, 100);
  }
}

// The chat list and probe as the helper reports them; labels default to the rooms' names.
//
// For the room check, each row of the chat list opens a window that shows its
// room's newest text messages, oldest first, the account's own with no sender
// and a member's under their first name: what the helper is to read from a
// real window once one is recorded (README, "Before the room check runs").
// `shown` replaces what a room's window shows, as a window scrolled away from
// the newest messages, or a hostile room's copy of another's, would.
// The label a room's chat-list row shows: an untitled group's names sorted, as
// KakaoTalk listed them on 2026-11-30, and not in the database's order.
export function rowLabel(room: Room, users: ReadonlyMap<string, readonly string[]>) {
  const label = chatListLabel(room, users);
  return room.kind === "group" && !room.chatName.trim() ? label.split(", ").sort().join(", ") : label;
}

export class FakeUi implements Ui {
  labels: string[] | null;
  probed: Probe = { kakaoRunning: true, kakaoVersion: "26.10.0", locked: false, roomCheck: true, trusted: true };
  leaveStage: LeaveAttempt["stage"] = "pressed";
  // Leaves this room instead of the one named, as a stray window would.
  leaveInstead: string | null = null;
  // The helper could not read the chat list (a locked screen, a hidden window).
  unavailable = false;
  readonly left: string[] = [];
  // What a room's window shows instead of its newest messages, by room ID.
  readonly shown = new Map<string, WindowMessage[]>();
  // The labels each scan looked for, and the posts and leaves in a scanned window.
  readonly scanned: string[] = [];
  readonly roomPosts: { readonly chatId: string; readonly text: string }[] = [];
  readonly roomLeaves: string[] = [];
  readonly #kakao: FakeKakao;

  constructor(kakao: FakeKakao, labels: string[] | null = null) {
    this.#kakao = kakao;
    this.labels = labels;
  }

  async probe() {
    return this.probed;
  }

  opened = 0;

  async open() {
    this.opened += 1;
  }

  async chatListNames() {
    if (this.unavailable) return null;
    if (this.labels) return this.labels;
    const users = await this.#kakao.users();
    return this.#kakao.rooms_.map((room) => rowLabel(room, users)).filter((name) => name !== "");
  }

  async leave(name: string): Promise<LeaveAttempt> {
    this.left.push(name);
    if (this.leaveStage === "pressed") {
      const room = this.leaveInstead ?? this.#kakao.rooms_.find((candidate) => chatListName(candidate) === name)?.chatId;
      if (room) this.#kakao.removeRoom(room);
    }
    return { detail: this.leaveStage, stage: this.leaveStage };
  }

  // The rooms whose chat-list row shows exactly this label, in the list's order.
  async #rows(label: string) {
    const users = await this.#kakao.users();
    return this.#kakao.rooms_.filter((room) => rowLabel(room, users) === label);
  }

  #window(room: Room): WindowMessage[] {
    const replaced = this.shown.get(room.chatId);
    if (replaced) return replaced;
    return this.#kakao.messages_
      .filter((message) => message.chatId === room.chatId && message.type === 1 && message.text.trim() !== "")
      .sort((a, b) => (BigInt(a.logId) < BigInt(b.logId) ? -1 : 1))
      .slice(-RECENT_MESSAGES)
      .map((message) => ({
        sender: message.authorId === this.#kakao.account ? null : (this.#kakao.users_.get(message.authorId)?.[0] ?? ""),
        text: message.text,
      }));
  }

  // Runs once after a scan, as a window that changes before the post would.
  afterScan: (() => void) | null = null;

  async scanRooms(label: string): Promise<WindowScan> {
    this.scanned.push(label);
    if (this.unavailable) return { detail: "chat list unavailable", status: "unavailable" };
    if (!this.probed.roomCheck) return { detail: "chat window not recorded", status: "unrecorded" };
    const windows = (await this.#rows(label)).map((room) => ({ digest: digestOf(this.#window(room)), messages: this.#window(room) }));
    const after = this.afterScan;
    this.afterScan = null;
    after?.();
    return { status: "scanned", windows };
  }

  // The scanned row again, if its window still shows what the scan read.
  async #reopened(label: string, index: number, digest: string) {
    const room = (await this.#rows(label))[index];
    return room && digestOf(this.#window(room)) === digest ? room : null;
  }

  async postInRoom(label: string, index: number, digest: string, text: string): Promise<SendAttempt> {
    if (!this.probed.roomCheck) return { detail: "chat window not recorded", status: "refused" };
    const room = await this.#reopened(label, index, digest);
    if (!room) return { detail: "window changed", status: "not_started" };
    this.roomPosts.push({ chatId: room.chatId, text });
    this.#kakao.add(room.chatId, this.#kakao.account, text);
    return { status: "sent" };
  }

  async leaveInRoom(label: string, index: number, digest: string): Promise<LeaveAttempt> {
    if (!this.probed.roomCheck) return { detail: "chat window not recorded", stage: "unrecorded" };
    const room = await this.#reopened(label, index, digest);
    if (!room) return { detail: "window changed", stage: "changed" };
    this.roomLeaves.push(room.chatId);
    this.#kakao.removeRoom(room.chatId);
    return { detail: "pressed", stage: "pressed" };
  }
}

const digestOf = (messages: readonly WindowMessage[]) => createHash("sha256").update(JSON.stringify(messages), "utf8").digest("hex");

// kakaocli send: types into the first room whose name contains the given name, as
// kakaocli does, unless `into` sends it somewhere else or `attempt` fails it.
export class FakeMessenger implements Messenger {
  readonly sent: { readonly name: string; readonly text: string; readonly chatId: string | null }[] = [];
  into: string | null = null;
  attempt: SendAttempt = { status: "sent" };
  land = true;
  readonly #kakao: FakeKakao;

  constructor(kakao: FakeKakao) {
    this.#kakao = kakao;
  }

  async send(name: string, text: string) {
    const room =
      this.into ??
      this.#kakao.rooms_.find((candidate) => chatListName(candidate).toLowerCase().includes(name.toLowerCase()))?.chatId ??
      null;
    const typed = this.attempt.status === "sent" || this.attempt.status === "error";
    this.sent.push({ chatId: typed ? room : null, name, text });
    if (typed && room && this.land) this.#kakao.add(room, this.#kakao.account, text);
    return this.attempt;
  }
}
