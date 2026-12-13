import { afterEach, afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eventsFor } from "../../apps/kakaotalk-mac-relay/src/events";
import { MacRelay } from "../../apps/kakaotalk-mac-relay/src/relay";
import { FakeKakao, FakeMessenger, FakeUi } from "../../apps/kakaotalk-mac-relay/src/testing";
import type { RoomAnswerView } from "../../lib/contracts/group-meeting";
import { ROOM_LINES } from "../../lib/server/channel-texts";
import { createGroupCloseHandler, readOptions } from "../../lib/server/group-close";
import { GROUP_CLOSE_JOB, openGroupToken, readGroup } from "../../lib/server/group-meetings";
import { IMESSAGE_SEND_JOB, outboxSealContext } from "../../lib/server/imessage-outbox";
import { GROUP_NAMES, ROOM_CALL_JOB } from "../../lib/server/kakaotalk-groups";
import { queueKakaoTalkLeave } from "../../lib/server/kakaotalk-outbox";
import { createRoomCallHandler } from "../../lib/server/kakaotalk-room-call";
import { kakaotalkUserHash } from "../../lib/server/kakaotalk-identities";
import { GREETING_CLOCK_SKEW_MINUTES, GREETING_MAX_AGE_MINUTES, greetingsToday } from "../../lib/server/kakaotalk-receiver";
import { createRoomChoiceHandler, ROOM_CHOICE_JOB, type RoomCommandDependencies } from "../../lib/server/kakaotalk-room-commands";
import { claimRoomStart, createClaimableStart, createRoomReadyHandler, type RoomMeetingDependencies } from "../../lib/server/kakaotalk-room-meetings";
import { answeredLogId } from "../../lib/server/kakaotalk-room-posts";
import { publishRoomMeetingsReady, ROOM_READY_JOB } from "../../lib/server/kakaotalk-room-ready";
import { channelHash } from "../../lib/server/photon-receiver";
import { createRoomAnswerHandler } from "../../lib/server/requester-routes";
import { openToken } from "../../lib/server/token-encryption";
import { day, groupMeetingHarness, PEOPLE, type Person } from "./support/group-meetings";
import { call, ORIGIN } from "./support/guests";
import { hostWithUser } from "./support/imessage";
import { kakaotalkRelay, newKakaoTalkRoom, RELAY_INBOUND_SECRET, RELAY_OUTBOX_SECRET, relayRoutes } from "./support/kakaotalk-relay";
import { makeHostReady } from "./support/ready-host";
import { jobFor, runJob, testTokenKey } from "./support/requests";

// Leaving and the room check (group-chat-scheduling task 5.1, design 9 and
// 10) with the Mac relay's stand-in: the daemon's own loop
// (apps/kakaotalk-mac-relay/src/relay.ts) reads a stand-in KakaoTalk
// database, posts its events to the real webhook, claims from the real
// outbox and acts through a stand-in helper whose chat windows show each
// room's newest messages. Every member message goes through the receipt job,
// where the room's fixed commands run, as on the Mac mini. A group the name
// rule cannot address (no title of its own, or a title another room has) is
// posted in and left only in the window that shows the message being
// answered, or, for a post that answers none, the room's three newest messages.

const harness = groupMeetingHarness();
const { closeDeps, db, im, joinWithGoogle, linkedHost } = harness;
const mac = kakaotalkRelay(db, { KAKAOTALK_ACTIVE_RELAY: "mac" });
const keys = { tokenKey: testTokenKey, tokenKeys: [testTokenKey] };
const roomDeps: RoomMeetingDependencies = { db, origin: ORIGIN, ...keys };
const rooms: RoomCommandDependencies = { ...roomDeps, activeRelay: "mac", enabled: true, names: GROUP_NAMES };
const saved: Record<string, string | undefined> = {};

beforeAll(() => {
  // Room meetings are on for this suite (kakaotalk-room-switch.ts).
  for (const [name, value] of Object.entries({
    KAKAOTALK_GREETINGS_DAILY: "1000000",
    KAKAOTALK_GROUP_DAILY_REPLIES: "1000000",
    KAKAOTALK_GROUPS_DAILY_REPLIES: "1000000",
    KAKAOTALK_ROOM_MEETINGS: "1",
  })) {
    saved[name] = process.env[name];
    process.env[name] = value;
  }
});

afterAll(async () => {
  await mac.quiet();
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

// groupEvents: membership events, on unless set false on the Mac mini.
function macRelay(groupEvents = false) {
  const kakao = new FakeKakao();
  const ui = new FakeUi(kakao);
  const messenger = new FakeMessenger(kakao);
  const relay = new MacRelay({
    config: { groupEvents, inboundSecret: RELAY_INBOUND_SECRET, outboxSecret: RELAY_OUTBOX_SECRET },
    db: kakao,
    landingMs: 50,
    landingStepMs: 10,
    messenger,
    now: Date.now,
    post: relayRoutes(mac.deps),
    sleep: async () => {},
    store: { load: async () => null, save: async () => {} },
    ui,
  });
  return { kakao, messenger, relay, ui };
}

let current: ReturnType<typeof macRelay>;

beforeEach(async () => {
  await mac.quiet();
  current = macRelay();
  await current.relay.start();
  expect((await current.relay.beatOnce()).status).toBe(200);
});

// ---------------------------------------------------------------------------
// Rooms, members and their messages, in the stand-in KakaoTalk

type Member = { readonly name: string; readonly userId: string; readonly hash: string };

let lastUser = 880_000_000_000 + Math.floor(Math.random() * 1_000_000) * 1000;
function member(name: string): Member {
  lastUser += 1;
  const userId = String(lastUser);
  current.kakao.users_.set(userId, [name]);
  return { hash: kakaotalkUserHash(testTokenKey, userId), name, userId };
}

// Whether group() makes a room the account was just added to, which holds no
// row yet, instead of one it has long been in (design 17).
let freshRooms = false;

// A group of these members: titled, or untitled, so its chat-list label lists them.
// Unless freshRooms, it holds a row from before the relay first started, as a
// room the account has long been in does, so its next message is not its first.
function group(title: string, members: readonly Member[]) {
  const chatId = newKakaoTalkRoom();
  current.kakao.addRoom({
    activeMembersCount: members.length + 1,
    chatId,
    chatName: title,
    kind: "group",
    memberNames: title ? [] : members.map((who) => who.name),
    memberUserIds: members.map((who) => who.userId),
  });
  if (!freshRooms && members[0]) current.kakao.add(chatId, members[0].userId, "예전 메시지", 1, 1_700_000_000);
  return chatId;
}

const space = (roomId: string) => channelHash(testTokenKey, "kakaotalk", "space", roomId);

// A member writes; the relay's watcher posts the event and its receipt job
// runs. Its outcome, receipt and log ID.
async function say(roomId: string, who: Member, text: string) {
  const { logId } = current.kakao.add(roomId, who.userId, text);
  await current.relay.watchOnce();
  const [receipt] = await db<{ id: string }[]>`select id from app.imessage_receipts where message_id = ${`kakaotalk:${roomId}:log:${logId}`}`;
  expect(await im.runReceipt(receipt!.id, { ...im.receiptDeps(), rooms })).toBe("completed");
  const [after] = await db<{ outcome: string }[]>`select outcome from app.imessage_receipts where id = ${receipt!.id}`;
  return { logId, outcome: after!.outcome, receiptId: receipt!.id };
}

// A call in a room with no meeting starts one before the model
// (group-chat-scheduling design 13): its job, with readings that state
// only the dates a new meeting needs (design 15), so the defaults hold for the rest.
async function runCallStart(receiptId: string) {
  const job = await jobFor(db, ROOM_CALL_JOB, receiptId);
  expect(job).not.toBeNull();
  const deps = { ...roomDeps, activeRelay: "mac" as const, callExtractor: () => async () => ({ asksSomethingElse: false, asksToSchedule: true, durationMinutes: null, participants: null, purpose: null, rangeEnd: day(4), rangeStart: day(0) }), contextExtractor: () => async () => null, conversation: im.receiptDeps().conversation, enabled: true };
  expect(await runJob(db, job!.id, createRoomCallHandler(() => deps))).toBe("completed");
}

const INTRODUCTION = /^안녕하세요, Thyme이에요\. /;

// The answered message a room's open row carries for the relay, from its sealed recipient.
async function answersOf(roomId: string, kind: string) {
  const [row] = await db<{ id: string; recipient_ciphertext: string; sealed_key_id: string }[]>`
    select id, recipient_ciphertext, sealed_key_id from app.imessage_outbox
    where recipient_hash = ${space(roomId)} and kind = ${kind} and state in ('waiting', 'queued') order by created_at desc limit 1
  `;
  const recipient = JSON.parse(openToken([testTokenKey], { ciphertext: row!.recipient_ciphertext, keyId: row!.sealed_key_id }, outboxSealContext(row!.id))) as { answers?: string };
  return recipient.answers ?? null;
}

// Runs the send jobs that freeze a room's rows, then lets the relay claim until nothing is left.
async function drain() {
  const rows = await db<{ id: string }[]>`
    select o.id from app.imessage_outbox o
    join app.jobs j on j.kind = ${IMESSAGE_SEND_JOB} and j.dedupe_key = 'outbox:' || o.id::text and j.state = 'pending'
    where o.channel = 'kakaotalk' and o.state in ('waiting', 'queued')
    order by o.created_at, o.id
  `;
  for (const row of rows) await im.send(row.id);
  const done: { id: string; outcome: string; detail: string }[] = [];
  for (;;) {
    const result = await current.relay.claimOnce();
    if (result.status !== "done") return done;
    done.push({ detail: result.outcome.detail, id: result.id, outcome: result.outcome.outcome });
  }
}

// What the account wrote in a room of the stand-in, oldest first.
const posted = (roomId: string) => current.kakao.messages_.filter((message) => message.chatId === roomId && message.authorId === current.kakao.account).map((message) => message.text);
const stillIn = (roomId: string) => current.kakao.rooms_.some((room) => room.chatId === roomId);

async function outboxRows(roomId: string) {
  return db<{ id: string; kind: string; state: string; failure_category: string | null; dedupe_key: string }[]>`
    select id, kind, state, failure_category, dedupe_key from app.imessage_outbox where recipient_hash = ${space(roomId)} order by created_at, id
  `;
}

async function groupOf(roomId: string) {
  const [row] = await db<{ id: string; left: boolean }[]>`select id, left_at is not null as left from app.kakaotalk_groups where room_hash = ${space(roomId)}`;
  return row!;
}

async function hostNotices(hostAccountId: string) {
  const rows = await db<{ id: string; text_ciphertext: string | null; sealed_key_id: string | null }[]>`
    select id, text_ciphertext, sealed_key_id from app.imessage_outbox
    where host_account_id = ${hostAccountId} and kind = 'notice' and dedupe_key like 'room-host:%' order by created_at, id
  `;
  return rows.map((row) => (row.text_ciphertext ? openToken([testTokenKey], { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id! }, outboxSealContext(row.id)) : null));
}

// A start the organizer called in the room, claimed on its link by this host: a
// meeting at once for a ready host, a start that waits for one still setting up.
async function claimedStart(roomId: string, organizer: Member, hostAccountId: string, participants = 2) {
  const started = await db.begin((tx) =>
    createClaimableStart(tx, roomDeps, {
      groupId: groupIds.get(roomId)!,
      organizerHash: organizer.hash,
      organizerName: organizer.name,
      terms: { durationMinutes: 60, participants, purpose: "스터디", rangeEnd: day(4), rangeStart: day(0) },
    }),
  );
  if ("problem" in started) throw new Error(started.problem);
  expect((await claimRoomStart(roomDeps, started.claimUrl.split("/").at(-1)!, hostAccountId)).outcome).toBe("claimed");
}

const groupIds = new Map<string, string>();

// The room's group row, from its first member message.
async function known(roomId: string, who: Member) {
  await say(roomId, who, "안녕하세요");
  groupIds.set(roomId, (await groupOf(roomId)).id);
}

// A ready host with no linked conversation: nothing can tell them anything.
async function readyHost(displayName = "박주최") {
  const { hostAccountId } = await hostWithUser(db);
  await makeHostReady(db, hostAccountId, { displayName });
  return hostAccountId;
}

// A ready host linked from iMessage, who is told in that conversation.
const toldHost = async () => (await linkedHost()).hostAccountId;

const GOODBYE = "네! 이제 이 방에서 나갈게요. 저의 도움이 다시 필요하시면 초대한 뒤 이름을 불러 주세요.";

// ---------------------------------------------------------------------------

describe("/kickout through the Mac relay (design 9)", () => {
  it("a member's /kickout in a bound room: one goodbye there, the leave, and the host told", async () => {
    const organizer = member("모임장");
    const roomId = group("체크방 하나", [organizer, member("회원")]);
    await known(roomId, organizer);
    const host = await toldHost();
    await claimedStart(roomId, organizer, host);

    expect((await say(roomId, member("내보냄"), "/kickout")).outcome).toBe("command");
    const done = await drain();
    // The claim's line and the introduction's three messages, the goodbye, then the leave.
    expect(done.map((entry) => entry.outcome)).toEqual(Array(6).fill("accepted"));
    // The account left this room alone.
    expect(posted(roomId).at(-1)).toBe(GOODBYE);
    expect(current.ui.left).toEqual(["체크방 하나"]);
    expect(stillIn(roomId)).toBe(false);
    expect((await groupOf(roomId)).left).toBe(true);
    expect((await outboxRows(roomId)).find((row) => row.kind === "leave_room")).toMatchObject({ state: "accepted" });
    expect((await hostNotices(host)).at(-1)).toMatch(/단톡방에서 나가 달라고 해서 나왔어요|asked to leave the KakaoTalk group/);
  });

  it("a room with no binding: the goodbye and the leave, and no host to tell", async () => {
    const someone = member("아무개");
    const roomId = group("체크방 둘", [someone]);
    await known(roomId, someone);
    expect((await say(roomId, someone, "/kickout")).outcome).toBe("command");
    expect(await drain()).toHaveLength(2);
    expect(posted(roomId)).toEqual([GOODBYE]);
    expect(stillIn(roomId)).toBe(false);
    expect((await groupOf(roomId)).left).toBe(true);
  });

  it("a room with a start that lapses: the start ends, its waiting host is told, and the account leaves", async () => {
    const organizer = member("부른분");
    const roomId = group("체크방 셋", [organizer]);
    await known(roomId, organizer);
    // A claimer still setting up, linked from iMessage.
    const { hostAccountId: claimer } = await hostWithUser(db);
    await im.link(claimer);
    await claimedStart(roomId, organizer, claimer);
    expect((await say(roomId, member("다른분"), "/kickout")).outcome).toBe("command");
    const [start] = await db`select 1 from app.kakaotalk_room_meetings where group_id = ${groupIds.get(roomId)!}`;
    expect(start).toBeUndefined();
    expect(await drain()).toHaveLength(3);
    expect(posted(roomId)).toEqual([expect.stringContaining("주최자가 정해졌어요"), GOODBYE]);
    expect(stillIn(roomId)).toBe(false);
    expect((await hostNotices(claimer)).at(-1)).toMatch(/그 모임은 시작하지 않아요|so that meeting will not start/);
  });

  it("a booked room stays: the confirmation goes out, and the account leaves on its own never", async () => {
    const organizer = member("확정자");
    const roomId = group("체크방 넷", [organizer, member("하나"), member("둘")]);
    await known(roomId, organizer);
    const host = await linkedHost();
    await claimedStart(roomId, organizer, host.hostAccountId);
    const [row] = await db<{ group_meeting_id: string }[]>`select group_meeting_id from app.kakaotalk_room_meetings where group_id = ${groupIds.get(roomId)!}`;
    const meeting = (await readGroup(db, row!.group_meeting_id))!;
    const token = openGroupToken([testTokenKey], meeting);
    await googleMember(token, PEOPLE[3]!);
    await googleMember(token, PEOPLE[0]!);
    expect(await runOne(GROUP_CLOSE_JOB, `group:${meeting.id}`, createGroupCloseHandler(() => closeDeps({ origin: ORIGIN })))).toBe("completed");
    expect((await readOptions(db, meeting.id)).length).toBeGreaterThan(0);
    const confirmed = await say(roomId, organizer, "1번으로 확정");
    expect(confirmed.outcome).toBe("command");
    expect(await runOne(ROOM_CHOICE_JOB, `choice:${confirmed.receiptId}`, createRoomChoiceHandler(() => ({ close: closeDeps({ origin: ORIGIN }), keys, origin: ORIGIN })))).toBe("completed");
    expect((await readGroup(db, meeting.id))!.state).toBe("booked");

    await drain();
    expect(posted(roomId).at(-1)).toMatch(/^'스터디' 모임이 정해졌어요: /);
    expect((await outboxRows(roomId)).filter((entry) => entry.kind === "leave_room")).toEqual([]);
    expect(current.ui.left).toEqual([]);
    expect(current.ui.roomLeaves).toEqual([]);
    expect(stillIn(roomId)).toBe(true);
    // The room is still read: a later message is kept as context, not dropped as a left room's.
    expect((await say(roomId, member("셋"), "고마워요")).outcome).toBe("ignored");
    expect((await groupOf(roomId)).left).toBe(false);
  });
});

describe("the room check (design 10)", () => {
  it("an untitled group: the goodbye and the leave go only to the row, labeled with its members, whose window shows the /kickout", async () => {
    const kim = member("김민지");
    const park = member("박서준");
    // Another untitled group of the same two members, with the same chat-list label, listed first.
    const twin = group("", [kim, park]);
    const roomId = group("", [kim, park]);
    await known(twin, kim);
    await known(roomId, kim);
    const kickout = await say(roomId, park, "/kickout");
    expect(kickout.outcome).toBe("command");
    // The goodbye and the leave name the /kickout they answer.
    expect(await answersOf(roomId, "notice")).toBe(kickout.logId);
    expect(await answersOf(roomId, "leave_room")).toBe(kickout.logId);
    const done = await drain();
    expect(done.map((entry) => entry.outcome)).toEqual(["accepted", "accepted"]);
    expect(current.ui.scanned).toEqual(["김민지, 박서준", "김민지, 박서준"]);
    expect(current.ui.roomPosts).toEqual([{ chatId: roomId, text: GOODBYE }]);
    expect(current.ui.roomLeaves).toEqual([roomId]);
    expect(stillIn(twin)).toBe(true);
    expect(posted(twin)).toEqual([]);
    expect((await groupOf(roomId)).left).toBe(true);
    expect((await groupOf(twin)).left).toBe(false);
  });

  it("an untitled group: a call is answered, and its reply names the call and goes only to the row whose window shows it", async () => {
    const kim = member("김민지");
    const park = member("박서준");
    // Another untitled group of the same two members, with the same chat-list label, listed first.
    const twin = group("", [kim, park]);
    const roomId = group("", [kim, park]);
    await known(twin, kim);
    await known(roomId, kim);
    // With room meetings on, a call in a room with no meeting starts one, and its introduction answers it.
    const started = await say(roomId, park, "Thyme, 안녕");
    expect(started.outcome).toBe("command");
    await runCallStart(started.receiptId);
    expect(await answersOf(roomId, "notice")).toBe(started.logId);
    // The introduction's three messages, each through the room check, in order: after the first
    // lands, the next one's check finds the account's own messages after the call.
    expect((await drain()).map((entry) => entry.outcome)).toEqual(["accepted", "accepted", "accepted"]);
    expect(current.ui.scanned).toEqual(["김민지, 박서준", "김민지, 박서준", "김민지, 박서준"]);
    expect(current.ui.roomPosts.map((post) => post.chatId)).toEqual([roomId, roomId, roomId]);
    expect(current.ui.roomPosts[0]!.text).toMatch(INTRODUCTION);
    expect(current.ui.roomPosts[1]!.text).toMatch(/\nhttp:\/\/localhost:3000\/g\/[A-Za-z0-9_-]+$/);
    expect(current.ui.roomPosts[2]!.text).toContain("/help");
    // A call in the room with its meeting goes to the conversation, and its reply names that call.
    const called = await say(roomId, kim, "Thyme, 안녕");
    expect(called.outcome).toBe("forwarded");
    expect(await answersOf(roomId, "turn")).toBe(called.logId);
    const [input] = await db<{ id: string }[]>`select id from app.conversation_inputs where client_input_id = ${called.receiptId}`;
    await im.endTurn(input!.id, "안녕하세요! 무엇을 도와드릴까요?");
    const done = await drain();
    expect(done.map((entry) => entry.outcome)).toEqual(["accepted"]);
    expect(current.ui.scanned).toEqual(["김민지, 박서준", "김민지, 박서준", "김민지, 박서준", "김민지, 박서준"]);
    expect(current.ui.roomPosts.at(-1)).toEqual({ chatId: roomId, text: "안녕하세요! 무엇을 도와드릴까요?" });
    expect(posted(twin)).toEqual([]);
    // kakaocli, which opens the first row that contains a name, is never used.
    expect(current.messenger.sent).toEqual([]);
  });

  it("an untitled group's reply waits while the relay lists no checked room", async () => {
    const kim = member("김민지");
    const roomId = group("", [kim, member("박서준")]);
    await known(roomId, kim);
    const called = await say(roomId, kim, "Thyme, 안녕");
    expect(called.outcome).toBe("command");
    await runCallStart(called.receiptId);
    // A helper that cannot read a chat window: the relay asks for no room check.
    current.ui.probed = { ...current.ui.probed, roomCheck: false };
    expect(await drain()).toEqual([]);
    expect(posted(roomId)).toEqual([]);
    current.ui.probed = { ...current.ui.probed, roomCheck: true };
    expect((await drain()).map((entry) => entry.outcome)).toEqual(["accepted", "accepted", "accepted"]);
    expect(posted(roomId)).toEqual([expect.stringMatching(INTRODUCTION), expect.stringContaining("/g/"), expect.stringContaining("/help")]);
  });

  it("two rooms with the same name: the meeting's lines and the leave reach only the room they belong to", async () => {
    const organizer = member("모임장");
    const roomId = group("스터디방", [organizer, member("회원")]);
    const stranger = member("남");
    const other = group("스터디방", [stranger, member("남2")]);
    await known(roomId, organizer);
    // The other room has as many messages, so only what they say tells the two windows apart.
    for (const text of ["안녕하세요", "Thyme 마감", "/kickout", "또 있어요", "그리고요"]) current.kakao.add(other, stranger.userId, text);
    const host = await readyHost();
    await claimedStart(roomId, organizer, host);
    // The organizer closes with nobody done: a line that answers the organizer's message.
    expect((await say(roomId, organizer, "Thyme 마감")).outcome).toBe("command");
    expect((await say(roomId, member("내보냄"), "/kickout")).outcome).toBe("command");
    const done = await drain();
    expect(done.map((entry) => entry.outcome)).toEqual(Array(7).fill("accepted"));
    expect(current.ui.roomPosts.map((entry) => entry.chatId)).toEqual(Array(6).fill(roomId));
    expect(current.ui.roomPosts.map((entry) => entry.text)).toEqual([
      expect.stringContaining("주최자가 정해졌어요"),
      expect.stringMatching(INTRODUCTION),
      expect.stringContaining("/g/"),
      expect.stringContaining("/help"),
      expect.stringContaining("마감"),
      GOODBYE,
    ]);
    expect(current.ui.roomLeaves).toEqual([roomId]);
    expect(posted(other)).toEqual([]);
    expect(stillIn(other)).toBe(true);
    // Neither kakaocli nor the name rule touched either room.
    expect(current.messenger.sent).toEqual([]);
    expect(current.ui.left).toEqual([]);
  });

  it("a titled room gets the introduction's messages one at a time, in order", async () => {
    const caller = member("순서대로");
    const roomId = group("순서방", [caller, member("회원")]);
    const called = await say(roomId, caller, "Thyme 잡아줘");
    await runCallStart(called.receiptId);
    const rows = (await outboxRows(roomId)).filter((row) => /:introduction:\d$/.test(row.dedupe_key));
    expect(rows.map((row) => row.dedupe_key.slice(-14))).toEqual(["introduction:1", "introduction:2", "introduction:3"]);
    const done = await drain();
    expect(done.map((entry) => entry.id)).toEqual(rows.map((row) => row.id));
    expect(posted(roomId)).toEqual([expect.stringMatching(INTRODUCTION), expect.stringContaining("/g/"), expect.stringContaining("/help")]);
  });

  it("a fixed line for a call's input names that call as the message it answers, and never another room's", async () => {
    const caller = member("부른분");
    const roomId = group("이름방", [caller]);
    // The first call starts the room's meeting; the next reaches the conversation as an input.
    const started = await say(roomId, caller, "Thyme");
    await runCallStart(started.receiptId);
    expect(await answeredLogId(db, roomId, { answers: started.receiptId })).toBe(started.logId);
    const called = await say(roomId, caller, "Thyme, 안녕");
    expect(called.outcome).toBe("forwarded");
    const [input] = await db<{ id: string }[]>`select id from app.conversation_inputs where client_input_id = ${called.receiptId}`;
    expect(await answeredLogId(db, roomId, { inputId: input!.id })).toBe(called.logId);
    expect(await answeredLogId(db, roomId, { answers: called.receiptId })).toBe(called.logId);
    expect(await answeredLogId(db, newKakaoTalkRoom(), { answers: called.receiptId })).toBeNull();
  });

  it("no matching window: nothing is posted or left, the host is told the leave failed, and a later /kickout leaves", async () => {
    const organizer = member("모임장");
    const roomId = group("같은방", [organizer]);
    group("같은방", [member("남")]);
    await known(roomId, organizer);
    const host = await toldHost();
    await claimedStart(roomId, organizer, host);
    await drain();
    const before = posted(roomId);
    // The room's window shows older messages only, as one scrolled away would.
    current.ui.shown.set(roomId, [{ sender: "모임장", text: "안녕하세요" }]);
    const kickout = await say(roomId, member("내보냄"), "/kickout");
    expect(kickout.outcome).toBe("command");
    const done = await drain();
    expect(done.map((entry) => [entry.outcome, entry.detail])).toEqual([
      ["failed", "no window shows the room's messages"],
      ["failed", "no window shows the room's messages"],
    ]);
    expect(posted(roomId)).toEqual(before);
    expect(current.ui.roomLeaves).toEqual([]);
    expect(stillIn(roomId)).toBe(true);
    const rows = await outboxRows(roomId);
    expect(rows.find((row) => row.kind === "leave_room")).toMatchObject({ failure_category: "relay_failed", state: "failed" });
    expect((await hostNotices(host)).at(-1)).toMatch(/나가지 못해서 아직 그 방에 있어요|could not leave the KakaoTalk group/);

    // The window shows the room again: a member's next /kickout queues a new leave, which happens.
    current.ui.shown.delete(roomId);
    expect((await say(roomId, member("다시"), "/kickout")).outcome).toBe("command");
    expect((await drain()).map((entry) => entry.outcome)).toEqual(["accepted", "accepted"]);
    expect(current.ui.roomLeaves).toEqual([roomId]);
  });

  it("a leave the relay could not start past its retry window ends, and the host is told the account is still in the room", async () => {
    const organizer = member("모임장");
    const roomId = group("재시도방", [organizer]);
    await known(roomId, organizer);
    const host = await toldHost();
    await claimedStart(roomId, organizer, host);
    await drain();
    const leave = (await queueKakaoTalkLeave(db, testTokenKey, roomId, `test-leave:${roomId}`))!;
    // Reported not_started for a day (host-kakaotalk-mac-relay design 10).
    await db`
      update app.imessage_outbox set failure_category = 'not_started', claim_attempts = 9, created_at = now() - interval '25 hours', updated_at = now()
      where id = ${leave}
    `;
    expect(await drain()).toEqual([]);
    expect(stillIn(roomId)).toBe(true);
    expect((await outboxRows(roomId)).find((row) => row.id === leave)).toMatchObject({ failure_category: "retry_expired", state: "failed" });
    expect((await hostNotices(host)).at(-1)).toMatch(/나가지 못해서 아직 그 방에 있어요|could not leave the KakaoTalk group/);
  });

  it("an introduction posted after a host's setup is confirmed answers no message, and goes where the room's three newest messages show", async () => {
    const organizer = member("부른분");
    const roomId = group("준비방", [organizer, member("회원")]);
    // The other room has a member of the organizer's name.
    const stranger = member("부른분");
    const other = group("준비방", [stranger]);
    await known(roomId, organizer);
    const { hostAccountId: claimer } = await hostWithUser(db);
    await claimedStart(roomId, organizer, claimer);
    await drain();
    // The other room's newest message is the same as this room's newest, from a member of the same name.
    current.kakao.add(roomId, organizer.userId, "좋아요");
    current.kakao.add(other, stranger.userId, "좋아요");

    await makeHostReady(db, claimer, { displayName: "새주최" });
    await db.begin((tx) => publishRoomMeetingsReady(tx, claimer));
    const [ready] = await db<{ id: string }[]>`select id from app.jobs where kind = ${ROOM_READY_JOB} and payload ->> 'hostAccountId' = ${claimer} and state = 'pending'`;
    expect(await runJob(db, ready!.id, createRoomReadyHandler(() => roomDeps))).toBe("completed");
    const introduction = (await outboxRows(roomId)).filter((row) => /:introduction:\d$/.test(row.dedupe_key));
    expect(introduction).toHaveLength(3);
    // Each answers no message: the first goes where the room's three newest messages show, and
    // each next one where they are the account's own messages just posted.
    const done = await drain();
    expect(done).toEqual(introduction.map((row) => ({ detail: "landed", id: row.id, outcome: "accepted" })));
    expect(current.ui.roomPosts.slice(-3).map((post) => post.chatId)).toEqual([roomId, roomId, roomId]);
    expect(current.ui.roomPosts.at(-3)).toEqual({ chatId: roomId, text: expect.stringContaining("안녕하세요, Thyme이에요. 새주최님이") });
    expect(posted(other)).toEqual([]);
  });

  it("while the helper cannot read a chat window, or room meetings are off, such a room's lines wait and its leave fails, telling the host", async () => {
    const organizer = member("모임장");
    const roomId = group("대기방", [organizer]);
    group("대기방", [member("남")]);
    await known(roomId, organizer);
    const host = await toldHost();
    current.ui.probed = { ...current.ui.probed, roomCheck: false };
    await claimedStart(roomId, organizer, host);
    // No checkedRooms in the claim, as from a relay built before the room check: the line waits.
    expect(await drain()).toEqual([]);
    expect((await outboxRows(roomId)).find((row) => row.dedupe_key.endsWith(":claimed:1"))).toMatchObject({ state: "queued" });

    // Room meetings switched off: a relay that lists the room gets nothing for it either.
    current.ui.probed = { ...current.ui.probed, roomCheck: true };
    delete process.env.KAKAOTALK_ROOM_MEETINGS;
    try {
      expect(await drain()).toEqual([]);
    } finally {
      process.env.KAKAOTALK_ROOM_MEETINGS = "1";
    }

    // A leave is handed out by room membership, as before; the helper cannot check the window, so nothing is left.
    current.ui.probed = { ...current.ui.probed, roomCheck: false };
    expect((await say(roomId, member("내보냄"), "/kickout")).outcome).toBe("command");
    // The lines that wait ahead of the leave in the room's queue are cleared, so the leave is its next row.
    await db`
      update app.imessage_outbox
      set state = 'suppressed', failure_category = 'test', recipient_ciphertext = null, text_ciphertext = null, completed_at = now()
      where recipient_hash = ${space(roomId)} and kind = 'notice' and state = 'queued'
    `;
    expect(await drain()).toEqual([expect.objectContaining({ detail: "chat window not recorded", outcome: "failed" })]);
    expect(stillIn(roomId)).toBe(true);
    expect((await hostNotices(host)).at(-1)).toMatch(/나가지 못해서 아직 그 방에 있어요|could not leave the KakaoTalk group/);
  });
});

// ---------------------------------------------------------------------------

// The greeting when the account is invited (design 14), with the relay's
// membership events on, as on the Mac mini.

const GREETING = ROOM_LINES.greeting();
const HELP = ROOM_LINES.help();

// KakaoTalk's feed line for an invitation, as recorded (fixtures/db): who
// invited, and whom; by default the account.
function invite(roomId: string, inviter: Member, invited: readonly string[] = [current.kakao.account], sentAt = Date.now() / 1000) {
  const feed = { byLink: false, feedType: 1, inviter: { nickName: inviter.name, userId: Number(inviter.userId) }, members: invited.map((userId) => ({ nickName: "?", userId: Number(userId) })) };
  return current.kakao.add(roomId, inviter.userId, JSON.stringify(feed), 0, sentAt);
}

async function greetings(roomId: string) {
  return (await outboxRows(roomId)).filter((row) => row.dedupe_key.startsWith("group-room:limited:greeting:"));
}

async function groupRow(roomId: string) {
  const [row] = await db<{ left: boolean; open_chat: boolean | null }[]>`
    select left_at is not null as left, open_chat from app.kakaotalk_groups where room_hash = ${space(roomId)}
  `;
  return row ?? null;
}

// Sets environment variables for one step, then puts them back.
async function withEnv<T>(values: Record<string, string | undefined>, step: () => Promise<T>) {
  const before = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]));
  const put = (entries: Record<string, string | undefined>) => {
    for (const [name, value] of Object.entries(entries)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
  put(values);
  try {
    return await step();
  } finally {
    put(before);
  }
}

describe("the greeting when the account is invited (design 14)", () => {
  beforeEach(async () => {
    freshRooms = true;
    current = macRelay(true);
    await current.relay.start();
    expect((await current.relay.beatOnce()).status).toBe(200);
  });
  afterEach(() => {
    freshRooms = false;
  });

  it("an untitled group: one greeting, in the one window that shows no message, and never a second for the same invitation", async () => {
    const kim = member("김민지");
    const lee = member("이서연");
    const roomId = group("", [kim, lee]);
    const feed = invite(roomId, kim);
    await current.relay.watchOnce();
    const rows = await greetings(roomId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupe_key).toContain(feed.logId);
    // The invitation made the group known, as no open chat.
    expect(await groupRow(roomId)).toEqual({ left: false, open_chat: false });

    // The same event again, as a relay that lost the service's answer sends it: nothing more.
    const room = current.kakao.rooms_.find((candidate) => candidate.chatId === roomId)!;
    const [event] = eventsFor(feed, room, { groupEvents: true, groupMessages: true, inboundSecret: RELAY_INBOUND_SECRET, myUserId: current.kakao.account });
    expect(event).toMatchObject({ invited: true, kind: "room_members" });
    expect((await mac.post(event!)).status).toBe(200);
    expect(await greetings(roomId)).toHaveLength(1);

    const done = await drain();
    expect(done.map((entry) => entry.outcome)).toEqual(["accepted", "accepted"]);
    expect(done[0]!.id).toBe(rows[0]!.id);
    expect(current.ui.scanned).toEqual(["김민지, 이서연", "김민지, 이서연"]);
    expect(posted(roomId)).toEqual([GREETING, HELP]);
    expect(current.messenger.sent).toEqual([]);

    // Another member invited later is no greeting, and a member's message is kept as context.
    invite(roomId, kim, [member("박서준").userId]);
    await current.relay.watchOnce();
    expect(await greetings(roomId)).toHaveLength(1);
    expect((await say(roomId, lee, "안녕하세요")).outcome).toBe("ignored");
    expect(await drain()).toEqual([]);
    expect(posted(roomId)).toEqual([GREETING, HELP]);
  });

  it("a titled group: the greeting goes by its title, opened by the helper", async () => {
    const kim = member("김민지");
    const roomId = group("새 동아리방", [kim, member("이서연")]);
    invite(roomId, kim);
    await current.relay.watchOnce();
    expect((await drain()).map((entry) => entry.outcome)).toEqual(["accepted", "accepted"]);
    expect(current.ui.scanned).toEqual(["새 동아리방", "새 동아리방"]);
    expect(posted(roomId)).toEqual([GREETING, HELP]);
    expect(current.messenger.sent).toEqual([]);
  });

  it("invited back after a /kickout: greeted once more", async () => {
    const kim = member("김민지");
    const lee = member("이서연");
    const roomId = group("", [kim, lee]);
    invite(roomId, kim);
    await current.relay.watchOnce();
    expect(await drain()).toHaveLength(2);
    expect((await say(roomId, lee, "/kickout")).outcome).toBe("command");
    expect((await drain()).map((entry) => entry.outcome)).toEqual(["accepted", "accepted"]);
    expect(stillIn(roomId)).toBe(false);
    expect(await groupRow(roomId)).toMatchObject({ left: true });

    // Kim invites the account back ten seconds later (the leave moved back ten seconds): KakaoTalk lists the room
    // again. A member's message that soon would not revive the group; the account's own invitation does.
    await db`update app.kakaotalk_groups set left_at = left_at - interval '10 seconds' where room_hash = ${space(roomId)}`;
    current.kakao.addRoom({ activeMembersCount: 3, chatId: roomId, chatName: "", kind: "group", memberNames: [kim.name, lee.name], memberUserIds: [kim.userId, lee.userId] });
    const back = invite(roomId, kim);
    await current.relay.watchOnce();
    expect(await groupRow(roomId)).toMatchObject({ left: false });
    const rows = await greetings(roomId);
    expect(rows).toHaveLength(2);
    expect(rows[1]!.dedupe_key).toContain(back.logId);
    expect((await drain()).map((entry) => entry.outcome)).toEqual(["accepted", "accepted"]);
    expect(posted(roomId)).toEqual([GREETING, HELP, GOODBYE, GREETING, HELP]);
  });

  it("another member's invitation, an open chat, the switch off or the phone active: no greeting", async () => {
    const kim = member("김민지");
    // Someone else invited into a group the service does not know yet: nothing is made of it.
    const other = group("", [kim, member("이서연")]);
    invite(other, kim, [member("박서준").userId]);
    // An open chat says so, and is never greeted.
    const open = newKakaoTalkRoom();
    current.kakao.addRoom({ activeMembersCount: 30, chatId: open, chatName: "오픈 모임", kind: "group", memberUserIds: [kim.userId], openChat: true });
    invite(open, kim);
    await current.relay.watchOnce();
    expect(await greetings(other)).toEqual([]);
    expect(await groupRow(other)).toBeNull();
    expect(await greetings(open)).toEqual([]);
    // The invitation still makes the open chat's group known, as a member's message would.
    expect(await groupRow(open)).toEqual({ left: false, open_chat: true });

    // Room meetings off: the invitation is any membership change.
    const off = group("", [kim, member("최우진")]);
    const offFeed = invite(off, kim);
    await withEnv({ KAKAOTALK_ROOM_MEETINGS: undefined }, () => current.relay.watchOnce());
    expect(await greetings(off)).toEqual([]);
    expect(await groupRow(off)).toBeNull();

    // The phone active: the Mac relay's invitation is refused as standby, and stores nothing.
    const [event] = eventsFor(offFeed, current.kakao.rooms_.find((candidate) => candidate.chatId === off)!, {
      groupEvents: true,
      groupMessages: true,
      inboundSecret: RELAY_INBOUND_SECRET,
      myUserId: current.kakao.account,
    });
    expect((await kakaotalkRelay(db).post(event!)).status).toBe(409);
    expect(await greetings(off)).toEqual([]);
    expect(await drain()).toEqual([]);
  });

  it("no greeting over the daily replies, or where the name it gives would not call the account", async () => {
    const kim = member("김민지");
    const limited = group("", [kim, member("이서연")]);
    invite(limited, kim);
    await withEnv({ KAKAOTALK_GROUP_DAILY_REPLIES: "0" }, () => current.relay.watchOnce());
    expect(await greetings(limited)).toEqual([]);
    // The group is known, as after a member's message.
    expect(await groupRow(limited)).toEqual({ left: false, open_chat: false });

    const renamed = group("", [kim, member("박서준")]);
    invite(renamed, kim);
    await withEnv({ KAKAOTALK_GROUP_NAMES: "Thyme(dev)" }, () => current.relay.watchOnce());
    expect(await greetings(renamed)).toEqual([]);
    expect(await drain()).toEqual([]);
  });

  it("two new groups of the same members: neither is greeted, so neither can get the other's", async () => {
    const kim = member("김민지");
    const lee = member("이서연");
    const first = group("", [kim, lee]);
    const second = group("", [kim, lee]);
    invite(first, kim);
    invite(second, lee);
    await current.relay.watchOnce();
    expect(await greetings(first)).toHaveLength(1);
    expect(await greetings(second)).toHaveLength(1);
    const done = await drain();
    expect(done.map((entry) => [entry.outcome, entry.detail])).toEqual([
      ["failed", "another room has the label of a room with no message"],
      ["failed", "another room has the label of a room with no message"],
    ]);
    expect(current.ui.scanned).toEqual([]);
    expect(posted(first)).toEqual([]);
    expect(posted(second)).toEqual([]);
  });

  // The relay's event for an invitation line written `minutes` ago (ahead of
  // the clock when negative), posted as a relay with a backlog would post it.
  async function postInvitation(roomId: string, inviter: Member, minutes: number, change: (event: Record<string, unknown>) => Record<string, unknown> = (event) => event) {
    const feed = invite(roomId, inviter, [current.kakao.account], Date.now() / 1000 - minutes * 60);
    const room = current.kakao.rooms_.find((candidate) => candidate.chatId === roomId)!;
    const [event] = eventsFor(feed, room, { groupEvents: true, inboundSecret: RELAY_INBOUND_SECRET, myUserId: current.kakao.account });
    expect(event).toMatchObject({ invited: true });
    expect((await mac.post(change(event!))).status).toBe(200);
  }

  it("greets only an invitation at most 30 minutes old and not ahead of the clock, and still makes an old one's group known", async () => {
    const kim = member("김민지");
    const old = group("", [kim, member("이서연")]);
    await postInvitation(old, kim, GREETING_MAX_AGE_MINUTES + 1);
    expect(await greetings(old)).toEqual([]);
    expect(await groupRow(old)).toEqual({ left: false, open_chat: false });

    const ahead = group("", [kim, member("박서준")]);
    await postInvitation(ahead, kim, -(GREETING_CLOCK_SKEW_MINUTES + 4));
    expect(await greetings(ahead)).toEqual([]);

    const timeless = group("", [kim, member("최우진")]);
    await postInvitation(timeless, kim, 0, ({ postedAt: _postedAt, ...event }) => event);
    expect(await greetings(timeless)).toEqual([]);

    const recent = group("", [kim, member("정하은")]);
    await postInvitation(recent, kim, GREETING_MAX_AGE_MINUTES - 1);
    expect(await greetings(recent)).toHaveLength(1);
  });

  it("a room made with the account in it: the first message greets it once, and the invitation line stored later adds nothing (design 17)", async () => {
    const kim = member("김민지");
    const lee = member("이서연");
    const roomId = group("", [kim, lee]);
    // KakaoTalk for Mac stores the member's first message, and the invitation
    // line, whose log ID is lower, only when the room's window opens.
    const first = await say(roomId, kim, "다들 들어왔나요");
    expect(first.outcome).toBe("ignored");
    const rows = await greetings(roomId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.dedupe_key).toContain(first.logId);
    expect(await groupRow(roomId)).toEqual({ left: false, open_chat: false });
    expect((await drain()).map((entry) => entry.outcome)).toEqual(["accepted", "accepted"]);
    expect(posted(roomId)).toEqual([GREETING, HELP]);

    // The same event again greets nobody: the group is known.
    const room = current.kakao.rooms_.find((candidate) => candidate.chatId === roomId)!;
    const message = current.kakao.messages_.find((candidate) => candidate.logId === first.logId)!;
    const [event] = eventsFor(message, room, {
      firstInRoom: true,
      groupEvents: true,
      groupMessages: true,
      inboundSecret: RELAY_INBOUND_SECRET,
      myUserId: current.kakao.account,
      namesOf: (userId) => current.kakao.users_.get(userId) ?? [],
    });
    expect(event).toMatchObject({ firstInRoom: true, kind: "group_message" });
    expect((await mac.post(event!)).status).toBe(200);
    expect(await greetings(roomId)).toHaveLength(1);

    // The invitation line arrives in the database late, below the room's mark: never reported.
    const feed = { byLink: false, feedType: 1, inviter: { nickName: kim.name, userId: Number(kim.userId) }, members: [{ nickName: "?", userId: Number(current.kakao.account) }] };
    current.kakao.messages_.push({ authorId: kim.userId, chatId: roomId, logId: (BigInt(first.logId) - 1n).toString(), sentAt: Date.now() / 1000, text: JSON.stringify(feed), type: 0 });
    await current.relay.watchOnce();
    expect((await say(roomId, lee, "네")).outcome).toBe("ignored");
    expect(await greetings(roomId)).toHaveLength(1);
  });

  it("a first message sent again after the service failed, and then its invitation line: still one greeting", async () => {
    const kim = member("김민지");
    const roomId = group("", [kim, member("이서연")]);
    // The relay keeps no mark for a message the service did not answer, so the
    // next pass reads the room from the start; by then the greeting has opened
    // the window and KakaoTalk has stored the invitation line, the oldest row.
    const text = current.kakao.add(roomId, kim.userId, "다들 들어왔나요");
    const room = () => current.kakao.rooms_.find((candidate) => candidate.chatId === roomId)!;
    const options = { groupEvents: true, groupMessages: true, inboundSecret: RELAY_INBOUND_SECRET, myUserId: current.kakao.account, namesOf: (userId: string) => current.kakao.users_.get(userId) ?? [] };
    const [first] = eventsFor(text, room(), { ...options, firstInRoom: true });
    expect((await mac.post(first!)).status).toBe(200);
    expect(await greetings(roomId)).toHaveLength(1);
    // The same first message again, the group's row minutes old: no second greeting.
    expect((await mac.post(first!)).status).toBe(200);
    expect(await greetings(roomId)).toHaveLength(1);
    // The invitation line, reported after all.
    const feed = { byLink: false, feedType: 1, inviter: { nickName: kim.name, userId: Number(kim.userId) }, members: [{ nickName: "?", userId: Number(current.kakao.account) }] };
    const line = { authorId: kim.userId, chatId: roomId, logId: (BigInt(text.logId) - 1n).toString(), sentAt: Date.now() / 1000, text: JSON.stringify(feed), type: 0 };
    const [invited] = eventsFor(line, room(), options);
    expect(invited).toMatchObject({ invited: true, kind: "room_members" });
    expect((await mac.post(invited!)).status).toBe(200);
    expect(await greetings(roomId)).toHaveLength(1);
  });

  it("a first message that calls the account, a /kickout, a room the account has long been in, an open chat or the switch off: no greeting from a message", async () => {
    const kim = member("김민지");
    const leaving = group("", [kim, member("한지우")]);
    await say(leaving, kim, "/kickout");
    expect(await greetings(leaving)).toEqual([]);

    // The message already calls the account: its answer is enough.
    const calling = group("", [kim, member("이서연")]);
    await say(calling, kim, "Thyme 안녕");
    expect(await greetings(calling)).toEqual([]);

    // A room with an older row is not new, though the relay sees it for the first time.
    freshRooms = false;
    const old = group("", [kim, member("박서준")]);
    await say(old, kim, "오랜만이에요");
    expect(await greetings(old)).toEqual([]);
    freshRooms = true;

    const open = newKakaoTalkRoom();
    current.kakao.addRoom({ activeMembersCount: 30, chatId: open, chatName: "오픈 모임", kind: "group", memberUserIds: [kim.userId], openChat: true });
    await say(open, kim, "안녕하세요");
    expect(await greetings(open)).toEqual([]);

    const off = group("", [kim, member("최우진")]);
    await withEnv({ KAKAOTALK_ROOM_MEETINGS: undefined }, () => say(off, kim, "안녕하세요"));
    expect(await greetings(off)).toEqual([]);
  });

  it("an old invitation after a leave still revives the group, and greets nobody", async () => {
    // A room the account was in before, not one just made.
    freshRooms = false;
    const kim = member("김민지");
    const roomId = group("", [kim, member("이서연")]);
    await known(roomId, kim);
    await db`update app.kakaotalk_groups set left_at = now() - interval '2 hours' where room_hash = ${space(roomId)}`;
    await postInvitation(roomId, kim, GREETING_MAX_AGE_MINUTES + 10);
    expect(await groupRow(roomId)).toMatchObject({ left: false });
    expect(await greetings(roomId)).toEqual([]);
  });

  it("an invitation from before the leave, delivered late, leaves the group left", async () => {
    // A room the account was in before, not one just made.
    freshRooms = false;
    const kim = member("김민지");
    const roomId = group("", [kim, member("이서연")]);
    await known(roomId, kim);
    await db`update app.kakaotalk_groups set left_at = now() - interval '1 minute' where room_hash = ${space(roomId)}`;
    await postInvitation(roomId, kim, 5);
    expect(await groupRow(roomId)).toMatchObject({ left: true });
    expect(await greetings(roomId)).toEqual([]);
  });

  it("greets at most the daily number of groups, across all groups", async () => {
    const kim = member("김민지");
    const first = group("", [kim, member("이서연")]);
    const second = group("", [kim, member("박서준")]);
    const before = await greetingsToday(db);
    await withEnv({ KAKAOTALK_GREETINGS_DAILY: String(before + 1) }, async () => {
      await postInvitation(first, kim, 0);
      await postInvitation(second, kim, 0);
    });
    expect(await greetings(first)).toHaveLength(1);
    expect(await greetings(second)).toEqual([]);
    // Over the cap the group is still made known.
    expect(await groupRow(second)).toEqual({ left: false, open_chat: false });
  });
});

// ---------------------------------------------------------------------------

// A member done on the shared link with Google: consent, then one send.
async function googleMember(token: string, person: Person) {
  const joined = await joinWithGoogle(token, person);
  const view = await call(createRoomAnswerHandler(() => harness.guest), { bookingId: joined.bookingId }, `/api/requests/${joined.bookingId}/room-answer`);
  const body = (await view.json()) as RoomAnswerView;
  expect((await harness.command(joined.bookingId, "request.group.room_answer", { fingerprint: body.fingerprint, unavailable: [] })).status).toBe(200);
  return joined;
}

async function runOne(kind: string, dedupeKey: string, handler: Parameters<typeof runJob>[2]) {
  const job = await jobFor(db, kind, dedupeKey);
  if (!job) throw new Error(`No ${kind} job ${dedupeKey}.`);
  await db`update app.jobs set run_after = now() where id = ${job.id}`;
  return runJob(db, job.id, handler);
}
