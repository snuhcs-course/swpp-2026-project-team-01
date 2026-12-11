import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fileStore, helperUi, kakaocliQuery, sendAttemptOf } from "./adapters.ts";
import { leaveRoom, sendToRoom } from "./delivery.ts";
import { accountMarker, MacRelay, type HttpAnswer, type RelayState } from "./relay.ts";
import { FakeKakao, FakeMessenger, FakeUi, RECORDED } from "./testing.ts";

// Sending, leaving and the relay loops (host-kakaotalk-mac-relay designs 3 to
// 8) against the recorded database rows, the recorded chat-list labels and a
// fake kakaocli, and the adapters against kakaocli's and the helper's output.

const quick = { landingMs: 2, landingStepMs: 1, sleep: async () => {} };

function delivery(kakao = new FakeKakao()) {
  const ui = new FakeUi(kakao, RECORDED.rows().names);
  const messenger = new FakeMessenger(kakao);
  return { deps: { ...quick, db: kakao, messenger, myUserId: kakao.account, ui }, kakao, messenger, ui };
}

describe("sending", () => {
  it("accepts a reply that lands in the expected room", async () => {
    const { deps, messenger } = delivery();
    expect(await sendToRoom(deps, RECORDED.hostRoom, "답장")).toMatchObject({ outcome: "accepted" });
    expect(messenger.sent).toEqual([{ chatId: RECORDED.hostRoom, name: "Test Host", text: "답장" }]);
  });

  it("reports wrong_room when the text shows up in another room", async () => {
    const { deps, messenger } = delivery();
    messenger.into = RECORDED.group;
    expect(await sendToRoom(deps, RECORDED.hostRoom, "답장")).toMatchObject({ outcome: "uncertain", reason: "wrong_room" });
  });

  it("is uncertain when the text never appears", async () => {
    const { deps, messenger } = delivery();
    messenger.land = false;
    expect(await sendToRoom(deps, RECORDED.hostRoom, "답장")).toMatchObject({ outcome: "uncertain" });
    expect((await sendToRoom(deps, RECORDED.hostRoom, "답장")).reason).toBeUndefined();
  });

  it("sends nothing when the chat list shows the name twice or not exactly", async () => {
    const { deps, messenger, ui } = delivery();
    ui.labels = ["Test Host", "Test Host (2)"];
    expect(await sendToRoom(deps, RECORDED.hostRoom, "답장")).toMatchObject({ outcome: "failed" });
    ui.labels = ["test host"];
    expect(await sendToRoom(deps, RECORDED.hostRoom, "답장")).toMatchObject({ outcome: "failed" });
    ui.unavailable = true;
    expect(await sendToRoom(deps, RECORDED.hostRoom, "답장")).toMatchObject({ outcome: "not_started" });
    expect(messenger.sent).toEqual([]);
  });

  it("sends nothing to a room another room's name contains, or to a friend who never wrote", async () => {
    const { deps, kakao, messenger } = delivery();
    kakao.addRoom({ chatId: "200", directMemberUserId: "7", memberNames: ["Test Host Kim"], memberWrote: true });
    expect(await sendToRoom(deps, RECORDED.hostRoom, "답장")).toMatchObject({ detail: "room not sendable", outcome: "failed" });
    kakao.addRoom({ chatId: "300", directMemberUserId: "8", memberNames: ["Quiet Friend"] });
    expect(await sendToRoom(deps, "300", "안녕하세요")).toMatchObject({ outcome: "failed" });
    expect(messenger.sent).toEqual([]);
  });

  it("is uncertain, never a retry, when the database read after sending fails", async () => {
    const { deps, kakao } = delivery();
    kakao.failOwnReads = true;
    expect(await sendToRoom(deps, RECORDED.hostRoom, "답장")).toMatchObject({ outcome: "uncertain" });
  });

  it("maps kakaocli's failures by whether anything was typed", async () => {
    const { deps, messenger } = delivery();
    messenger.attempt = { detail: "chat not found", status: "chat_not_found" };
    expect((await sendToRoom(deps, RECORDED.hostRoom, "a")).outcome).toBe("failed");
    messenger.attempt = { detail: "no window", status: "not_started" };
    expect((await sendToRoom(deps, RECORDED.hostRoom, "b")).outcome).toBe("not_started");
    // A crash after typing: the landing check decides.
    messenger.attempt = { detail: "exit 134", status: "error" };
    expect((await sendToRoom(deps, RECORDED.hostRoom, "c")).outcome).toBe("accepted");
    messenger.land = false;
    expect((await sendToRoom(deps, RECORDED.hostRoom, "d")).outcome).toBe("uncertain");
  });
});

describe("leaving", () => {
  it("accepts once the room is gone from the database", async () => {
    const { deps, ui } = delivery();
    expect(await leaveRoom(deps, RECORDED.group)).toMatchObject({ outcome: "accepted" });
    expect(ui.left).toEqual(["테스트 그룹"]);
    // Already gone.
    expect(await leaveRoom(deps, RECORDED.group)).toMatchObject({ detail: "not a member", outcome: "accepted" });
  });

  it("tries again later when nothing was pressed or the room is still there", async () => {
    const { deps, ui } = delivery();
    ui.leaveStage = "no_menu";
    expect((await leaveRoom(deps, RECORDED.group)).outcome).toBe("not_started");
    ui.leaveStage = "no_confirm";
    expect((await leaveRoom(deps, RECORDED.group)).outcome).toBe("not_started");
    ui.leaveStage = "not_found";
    expect((await leaveRoom(deps, RECORDED.group)).outcome).toBe("failed");
  });

  it("fails for good when another room disappears instead", async () => {
    const { deps, kakao, ui } = delivery();
    kakao.addRoom({ chatId: "400", chatName: "다른 그룹", kind: "group" });
    ui.leaveInstead = "400";
    expect(await leaveRoom(deps, RECORDED.group)).toMatchObject({ detail: "another room disappeared", outcome: "failed" });
  });

  it("never leaves an untitled group by name", async () => {
    const { deps, kakao, ui } = delivery();
    kakao.addRoom({ chatId: "401", kind: "group", memberNames: ["Kim", "Park"] });
    expect((await leaveRoom(deps, "401")).outcome).toBe("failed");
    expect(ui.left).toEqual([]);
  });

  it("never leaves a 1:1 room", async () => {
    const { deps, ui } = delivery();
    expect((await leaveRoom(deps, RECORDED.hostRoom)).detail).toBe("not a member");
    expect(ui.left).toEqual([]);
  });
});

// The room check (group-chat-scheduling design 10) for groups the name rule
// cannot address: two groups titled "스터디방" and an untitled group of Kim and
// Park, whose chat-list label lists them by name, not in the database's order.
const KIM = "900000007";
const PARK = "900000008";

function checkRooms() {
  const kakao = new FakeKakao();
  kakao.users_.set(KIM, ["김민지"]);
  kakao.users_.set(PARK, ["박서준"]);
  kakao.addRoom({ activeMembersCount: 4, chatId: "700", chatName: "스터디방", kind: "group", memberUserIds: [KIM, PARK] });
  kakao.addRoom({ activeMembersCount: 4, chatId: "701", chatName: "스터디방", kind: "group", memberUserIds: [KIM, PARK] });
  kakao.addRoom({ activeMembersCount: 3, chatId: "702", kind: "group", memberNames: ["김민지", "박서준"], memberUserIds: [PARK, KIM] });
  for (const room of ["700", "701", "702"]) {
    kakao.add(room, PARK, `${room} 첫 말`);
    kakao.add(room, KIM, `${room} 둘째 말`);
  }
  const made = delivery(kakao);
  // The chat list shows these rooms, not the recorded rows.
  made.ui.labels = null;
  return made;
}

describe("the room check", () => {
  it("opens a 1:1 room with the helper when kakaocli opened no window, and only then", async () => {
    const { deps, kakao, messenger, ui } = checkRooms();
    kakao.users_.set("9001", ["이서연"]);
    kakao.addRoom({ chatId: "705", directMemberUserId: "9001", memberNames: ["이서연"], memberUserIds: ["9001"], memberWrote: true });
    kakao.add("705", "9001", "안녕하세요");
    messenger.attempt = { detail: "no window or input field", status: "not_started" };
    expect(await sendToRoom({ ...deps, roomCheck: true }, "705", "연결 안내예요")).toMatchObject({ detail: "landed", outcome: "accepted" });
    expect(ui.scanned).toEqual(["이서연"]);
    expect(ui.roomPosts).toEqual([{ chatId: "705", text: "연결 안내예요" }]);
    // Without the room check, or when kakaocli got as far as typing, the helper is not used.
    expect((await sendToRoom(deps, "705", "다시요")).outcome).toBe("not_started");
    messenger.attempt = { status: "sent" };
    expect(await sendToRoom({ ...deps, roomCheck: true }, "705", "네")).toMatchObject({ outcome: "accepted" });
    expect(ui.scanned).toEqual(["이서연"]);
    // KakaoTalk not ready, a kakaocli error, or an open chat: no fallback.
    messenger.attempt = { detail: "KakaoTalk not ready", status: "not_started" };
    expect((await sendToRoom({ ...deps, roomCheck: true }, "705", "a")).detail).toBe("KakaoTalk not ready");
    messenger.attempt = { detail: "chat not found", status: "chat_not_found" };
    expect((await sendToRoom({ ...deps, roomCheck: true }, "705", "b")).outcome).toBe("failed");
    expect(ui.scanned).toEqual(["이서연"]);
  });

  it("types nothing when the 1:1 fallback finds no row or runs out of time", async () => {
    const { deps, kakao, messenger, ui } = checkRooms();
    kakao.users_.set("9001", ["이서연"]);
    kakao.addRoom({ chatId: "705", directMemberUserId: "9001", memberNames: ["이서연"], memberUserIds: ["9001"], memberWrote: true });
    kakao.addRoom({ chatId: "706", directMemberUserId: "9002", memberNames: ["오픈방"], memberUserIds: ["9002"], memberWrote: true, openChat: true });
    kakao.add("705", "9001", "안녕하세요");
    kakao.add("706", "9002", "안녕하세요");
    messenger.attempt = { detail: "no window or input field", status: "not_started" };
    expect(await sendToRoom({ ...deps, directFallbackBudgetMs: -1, roomCheck: true }, "705", "늦어요")).toMatchObject({
      detail: "no window or input field; helper: out of time before posting",
      outcome: "not_started",
    });
    expect(ui.roomPosts).toEqual([]);
    expect((await sendToRoom({ ...deps, roomCheck: true }, "706", "오픈")).detail).toBe("no window or input field");
    expect(ui.scanned).toEqual(["이서연"]);
  });

  it("posts to a 1:1 room an untitled group's label also names, through the one row listed under exactly its name", async () => {
    const { deps, kakao, messenger, ui } = checkRooms();
    // 김민지's own 1:1 room: the untitled group 702 also lists 김민지, so the name rule cannot address it.
    kakao.addRoom({ chatId: "707", directMemberUserId: KIM, memberNames: ["김민지"], memberUserIds: [KIM], memberWrote: true });
    kakao.add("707", KIM, "연결 코드예요");
    expect(await sendToRoom({ ...deps, roomCheck: true }, "707", "연결됐어요")).toMatchObject({ detail: "landed", outcome: "accepted" });
    expect(ui.scanned).toEqual(["김민지"]);
    expect(ui.roomPosts).toEqual([{ chatId: "707", text: "연결됐어요" }]);
    // kakaocli, which picks any row containing the name, is never used for it.
    expect(messenger.sent).toEqual([]);
    // Without the room check nothing is typed.
    expect(await sendToRoom(deps, "707", "다시요")).toMatchObject({ outcome: "failed" });
    // A chat list that shows the name twice, as a row the database does not know yet would: nothing is typed.
    ui.labels = ["김민지", "김민지 ", "스터디방"];
    expect(await sendToRoom({ ...deps, roomCheck: true }, "707", "잠시만요")).toMatchObject({ detail: "chat list does not show the name exactly once", outcome: "not_started" });
    ui.labels = null;
    // Another 1:1 room whose name contains the host's, as "Kim Jisoo" does "Kim": the host's room is reached the same way.
    kakao.users_.set("9003", ["김민지나"]);
    kakao.addRoom({ chatId: "709", directMemberUserId: "9003", memberNames: ["김민지나"], memberUserIds: ["9003"], memberWrote: true });
    kakao.add("709", "9003", "안녕");
    expect(await sendToRoom({ ...deps, roomCheck: true }, "707", "네 맞아요")).toMatchObject({ outcome: "accepted" });
    expect(ui.roomPosts.map((post) => post.chatId)).toEqual(["707", "707"]);
    // Once another room is listed under exactly the name, the room is not reached at all.
    kakao.addRoom({ activeMembersCount: 2, chatId: "708", chatName: "김민지", kind: "group", memberUserIds: [KIM] });
    expect(await sendToRoom({ ...deps, roomCheck: true }, "707", "또요")).toMatchObject({ outcome: "failed" });
    expect(ui.roomPosts).toHaveLength(2);
  });

  it("posts an answer only in the window that shows the message, of two rooms with the same title", async () => {
    const { deps, kakao, messenger, ui } = checkRooms();
    const call = kakao.add("700", KIM, "타임래빗, 스터디 잡아줘");
    kakao.add("701", PARK, "여기는 다른 방");
    expect(await sendToRoom(deps, "700", "링크예요", call.logId)).toMatchObject({ detail: "landed", outcome: "accepted" });
    expect(ui.scanned).toEqual(["스터디방"]);
    expect(ui.roomPosts).toEqual([{ chatId: "700", text: "링크예요" }]);
    // kakaocli, which picks the first row containing the name, is never used.
    expect(messenger.sent).toEqual([]);
  });

  it("opens a titled group the name rule addresses with the helper, not kakaocli, while the helper can do the room check", async () => {
    const { deps, kakao, messenger, ui } = checkRooms();
    kakao.addRoom({ activeMembersCount: 4, chatId: "703", chatName: "소개원실", kind: "group", memberUserIds: [KIM, PARK] });
    kakao.add("703", PARK, "703 첫 말");
    const call = kakao.add("703", KIM, "티메, 회의 잡아줘");
    expect(await sendToRoom({ ...deps, roomCheck: true }, "703", "링크예요", call.logId)).toMatchObject({ detail: "landed", outcome: "accepted" });
    expect(ui.scanned).toEqual(["소개원실"]);
    expect(ui.roomPosts).toEqual([{ chatId: "703", text: "링크예요" }]);
    expect(messenger.sent).toEqual([]);
    // Its window need not end with the answered message: the name picks the room.
    ui.shown.set("703", [{ sender: "김민지", text: "다른 말" }]);
    expect(await sendToRoom({ ...deps, roomCheck: true }, "703", "또요", call.logId)).toMatchObject({ outcome: "accepted" });
    // Without the room check it still goes by name, as before.
    const again = kakao.add("703", KIM, "다시");
    expect(await sendToRoom(deps, "703", "네", again.logId)).toMatchObject({ outcome: "accepted" });
    expect(messenger.sent).toEqual([{ chatId: "703", name: "소개원실", text: "네" }]);
  });

  it("never sends to a group the name rule cannot address by its title, and keeps open chats on kakaocli", async () => {
    const { deps, kakao, messenger, ui } = checkRooms();
    kakao.addRoom({ activeMembersCount: 9, chatId: "704", chatName: "공개방", kind: "group", openChat: true });
    const call = kakao.add("704", KIM, "티메?");
    expect(await sendToRoom({ ...deps, roomCheck: true }, "704", "네", call.logId)).toMatchObject({ outcome: "accepted" });
    expect(messenger.sent).toEqual([{ chatId: "704", name: "공개방", text: "네" }]);
    expect(ui.roomPosts).toEqual([]);
  });

  it("posts in, and leaves, an untitled group by its members' names, in the window that shows its /kickout", async () => {
    const { deps, kakao, ui } = checkRooms();
    const kickout = kakao.add("702", PARK, "/kickout");
    expect(await sendToRoom(deps, "702", "타임래빗이 이 방에서 나갈게요.", kickout.logId)).toMatchObject({ outcome: "accepted" });
    expect(await leaveRoom(deps, "702", kickout.logId)).toMatchObject({ detail: "left", outcome: "accepted" });
    expect(ui.scanned).toEqual(["김민지, 박서준", "김민지, 박서준"]);
    expect(ui.roomLeaves).toEqual(["702"]);
    expect((await kakao.rooms()).map((room) => room.chatId)).toEqual(expect.arrayContaining(["700", "701"]));
    expect(ui.left).toEqual([]);
  });

  it("posts and leaves nothing when no window shows the message", async () => {
    const { deps, kakao, ui } = checkRooms();
    const kickout = kakao.add("700", KIM, "/kickout");
    // The room's window shows older messages only, as one scrolled away would.
    ui.shown.set("700", [{ sender: "김민지", text: "700 둘째 말" }]);
    expect(await sendToRoom(deps, "700", "안녕히", kickout.logId)).toMatchObject({ detail: "no window shows the room's messages", outcome: "failed" });
    expect(await leaveRoom(deps, "700", kickout.logId)).toMatchObject({ outcome: "failed" });
    expect(ui.roomPosts).toEqual([]);
    expect(ui.roomLeaves).toEqual([]);
  });

  it("acts in no room when two windows show the same messages, and in the right one when the other copies only the newest", async () => {
    const { deps, kakao, ui } = checkRooms();
    const kickout = kakao.add("700", KIM, "/kickout");
    // Another room with the same title whose newest message copies the /kickout, from a member of the same name.
    ui.shown.set("701", [
      { sender: "박서준", text: "701 첫 말" },
      { sender: "김민지", text: "701 둘째 말" },
      { sender: "김민지", text: "/kickout" },
    ]);
    expect(await leaveRoom(deps, "700", kickout.logId)).toMatchObject({ detail: "left", outcome: "accepted" });
    expect(ui.roomLeaves).toEqual(["700"]);

    const again = checkRooms();
    const copied = again.kakao.add("700", KIM, "/kickout");
    // A copy of the whole run: the two windows cannot be told apart.
    again.ui.shown.set("701", [
      { sender: "박서준", text: "700 첫 말" },
      { sender: "김민지", text: "700 둘째 말" },
      { sender: "김민지", text: "/kickout" },
    ]);
    expect(await leaveRoom(again.deps, "700", copied.logId)).toMatchObject({ detail: "2 windows show the room's messages", outcome: "failed" });
    expect(again.ui.roomLeaves).toEqual([]);
  });

  it("posts what answers no message where the room's three newest messages show", async () => {
    const { deps, kakao, ui } = checkRooms();
    kakao.add("700", RECORDED.account, "주최자가 정해졌어요");
    // The other room ends with the same line of the account's.
    kakao.add("701", RECORDED.account, "주최자가 정해졌어요");
    expect(await sendToRoom(deps, "700", "안녕하세요, 타임래빗이에요.", null)).toMatchObject({ outcome: "accepted" });
    expect(ui.roomPosts).toEqual([{ chatId: "700", text: "안녕하세요, 타임래빗이에요." }]);
  });

  it("tries again later when a message arrives while the check runs, or the window changes before the post", async () => {
    const { deps, kakao, ui } = checkRooms();
    const call = kakao.add("700", KIM, "타임래빗, 스터디 잡아줘");
    kakao.afterRecentRead = () => void kakao.add("700", PARK, "방금 온 말");
    expect(await sendToRoom(deps, "700", "링크예요", call.logId)).toMatchObject({ detail: "the room changed during the check", outcome: "not_started" });
    ui.afterScan = () => void ui.shown.set("700", [{ sender: "박서준", text: "바뀐 창" }]);
    expect(await sendToRoom(deps, "700", "링크예요", call.logId)).toMatchObject({ detail: "window changed", outcome: "not_started" });
    expect(ui.roomPosts).toEqual([]);
  });

  it("never leaves a room outside the name rule without the message that asked, nor an open chat", async () => {
    const { deps, kakao, ui } = checkRooms();
    expect(await leaveRoom(deps, "700", null)).toMatchObject({ detail: "name not unique and no message to check the room by", outcome: "failed" });
    kakao.addRoom({ chatId: "703", kind: "group", memberNames: ["김민지"], memberUserIds: [KIM], openChat: true });
    const kickout = kakao.add("703", KIM, "/kickout");
    expect((await leaveRoom(deps, "703", kickout.logId)).outcome).toBe("failed");
    expect((await sendToRoom(deps, "703", "안녕", kickout.logId)).detail).toBe("room not sendable");
    expect(ui.scanned).toEqual([]);
  });

  it("does nothing when the room's own window gives no sender for a message and another room copies the run", async () => {
    const { deps, kakao, ui } = checkRooms();
    // Park's run in 700 has a picture in it, so the window names no sender for the call after it.
    const call = kakao.add("700", PARK, "타임래빗, 스터디 잡아줘");
    const own = kakao.messages_.filter((message) => message.chatId === "700").slice(-3);
    ui.shown.set("700", own.map((message, index) => ({ sender: index === 2 ? "" : (kakao.users_.get(message.authorId)?.[0] ?? ""), text: message.text })));
    // Park copies the same run into the other room with the same title.
    ui.shown.set("701", own.map((message) => ({ sender: kakao.users_.get(message.authorId)?.[0] ?? "", text: message.text })));
    expect(await sendToRoom(deps, "700", "링크예요", call.logId)).toMatchObject({ detail: "2 windows might show the room's messages", outcome: "failed" });
    expect(ui.roomPosts).toEqual([]);
  });

  it("does nothing in an untitled group whose members' names no chat-list label lists", async () => {
    const { deps, kakao, ui } = checkRooms();
    const kickout = kakao.add("702", PARK, "/kickout");
    // The list shows a label with another name, and one with a name more.
    ui.labels = ["스터디방", "스터디방", "김민지, 이서연", "김민지, 박서준, 이서연"];
    expect(await sendToRoom(deps, "702", "안녕히", kickout.logId)).toMatchObject({ detail: "no chat-list label", outcome: "failed" });
    expect(await leaveRoom(deps, "702", kickout.logId)).toMatchObject({ detail: "no chat-list label", outcome: "failed" });
    ui.unavailable = true;
    expect(await sendToRoom(deps, "702", "안녕히", kickout.logId)).toMatchObject({ detail: "chat list unavailable", outcome: "not_started" });
    expect(ui.scanned).toEqual([]);
    expect(ui.roomPosts).toEqual([]);
    expect(ui.roomLeaves).toEqual([]);
  });

  it("fails closed while the helper cannot read a chat window", async () => {
    const { deps, kakao, ui } = checkRooms();
    ui.probed = { ...ui.probed, roomCheck: false };
    const kickout = kakao.add("702", PARK, "/kickout");
    expect(await sendToRoom(deps, "702", "안녕히", kickout.logId)).toMatchObject({ detail: "chat window not recorded", outcome: "failed" });
    expect(await leaveRoom(deps, "702", kickout.logId)).toMatchObject({ detail: "chat window not recorded", outcome: "failed" });
    expect(ui.roomLeaves).toEqual([]);
  });

  it("is uncertain with wrong_room when a post in the checked window lands in another room", async () => {
    const { deps, kakao, ui } = checkRooms();
    const call = kakao.add("700", KIM, "타임래빗, 스터디 잡아줘");
    ui.postInRoom = async (_label, _index, _digest, text) => {
      kakao.add("701", kakao.account, text);
      return { status: "sent" };
    };
    expect(await sendToRoom(deps, "700", "링크예요", call.logId)).toMatchObject({ outcome: "uncertain", reason: "wrong_room" });
  });
});

// A room the account was just invited into holds only the invitation's feed
// line (group-chat-scheduling design 14): an untitled group of Kim and Lee.
const LEE = "900000009";
const GREETING = "안녕하세요, Thyme이에요.";

function invitedRoom(chatId = "704", members = [KIM, LEE]) {
  const made = checkRooms();
  made.kakao.users_.set(LEE, ["이서연"]);
  made.kakao.addRoom({ chatId, kind: "group", memberNames: members.map((userId) => made.kakao.users_.get(userId)![0]!), memberUserIds: members });
  const feed = { byLink: false, feedType: 1, inviter: { nickName: "김민지", userId: Number(KIM) }, members: [{ nickName: "Thyme", userId: Number(RECORDED.account) }] };
  made.kakao.add(chatId, KIM, JSON.stringify(feed), 0);
  return made;
}

describe("the room check of a room with no message (design 14)", () => {
  it("posts the greeting in the one window with no text message, of the one row with the room's label", async () => {
    const { deps, messenger, ui } = invitedRoom();
    expect(await sendToRoom(deps, "704", GREETING, null)).toMatchObject({ detail: "landed", outcome: "accepted" });
    expect(ui.scanned).toEqual(["김민지, 이서연"]);
    expect(ui.roomPosts).toEqual([{ chatId: "704", text: GREETING }]);
    expect(messenger.sent).toEqual([]);
  });

  it("posts nothing when the window shows a text message the room does not hold", async () => {
    const { deps, ui } = invitedRoom();
    ui.shown.set("704", [{ sender: "김민지", text: "다른 방 얘기" }]);
    expect(await sendToRoom(deps, "704", GREETING, null)).toMatchObject({ detail: "no window shows the room's messages", outcome: "failed" });
    expect(ui.roomPosts).toEqual([]);
  });

  it("posts nothing when another room has its label, in the database or in the chat list", async () => {
    // A new group of Kim and Park, beside the untitled group of Kim and Park that has messages.
    const { deps, ui } = invitedRoom("705", [KIM, PARK]);
    expect(await sendToRoom(deps, "705", GREETING, null)).toMatchObject({ detail: "another room has the label of a room with no message", outcome: "failed" });
    expect(ui.scanned).toEqual([]);

    // The chat list shows the label twice, the other row's window still loading.
    const listed = invitedRoom();
    listed.ui.scanRooms = async () => ({ status: "scanned", windows: [{ digest: "a", messages: [] }, { digest: "b", messages: [] }] });
    expect(await sendToRoom(listed.deps, "704", GREETING, null)).toMatchObject({ detail: "2 rows show the label of a room with no message", outcome: "failed" });
    expect(listed.ui.roomPosts).toEqual([]);
  });

  it("posts nothing when a group of the same members appears between the scan and the post, and fails when tried again", async () => {
    // The reviewer's reproduction: a twin at the top of the chat list after the scan, with the same empty window.
    const { deps, kakao, ui } = invitedRoom();
    const feed = kakao.messages_.find((message) => message.chatId === "704")!.text;
    ui.afterScan = () => {
      kakao.addRoom({ activeMembersCount: 3, chatId: "706", kind: "group", memberNames: ["김민지", "이서연"], memberUserIds: [KIM, LEE] });
      kakao.add("706", KIM, feed, 0);
      kakao.rooms_ = [kakao.rooms_.find((room) => room.chatId === "706")!, ...kakao.rooms_.filter((room) => room.chatId !== "706")];
    };
    expect(await sendToRoom(deps, "704", GREETING, null)).toMatchObject({ detail: "another room took the label of a room with no message", outcome: "not_started" });
    expect(ui.roomPosts).toEqual([]);
    expect(await sendToRoom(deps, "704", GREETING, null)).toMatchObject({ detail: "another room has the label of a room with no message", outcome: "failed" });
    expect(ui.roomPosts).toEqual([]);
  });

  it("checks both the chat list and the database again just before the post", async () => {
    // The list shows the label twice after the scan, the database still one room.
    const listed = invitedRoom();
    const shown = (await listed.ui.chatListNames())!;
    listed.ui.afterScan = () => void (listed.ui.labels = [...shown, "김민지, 이서연"]);
    expect(await sendToRoom(listed.deps, "704", GREETING, null)).toMatchObject({ outcome: "not_started" });
    // The database gains a group of the same members, the list (fixed here) still shows one row.
    const stored = invitedRoom();
    stored.ui.labels = await stored.ui.chatListNames();
    stored.ui.afterScan = () => void stored.kakao.addRoom({ chatId: "707", kind: "group", memberNames: ["김민지", "이서연"], memberUserIds: [KIM, LEE] });
    expect(await sendToRoom(stored.deps, "704", GREETING, null)).toMatchObject({ outcome: "not_started" });
    expect([...listed.ui.roomPosts, ...stored.ui.roomPosts]).toEqual([]);
  });

  it("tries again later when KakaoTalk has not drawn the new room's row yet", async () => {
    // No label in the chat list for the new room yet.
    const { deps, ui } = invitedRoom();
    ui.labels = ["스터디방", "스터디방", "김민지, 박서준"];
    expect(await sendToRoom(deps, "704", GREETING, null)).toMatchObject({ detail: "no chat-list label", outcome: "not_started" });
    // The label is listed, but the scan finds no row with it.
    ui.labels = null;
    ui.scanRooms = async () => ({ status: "scanned", windows: [] });
    expect(await sendToRoom(deps, "704", GREETING, null)).toMatchObject({ detail: "no row shows the label of a room with no message yet", outcome: "not_started" });
    expect(ui.roomPosts).toEqual([]);
  });

  it("tries again later when the first message arrives while the check runs", async () => {
    const { deps, kakao, ui } = invitedRoom();
    kakao.afterRecentRead = () => void kakao.add("704", LEE, "안녕하세요");
    expect(await sendToRoom(deps, "704", GREETING, null)).toMatchObject({ detail: "the room changed during the check", outcome: "not_started" });
    // Then the room's newest messages are its check, as for any post that answers none.
    expect(await sendToRoom(deps, "704", GREETING, null)).toMatchObject({ outcome: "accepted" });
    expect(ui.roomPosts).toEqual([{ chatId: "704", text: GREETING }]);
  });
});

type Sent = { readonly path: string; readonly body: Record<string, unknown>; readonly secret: string };

function relay(answers: (sent: Sent) => HttpAnswer = () => ({ body: null, status: 200 }), kakao = new FakeKakao()) {
  const sent: Sent[] = [];
  let saved: RelayState | null = null;
  let now = 1795700000000;
  const ui = new FakeUi(kakao, null);
  const messenger = new FakeMessenger(kakao);
  const instance = new MacRelay({
    ...quick,
    config: { groupEvents: false, inboundSecret: "in", outboxSecret: "out" },
    db: kakao,
    messenger,
    now: () => now,
    post: async (path, body, secret) => {
      const entry = { body: JSON.parse(body) as Record<string, unknown>, path, secret };
      sent.push(entry);
      return answers(entry);
    },
    store: { load: async () => saved, save: async (state) => void (saved = state) },
    ui,
  });
  return { advance: (ms: number) => void (now += ms), instance, kakao, messenger, saved: () => saved, sent, ui };
}

describe("watcher", () => {
  it("marks only the oldest row of a group it had not seen as the room's first, again after a retry, and asks nothing of other rooms (group-chat-scheduling design 17)", async () => {
    let status = 503;
    const { instance, kakao, sent } = relay(() => ({ body: null, status }));
    await instance.start();
    const asked: string[] = [];
    const oldestLogId = kakao.oldestLogId.bind(kakao);
    kakao.oldestLogId = async (chatId: string) => (asked.push(chatId), oldestLogId(chatId));
    // A marked group and a 1:1 room are never asked about.
    kakao.add(RECORDED.group, RECORDED.host, "늘 있던 방");
    kakao.add(RECORDED.hostRoom, RECORDED.host, "안녕하세요");
    kakao.addRoom({ chatId: "801", kind: "group", memberUserIds: [RECORDED.host] });
    kakao.add("801", RECORDED.host, "첫 메시지");
    kakao.add("801", RECORDED.host, "둘째 메시지");
    await instance.watchOnce();
    expect(asked).toEqual(["801"]);
    const firsts = () => sent.filter((entry) => entry.body.roomId === "801").map((entry) => [entry.body.text, entry.body.firstInRoom]);
    // The service did not answer: nothing is marked, and the next pass says it again.
    expect(firsts()).toEqual([["첫 메시지", true]]);
    status = 200;
    await instance.watchOnce();
    expect(firsts()).toEqual([["첫 메시지", true], ["첫 메시지", true], ["둘째 메시지", undefined]]);
    kakao.add("801", RECORDED.host, "셋째 메시지");
    await instance.watchOnce();
    expect(firsts().at(-1)).toEqual(["셋째 메시지", undefined]);
    expect(asked).toEqual(["801", "801"]);
  });

  it("marks no first message when the invitation line is the room's oldest row, in an open chat, or in a room that holds older rows", async () => {
    const { instance, kakao, sent } = relay();
    await instance.start();
    const feed = JSON.stringify({ byLink: false, feedType: 1, inviter: { userId: Number(RECORDED.host) }, members: [{ userId: Number(RECORDED.account) }] });
    kakao.addRoom({ chatId: "802", kind: "group", memberUserIds: [RECORDED.host] });
    kakao.add("802", RECORDED.host, feed, 0);
    kakao.add("802", RECORDED.host, "안녕하세요");
    kakao.addRoom({ chatId: "803", kind: "group", memberUserIds: [RECORDED.host], openChat: true });
    kakao.add("803", RECORDED.host, "오픈채팅 첫 메시지");
    kakao.addRoom({ chatId: "804", kind: "group", memberUserIds: [RECORDED.host] });
    kakao.add("804", RECORDED.host, "오래된 메시지", 1, 1_700_000_000);
    kakao.add("804", RECORDED.host, "새 메시지");
    await instance.watchOnce();
    const texts = sent.filter((entry) => entry.body.kind === "group_message");
    expect(texts.map((entry) => entry.body.text)).toEqual(["안녕하세요", "오픈채팅 첫 메시지", "새 메시지"]);
    for (const entry of texts) expect(entry.body).not.toHaveProperty("firstInRoom");
  });

  it("replays no history on the first start and forwards the host's next message", async () => {
    const { instance, kakao, sent } = relay();
    await instance.start();
    expect(await instance.watchOnce()).toBe(0);
    kakao.add(RECORDED.hostRoom, RECORDED.host, "다음 주 화요일 가능해요?");
    kakao.add(RECORDED.hostRoom, RECORDED.account, "own reply");
    expect(await instance.watchOnce()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ body: { relay: "mac", roomId: RECORDED.hostRoom, text: "다음 주 화요일 가능해요?" }, path: "/kakaotalk/webhook", secret: "in" });
    expect(await instance.watchOnce()).toBe(0);
  });

  it("keeps the mark until the service answers, and drops a final refusal", async () => {
    let status = 503;
    const { instance, kakao, saved, sent } = relay(() => ({ body: null, status }));
    await instance.start();
    const first = kakao.add(RECORDED.hostRoom, RECORDED.host, "one");
    kakao.add(RECORDED.hostRoom, RECORDED.host, "two");
    await instance.watchOnce();
    expect(sent.map((entry) => entry.body.text)).toEqual(["one"]);
    expect(saved()!.marks[RECORDED.hostRoom]).not.toBe(first.logId);
    status = 409;
    await instance.watchOnce();
    expect(sent.map((entry) => entry.body.text)).toEqual(["one", "one", "two"]);
    expect(await instance.watchOnce()).toBe(0);
  });

  it("resumes from the saved marks after a restart", async () => {
    const first = relay();
    await first.instance.start();
    first.kakao.add(RECORDED.hostRoom, RECORDED.host, "before restart");
    await first.instance.watchOnce();
    const state = first.saved();
    first.kakao.add(RECORDED.hostRoom, RECORDED.host, "after restart");

    const sent: string[] = [];
    const second = new MacRelay({
      ...quick,
      config: { groupEvents: false, inboundSecret: "in", outboxSecret: "out" },
      db: first.kakao,
      messenger: new FakeMessenger(first.kakao),
      now: Date.now,
      post: async (_path, body) => {
        sent.push(JSON.parse(body).text as string);
        return { body: null, status: 200 };
      },
      store: { load: async () => state, save: async () => {} },
      ui: new FakeUi(first.kakao),
    });
    await second.start();
    await second.watchOnce();
    expect(sent).toEqual(["after restart"]);
  });

  // A relay whose store starts with this state, and the lines it logs.
  function restarted(state: RelayState, kakao = new FakeKakao()) {
    let saved: RelayState | null = state;
    const sent: Record<string, unknown>[] = [];
    const logged: string[] = [];
    const instance = new MacRelay({
      ...quick,
      config: { groupEvents: false, inboundSecret: "in", outboxSecret: "out" },
      db: kakao,
      log: (message, fields) => void logged.push(JSON.stringify([message, fields ?? null])),
      messenger: new FakeMessenger(kakao),
      now: () => 1795700000000,
      post: async (_path, body) => {
        sent.push(JSON.parse(body) as Record<string, unknown>);
        return { body: null, status: 200 };
      },
      store: { load: async () => saved, save: async (next) => void (saved = next) },
      ui: new FakeUi(kakao),
    });
    return { instance, kakao, logged, saved: () => saved, sent };
  }

  it("starts over, as on a first start, when its marks are another account's, and logs that without the ID", async () => {
    // The Mac signed in to another account: the old marks would replay the new account's history.
    const { instance, kakao, logged, saved, sent } = restarted({ account: accountMarker("900000099"), marks: { [RECORDED.hostRoom]: "1" }, startedAt: 1 });
    await instance.start();
    expect(saved()).toEqual({
      account: accountMarker(RECORDED.account),
      marks: Object.fromEntries((await kakao.rooms()).map((room) => [room.chatId, room.lastLogId])),
      startedAt: 1795700000,
    });
    expect(await instance.watchOnce()).toBe(0);
    expect(sent).toEqual([]);
    expect(logged).toEqual([JSON.stringify(["account changed, starting over", null])]);
    // The state keeps a SHA-256 of the account's user ID, never the ID itself.
    expect(JSON.stringify(saved())).not.toContain(RECORDED.account);
    expect(accountMarker(RECORDED.account)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("keeps the marks of a state from before the account was kept, and of the same account", async () => {
    // Marks just before the host's recorded "테스트" (fixtures/db), as a relay stopped there left them:
    // the host's messages after it are still sent.
    const behind = { [RECORDED.hostRoom]: "3982032822233573377" };
    // The installed relay's state has no account: it takes the current one's and keeps its marks.
    const legacy = restarted({ marks: behind, startedAt: 1 });
    await legacy.instance.start();
    expect(legacy.saved()).toEqual({ account: accountMarker(RECORDED.account), marks: behind, startedAt: 1 });
    expect(legacy.logged).toEqual([]);
    await legacy.instance.watchOnce();
    expect(legacy.sent.map((event) => event.text)).toContain("테스트");
    // The same account's marks stand as they are too.
    const same = restarted({ account: accountMarker(RECORDED.account), marks: behind, startedAt: 1 });
    await same.instance.start();
    expect(same.saved()).toEqual({ account: accountMarker(RECORDED.account), marks: behind, startedAt: 1 });
    await same.instance.watchOnce();
    expect(same.sent.map((event) => event.text)).toContain("테스트");
  });

  it("reads a room first seen after the start from the start time, so a first code message arrives", async () => {
    const { instance, kakao, sent } = relay();
    await instance.start();
    kakao.addRoom({ chatId: "555", directMemberUserId: "77", lastLogId: "0", memberNames: ["New Host"] });
    kakao.add("555", "77", "FMAT-7K3Q9M2XWA", 1, 1795700001);
    await instance.watchOnce();
    expect(sent.map((entry) => entry.body.text)).toEqual(["FMAT-7K3Q9M2XWA"]);
  });
});

describe("claims and heartbeat", () => {
  it("claims with the sendable and member rooms, sends, and reports accepted", async () => {
    const { instance, kakao, messenger, sent } = relay((entry) =>
      entry.path === "/kakaotalk/outbox/claim"
        ? { body: { id: "m1", leaseToken: "token-0123456789abcdef", mode: "reply", roomId: RECORDED.hostRoom, text: "회의 요약" }, status: 200 }
        : { body: { state: "accepted" }, status: 200 },
    );
    await instance.start();
    const result = await instance.claimOnce();
    expect(result).toMatchObject({ outcome: { outcome: "accepted" }, status: "done" });
    expect(sent[0]).toMatchObject({ body: { memberRooms: [RECORDED.group], postedRooms: [], relay: "mac", replyableRooms: [RECORDED.hostRoom] }, secret: "out" });
    expect(sent[1]).toMatchObject({ body: { leaseToken: "token-0123456789abcdef", outcome: "accepted" }, path: "/kakaotalk/outbox/m1/result" });
    expect(messenger.sent.map((entry) => entry.text)).toEqual(["회의 요약"]);
    expect(kakao.messages_.at(-1)).toMatchObject({ chatId: RECORDED.hostRoom, text: "회의 요약" });
  });

  it("reports the wrong_room reason", async () => {
    const { instance, messenger, sent } = relay((entry) =>
      entry.path === "/kakaotalk/outbox/claim"
        ? { body: { id: "m2", leaseToken: "token-0123456789abcdef", mode: "reply", roomId: RECORDED.hostRoom, text: "요약" }, status: 200 }
        : { body: null, status: 200 },
    );
    messenger.into = RECORDED.group;
    await instance.start();
    await instance.claimOnce();
    expect(sent[1]!.body).toEqual({ leaseToken: "token-0123456789abcdef", outcome: "uncertain", reason: "wrong_room", relay: "mac" });
  });

  it("refuses a nudge, and does not claim while the screen is locked", async () => {
    const { instance, messenger, sent, ui } = relay((entry) =>
      entry.path === "/kakaotalk/outbox/claim"
        ? { body: { displayName: "Test Host", id: "n1", leaseToken: "token-0123456789abcdef", mode: "nudge", text: "nudge" }, status: 200 }
        : { body: null, status: 200 },
    );
    await instance.start();
    await instance.claimOnce();
    expect(sent[1]!.body.outcome).toBe("failed");
    expect(messenger.sent).toEqual([]);
    ui.probed = { ...ui.probed, locked: true };
    expect(await instance.claimOnce()).toEqual({ status: "locked" });
    expect(sent).toHaveLength(2);
  });

  it("retries a result on 5xx and stops at a 4xx", async () => {
    let results = 0;
    const { instance } = relay((entry) => {
      if (entry.path === "/kakaotalk/outbox/claim") return { body: { id: "m3", leaseToken: "token-0123456789abcdef", mode: "leave", roomId: RECORDED.group }, status: 200 };
      results += 1;
      return { body: null, status: results < 3 ? 503 : 409 };
    });
    await instance.start();
    expect(await instance.claimOnce()).toMatchObject({ outcome: { outcome: "accepted" } });
    expect(results).toBe(3);
  });

  it("lists the groups only the room check reaches while the helper can do it, and passes the answered message on", async () => {
    const { kakao } = checkRooms();
    const kickout = kakao.add("702", PARK, "/kickout");
    const { instance, sent, ui } = relay(
      (entry) =>
        entry.path === "/kakaotalk/outbox/claim"
          ? { body: { answersLogId: kickout.logId, id: "m4", leaseToken: "token-0123456789abcdef", mode: "leave", roomId: "702", text: "" }, status: 200 }
          : { body: null, status: 200 },
      kakao,
    );
    await instance.start();
    expect(await instance.claimOnce()).toMatchObject({ outcome: { detail: "left", outcome: "accepted" } });
    expect(sent[0]!.body).toMatchObject({ checkedRooms: ["700", "701", "702"], groupRooms: [RECORDED.group] });
    expect(ui.roomLeaves).toEqual(["702"]);
    // A helper that cannot read a chat window: no checkedRooms, so the service hands out nothing for those rooms.
    ui.probed = { ...ui.probed, roomCheck: false };
    await instance.claimOnce();
    expect(sent.at(-2)!.path).toBe("/kakaotalk/outbox/claim");
    expect(sent.at(-2)!.body).not.toHaveProperty("checkedRooms");
  });

  it("reads idle and standby answers", async () => {
    let status = 204;
    const { instance } = relay(() => ({ body: status === 409 ? { status: "standby" } : null, status }));
    await instance.start();
    expect(await instance.claimOnce()).toEqual({ status: "idle" });
    status = 409;
    expect(await instance.claimOnce()).toEqual({ status: "standby" });
    status = 500;
    expect(await instance.claimOnce()).toEqual({ status: "error" });
  });

  it("beats with the Mac's meanings of the phone's fields", async () => {
    const { advance, instance, sent, ui } = relay();
    await instance.start();
    await instance.beatOnce();
    expect(sent[0]).toMatchObject({
      body: { accessibilityEnabled: true, kakaoVersion: "26.10.0", listenerEnabled: true, locked: false, postedRooms: [], relay: "mac", replyableRooms: [RECORDED.hostRoom] },
      path: "/kakaotalk/heartbeat",
      secret: "out",
    });
    ui.probed = { ...ui.probed, kakaoRunning: false, trusted: false };
    advance(1000);
    await instance.beatOnce();
    expect(sent[1]!.body).toMatchObject({ accessibilityEnabled: false, listenerEnabled: false });
  });

  it("opens KakaoTalk when it is not running, at most once in five minutes", async () => {
    const { advance, instance, ui } = relay();
    await instance.start();
    await instance.beatOnce();
    expect(ui.opened).toBe(0);
    ui.probed = { ...ui.probed, kakaoRunning: false };
    await instance.beatOnce();
    advance(60_000);
    await instance.beatOnce();
    expect(ui.opened).toBe(1);
    advance(240_000);
    await instance.beatOnce();
    expect(ui.opened).toBe(2);
  });
});

describe("adapters", () => {
  it("maps kakaocli send's output to whether anything was typed", () => {
    const done = { code: 0, stderr: "", stdout: "Message sent to 'Test Host'.", timedOut: false };
    expect(sendAttemptOf(done)).toEqual({ status: "sent" });
    expect(sendAttemptOf({ ...done, code: 1, stderr: "Error: Chat 'Test Host' not found in the chat list" }).status).toBe("chat_not_found");
    expect(sendAttemptOf({ ...done, code: 1, stderr: "Error: KakaoTalk has no open windows" }).status).toBe("not_started");
    expect(sendAttemptOf({ ...done, code: 1, stderr: "Error: Could not find the message input field" }).status).toBe("not_started");
    expect(sendAttemptOf({ ...done, code: 1, stderr: "", timedOut: true }).status).toBe("error");
    expect(sendAttemptOf({ ...done, code: 134, stderr: "Trace/BPT trap" }).status).toBe("error");
    expect(sendAttemptOf({ ...done, code: 1, stderr: "Error: KakaoTalk is showing the login screen but no credentials are stored." }).status).toBe("not_started");
    // A failure that only mentions KakaoTalk and an update may come after typing.
    expect(sendAttemptOf({ ...done, code: 1, stderr: "KakaoTalk update check failed after send" }).status).toBe("error");
  });

  it("passes the key and SQL to kakaocli query and parses its rows", async () => {
    const calls: (readonly string[])[] = [];
    const runner = kakaocliQuery("/bin/kakaocli", "secret-key", null, async (_file, args) => {
      calls.push(args);
      return { code: 0, stderr: "", stdout: JSON.stringify(RECORDED.rooms()), timedOut: false };
    });
    expect(await runner.query("SELECT 1")).toHaveLength(3);
    expect(calls[0]).toEqual(["query", "--key", "secret-key", "SELECT 1"]);
    const failing = kakaocliQuery("/bin/kakaocli", "k", "/db", async () => ({ code: 1, stderr: "PRAGMA key failed", stdout: "", timedOut: false }));
    await expect(failing.query("SELECT 1")).rejects.toThrow("exit 1");
  });

  it("reads the helper's recorded answers, and counts an unreadable probe as locked", async () => {
    const answers: Record<string, string> = {
      leave: '{"detail":"pressed","stage":"pressed"}',
      probe: '{"kakaoRunning":true,"kakaoVersion":"26.10.0","locked":true,"trusted":true}',
      rows: JSON.stringify(RECORDED.rows()),
    };
    const ui = helperUi("/bin/kakao-ax", async (_file, args) => ({ code: 0, stderr: "", stdout: answers[args[0]!] ?? "", timedOut: false }));
    // A helper built before the room check says nothing of it: no room check.
    expect(await ui.probe()).toEqual({ kakaoRunning: true, kakaoVersion: "26.10.0", locked: true, roomCheck: false, trusted: true });
    expect(await ui.chatListNames()).toEqual(["Test Host", "테스트 그룹", "카카오계정"]);
    expect(await ui.leave("테스트 그룹")).toEqual({ detail: "pressed", stage: "pressed" });
    const broken = helperUi("/bin/kakao-ax", async () => ({ code: 2, stderr: "", stdout: '{"available":false,"names":null}', timedOut: false }), async () => {});
    expect(await broken.chatListNames()).toBeNull();
    expect((await broken.probe()).locked).toBe(true);
  });

  it("opens KakaoTalk and reads the chat list once more when its window is closed", async () => {
    const calls: string[] = [];
    let opened = false;
    const ui = helperUi(
      "/bin/kakao-ax",
      async (file, args) => {
        calls.push(file === "/usr/bin/open" ? "open" : args[0]!);
        if (file === "/usr/bin/open") opened = true;
        return opened && file !== "/usr/bin/open"
          ? { code: 0, stderr: "", stdout: JSON.stringify(RECORDED.rows()), timedOut: false }
          : { code: file === "/usr/bin/open" ? 0 : 2, stderr: "", stdout: '{"available":false,"names":null}', timedOut: false };
      },
      async () => {},
    );
    expect(await ui.chatListNames()).toEqual(["Test Host", "테스트 그룹", "카카오계정"]);
    expect(calls).toEqual(["rows", "open", "rows"]);
  });

  it("reads the helper's room check answers, and fails closed on anything else", async () => {
    const digest = "a".repeat(64);
    const answers: Record<string, string> = {
      "room-leave": '{"detail":"pressed","stage":"pressed"}',
      "room-post": '{"detail":"typed","stage":"typed"}',
      "room-scan": JSON.stringify({ stage: "scanned", windows: [{ digest, messages: [{ sender: "김민지", text: "/kickout" }, { sender: null, text: "안녕히" }] }] }),
    };
    const calls: (readonly string[])[] = [];
    const ui = helperUi("/bin/kakao-ax", async (_file, args) => {
      calls.push(args);
      return { code: 0, stderr: "", stdout: answers[args[0]!] ?? "", timedOut: false };
    });
    expect(await ui.scanRooms("스터디방")).toEqual({ status: "scanned", windows: [{ digest, messages: [{ sender: "김민지", text: "/kickout" }, { sender: null, text: "안녕히" }] }] });
    expect(await ui.postInRoom("스터디방", 0, digest, "안녕히")).toEqual({ status: "sent" });
    expect(await ui.leaveInRoom("스터디방", 0, digest)).toEqual({ detail: "pressed", stage: "pressed" });
    expect(calls).toEqual([
      ["room-scan", "--label", "스터디방"],
      ["room-post", "--label", "스터디방", "--index", "0", "--digest", digest, "--text", "안녕히"],
      ["room-leave", "--label", "스터디방", "--index", "0", "--digest", digest],
    ]);

    const answer = (stdout: string, code = 0, timedOut = false) => helperUi("/bin/kakao-ax", async () => ({ code, stderr: "", stdout, timedOut }));
    expect(await answer('{"stage":"unrecorded","detail":"message list not recorded"}', 3).scanRooms("x")).toEqual({ detail: "message list not recorded", status: "unrecorded" });
    expect(await answer('{"stage":"not_found","detail":"0 rows"}', 3).scanRooms("x")).toEqual({ status: "scanned", windows: [] });
    // A window with a bad digest or a message without text is no scan.
    expect((await answer(JSON.stringify({ stage: "scanned", windows: [{ digest: "x", messages: [] }] })).scanRooms("x")).status).toBe("unavailable");
    expect((await answer(JSON.stringify({ stage: "scanned", windows: [{ digest, messages: [{ sender: "a" }] }] })).scanRooms("x")).status).toBe("unavailable");
    expect((await answer("", 1).scanRooms("x")).status).toBe("unavailable");
    expect((await answer('{"stage":"unrecorded"}', 3).postInRoom("x", 0, digest, "t")).status).toBe("refused");
    expect((await answer('{"stage":"changed"}', 4).postInRoom("x", 0, digest, "t")).status).toBe("not_started");
    // A crash or a timeout may come after typing.
    expect((await answer("", 134).postInRoom("x", 0, digest, "t")).status).toBe("error");
    expect((await answer('{"stage":"typed"}', 0, true).postInRoom("x", 0, digest, "t")).status).toBe("error");
    expect((await answer('{"stage":"changed","detail":"window changed"}', 4).leaveInRoom("x", 0, digest)).stage).toBe("changed");
    expect((await answer("", 1).leaveInRoom("x", 0, digest)).stage).toBe("no_menu");
    expect((await answer('{"kakaoRunning":true,"locked":false,"roomCheck":true,"trusted":true}').probe()).roomCheck).toBe(true);
  });

  it("writes the state file only for its owner", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "mac-relay-")), "state", "state.json");
    const store = fileStore(path);
    expect(await store.load()).toBeNull();
    await store.save({ marks: { [RECORDED.hostRoom]: "3982372862361772034" }, startedAt: 1795700000 });
    expect(await store.load()).toEqual({ marks: { [RECORDED.hostRoom]: "3982372862361772034" }, startedAt: 1795700000 });
    expect(statSync(path).mode & 0o777).toBe(0o600);
  });
});
