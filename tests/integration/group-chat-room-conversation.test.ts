import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { RoomAnswerView } from "../../lib/contracts/group-meeting";
import { runCommand } from "../../lib/server/commands";
import { bookedRoomMeeting, createGroupCalendarHandler, googleCalendarAddUrl } from "../../lib/server/group-calendar-file";
import { createEmailDeliveryHandler, EMAIL_DELIVERY_JOB } from "../../lib/server/email-delivery";
import { chooseGroupOption, createGroupCloseHandler, createGroupLapseHandler, groupEventId, readOptions } from "../../lib/server/group-close";
import { enqueueGroupInvitations } from "../../lib/server/group-invitations";
import { joinGroupForTool } from "../../lib/server/group-account-join";
import { publishJob } from "../../lib/server/jobs";
import { leaseTokenHash } from "../../lib/server/kakaotalk";
import { reportKakaoTalkResult } from "../../lib/server/kakaotalk-outbox";
import { chooseGroupOptionForTool, moreGroupOptionsForTool } from "../../lib/server/group-host-tools";
import { closeGroupEarly, GROUP_CLOSE_JOB, openGroupToken, readGroup, roomBound } from "../../lib/server/group-meetings";
import { createRoomPaintHandler } from "../../lib/server/group-room-answers";
import { imessageCommands, readImessageStatus } from "../../lib/server/imessage-links";
import { outboxSealContext } from "../../lib/server/imessage-outbox";
import { GROUP_LAPSE_JOB } from "../../lib/server/request-lifecycle";
import { GROUP_NAMES, keepCall, ROOM_CALL_JOB } from "../../lib/server/kakaotalk-groups";
import { createRoomCallHandler, type RoomCallDependencies } from "../../lib/server/kakaotalk-room-call";
import { kakaotalkUserHash } from "../../lib/server/kakaotalk-identities";
import { createRoomChoiceHandler, ROOM_CHOICE_JOB, type RoomCommandDependencies } from "../../lib/server/kakaotalk-room-commands";
import {
  claimIsLive,
  claimRoomStart,
  createClaimableStart,
  createRoomHostlessEndHandler,
  DEFAULT_DURATION_MINUTES,
  DETACH_NOTICE_MINUTES,
  ORGANIZER_DAILY_STARTS,
  readClaimView,
  ROOM_HORIZON_DAYS,
  ROOM_HOSTLESS_END_JOB,
  type RoomMeetingDependencies,
  startFromCall,
} from "../../lib/server/kakaotalk-room-meetings";
import { addDays, localDate } from "../../lib/contracts/timezone";
import { createRequestExpiryHandler } from "../../lib/server/request-lifecycle";
import { testNotices } from "./support/requests";
import { postRoomLine, ROOM_LIMITED_LINES, ROOM_LIMITED_MINUTES, roomOrganizerName } from "../../lib/server/kakaotalk-room-posts";
import { createRoomProgressHandler, PROGRESS_INTERVAL_MINUTES, ROOM_PROGRESS_JOB } from "../../lib/server/kakaotalk-room-progress";
import { createRoomOptionsRepostHandler, ROOM_OPTIONS_REPOST_JOB } from "../../lib/server/kakaotalk-room-options-repost";
import { type AdminDependencies, runAdmin } from "../../lib/server/operator";
import { LOCAL_DATABASE_URL } from "./support/database";
import type { CallTerms, ExtractedCall } from "../../lib/server/kakaotalk-room-terms";
import { groupMeetingLinkForTool, groupMeetingStatusForTool, roomActionForTool, type RoomAction, type RoomToolCall, type RoomToolDependencies, startGroupMeetingForTool } from "../../lib/server/kakaotalk-room-tools";
import { createRoomAnswerHandler } from "../../lib/server/requester-routes";
import { ROOM_LINES, roomRangeText, roomTimeText } from "../../lib/server/channel-texts";
import { channelHash } from "../../lib/server/photon-receiver";
import { openToken } from "../../lib/server/token-encryption";
import { startFakeCloudflare } from "./support/fake-cloudflare";
import { type FakeEvent } from "./support/fake-google";
import { at, day, fakeEvent, groupMeetingHarness, HOST_EVENTS, PEOPLE, type Person } from "./support/group-meetings";
import { call, ORIGIN } from "./support/guests";
import { hostWithUser } from "./support/imessage";
import { kakaotalkRelay, newKakaoTalkRoom, TEST_KAKAOTALK_ID } from "./support/kakaotalk-relay";
import { holdLock, inOrder } from "./support/locks";
import { makeHostReady } from "./support/ready-host";
import { jobFor, runJob, testTokenKey } from "./support/requests";

// A KakaoTalk group's room meeting through its group conversation
// (group-chat-scheduling tasks 3.1, 3.2, 4.1 and 4.2), against the local stack.
// Every member message goes through the Mac relay's webhook and its receipt
// job, as on the Mac mini: the fixed commands are handled there, before the
// group conversation, from the relay event's sender alone. A call the
// conversation answers runs the three tools as the model would call them, with
// the calling message read again by a stand-in for the extraction that sees
// only what it is given, and then ends its turn with the model's own words,
// which the fixed line replaces. The room's lines are read from the outbox the
// Mac relay claims them from; booking goes through group-scheduling's host
// choice against the fake Google.

const harness = groupMeetingHarness();
const { closeDeps, db, im, joinWithGoogle, linkedHost } = harness;
const mac = kakaotalkRelay(db, { KAKAOTALK_ACTIVE_RELAY: "mac" });
const keys = { tokenKey: testTokenKey, tokenKeys: [testTokenKey] };
const roomDeps: RoomMeetingDependencies = { db, origin: ORIGIN, ...keys };
const rooms: RoomCommandDependencies = { ...roomDeps, activeRelay: "mac", enabled: true, names: GROUP_NAMES };
const saved: Record<string, string | undefined> = {};

beforeAll(() => {
  // The service-wide count of group replies a day is shared with other suites; these runs make many.
  for (const name of ["KAKAOTALK_GROUP_DAILY_REPLIES", "KAKAOTALK_GROUPS_DAILY_REPLIES"]) {
    saved[name] = process.env[name];
    process.env[name] = "1000000";
  }
  // Room meetings are on for this suite (kakaotalk-room-switch.ts); one describe turns them off.
  saved.KAKAOTALK_ROOM_MEETINGS = process.env.KAKAOTALK_ROOM_MEETINGS;
  process.env.KAKAOTALK_ROOM_MEETINGS = "1";
});

// The rooms this file made: what is still queued for them is cleared at the
// end, so the relay claims of the files that run after it on the same database
// do not find more open chats than one claim looks at.
const made: string[] = [];

afterAll(async () => {
  await db`
    update app.imessage_outbox set state = 'suppressed', failure_category = 'test', recipient_ciphertext = null, text_ciphertext = null, completed_at = now()
    where channel = 'kakaotalk' and state in ('waiting', 'queued') and recipient_hash = any(${made.map((roomId) => channelSpace(roomId))}::text[])
  `;
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

// ---------------------------------------------------------------------------
// Rooms, members and their messages

type Room = { readonly roomId: string; readonly title: string; readonly members: number | null; readonly openChat: boolean | null };
type Member = { readonly name: string; readonly userId: string; readonly hash: string };

function newRoom(options: { readonly members?: number | null; readonly openChat?: boolean | null; readonly title?: string } = {}): Room {
  const roomId = newKakaoTalkRoom();
  made.push(roomId);
  return {
    members: options.members === undefined ? 7 : options.members,
    openChat: options.openChat === undefined ? false : options.openChat,
    roomId,
    title: options.title ?? "스터디방",
  };
}

let lastUser = 870_000_000_000 + Math.floor(Math.random() * 1_000_000) * 1000;
function member(name: string): Member {
  lastUser += 1;
  return { hash: kakaotalkUserHash(testTokenKey, String(lastUser)), name, userId: String(lastUser) };
}

let lastLog = BigInt(Date.now()) * 1_000_000n + BigInt(Math.floor(Math.random() * 1_000_000));

// What the tools see of a call: the session the conversation runs it in.
type Turn = { readonly inputId: string; readonly call: RoomToolCall; readonly groupId: string };

// A member's message through the Mac relay and its receipt job; for a call
// the group conversation answers, the turn the tools run in, and for a call
// that starts a meeting before the model (design 13), its job's result.
async function say(room: Room, who: Member, text: string, commandDeps: RoomCommandDependencies = rooms, callDeps: RoomCallDependencies | null = callStartDeps()) {
  lastLog += 1n;
  const event = {
    eventId: `${room.roomId}:log:${lastLog}`,
    kind: "group_message",
    postedAt: new Date().toISOString(),
    relay: "mac",
    roomId: room.roomId,
    roomName: room.title,
    senderName: who.name,
    senderUserId: who.userId,
    text,
    ...(room.members === null ? {} : { activeMembersCount: room.members }),
    ...(room.openChat === null ? {} : { isOpenChat: room.openChat }),
  };
  expect((await mac.post(event)).status).toBe(200);
  const [receipt] = await db<{ id: string }[]>`select id from app.imessage_receipts where message_id = ${`kakaotalk:${event.eventId}`}`;
  expect(await im.runReceipt(receipt!.id, { ...im.receiptDeps(), rooms: commandDeps })).toBe("completed");
  const [after] = await db<{ outcome: string }[]>`select outcome from app.imessage_receipts where id = ${receipt!.id}`;
  // null leaves the start's job queued, for a test that runs it itself.
  const queued = callDeps ? await jobFor(db, ROOM_CALL_JOB, receipt!.id) : null;
  let started: { readonly outcome: string; readonly started: boolean } | null = null;
  if (queued && callDeps) {
    expect(await runJob(db, queued.id, createRoomCallHandler(() => callDeps))).toBe("completed");
    const [job] = await db<{ outcome: { outcome: string; started: boolean } }[]>`select outcome from app.jobs where id = ${queued.id}`;
    started = job!.outcome;
  }
  const [input] = await db<{ id: string; discussion_id: string; principal_id: string; session_id: string | null }[]>`
    select i.id, i.discussion_id, d.principal_id, i.session_id from app.conversation_inputs i
    join app.discussions d on d.id = i.discussion_id
    where d.principal_type = 'kakaotalk_group' and i.client_input_id = ${receipt!.id}
  `;
  const turn: Turn | null =
    input && input.session_id
      ? {
          call: {
            auth: { attributes: { audience: "group_chat", discussionId: input.discussion_id, generation: "1", groupId: input.principal_id }, principalId: `group:${input.principal_id}`, principalType: "user" },
            callId: randomUUID(),
            sessionId: input.session_id,
          },
          groupId: input.principal_id,
          inputId: input.id,
        }
      : null;
  return { outcome: after!.outcome, receiptId: receipt!.id, started, turn };
}

// The calling message as the extraction reads it, for these tests: it asks to
// schedule when it says 잡아줘, and gives ISO dates, "N시간" and "N명" as
// terms, apart from asking. It sees only what it is given; every message it
// was given is kept.
const extracted: string[] = [];
function readCall(message: string): ExtractedCall {
  extracted.push(message);
  const dates = message.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  const hours = /(\d+)\s*시간/.exec(message);
  const people = /(\d+)\s*명/.exec(message);
  return {
    asksSomethingElse: /알려\s*줘|무슨 뜻/.test(message),
    asksToSchedule: /잡아\s*줘/.test(message),
    durationMinutes: hours ? Number(hours[1]) * 60 : null,
    participants: people ? Number(people[1]) : null,
    // A place these tests' travel model knows, as a call names it (design 24).
    place: /강남역 스터디카페|강남역/.exec(message)?.[0] ?? null,
    purpose: /회식|스터디|저녁/.exec(message)?.[0] ?? null,
    rangeEnd: dates.at(-1) ?? null,
    rangeStart: dates[0] ?? null,
  };
}

const NO_TERMS: CallTerms = { durationMinutes: null, participants: null, purpose: null, rangeEnd: null, rangeStart: null };

// The room's kept messages as the context reading reads them, for these
// tests: the same terms as a calling message, over every line, with "N명" the
// total who meet. Every set of lines it was given is kept.
const contextRead: (readonly string[])[] = [];
function readContext(lines: readonly string[]): CallTerms {
  contextRead.push(lines);
  // Each line's time is not one of its terms.
  const read = readCall(lines.map((line) => line.replace(/^\[[^\]]*\] /, "")).join("\n"));
  return { ...read, participants: read.participants === null ? null : Math.max(1, read.participants - 1) };
}

function callStartDeps(overrides: Partial<RoomCallDependencies> = {}): RoomCallDependencies {
  return {
    ...roomDeps,
    activeRelay: "mac",
    callExtractor: () => async (message) => readCall(message),
    contextExtractor: () => async (lines) => readContext(lines),
    conversation: im.receiptDeps().conversation,
    enabled: true,
    ...overrides,
  };
}

function toolDeps(overrides: Partial<RoomToolDependencies> = {}): RoomToolDependencies {
  return { ...roomDeps, activeRelay: "mac", enabled: true, extractor: () => async (message) => readCall(message), ...overrides };
}

// A call: the message, the model's tool calls in its turn, then the model's
// own reply, and the reply's send job, which keeps it or lets a fixed line
// stand in for it.
async function callAccount(
  room: Room,
  who: Member,
  text: string,
  model: (turn: Turn) => Promise<unknown> = async () => null,
  reply = "모델이 직접 쓴 답이에요.",
  commandDeps: RoomCommandDependencies = rooms,
) {
  const said = await say(room, who, text, commandDeps);
  // A call that started a meeting before the model has no turn: its job's
  // outcome stands for the tool's, and its fixed line is the room's one reply.
  if (!said.turn) return { ...said, replyState: said.started ? "no_turn" : null, tool: said.started };
  const tool = await model(said.turn);
  await im.endTurn(said.turn.inputId, reply);
  const [row] = await db<{ id: string }[]>`select id from app.imessage_outbox where kind = 'turn' and dedupe_key = ${`group-input:${said.turn.inputId}`}`;
  await im.send(row!.id);
  const [after] = await db<{ state: string; failure_category: string | null }[]>`select state, failure_category from app.imessage_outbox where id = ${row!.id}`;
  return { ...said, replyState: after!.failure_category === "fixed_reply" ? "replaced" : after!.state, tool };
}

// The model asks to start a meeting, with these arguments.
const start = (input: Parameters<typeof startGroupMeetingForTool>[2] = {}, deps: RoomToolDependencies = toolDeps()) => (turn: Turn) =>
  startGroupMeetingForTool(deps, turn.call, input);

// The fixed lines recorded for a room, oldest first, with their text.
async function roomLines(room: Room) {
  const rows = await db<{ id: string; dedupe_key: string; state: string; text_ciphertext: string | null; sealed_key_id: string | null }[]>`
    select id, dedupe_key, state, text_ciphertext, sealed_key_id from app.imessage_outbox
    where channel = 'kakaotalk' and recipient_hash = ${channelSpace(room.roomId)} and kind = 'notice' and dedupe_key like 'group-room:%'
    order by created_at, id
  `;
  return rows.map((row) => ({
    key: row.dedupe_key,
    state: row.state,
    text: row.text_ciphertext ? openToken([testTokenKey], { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id! }, outboxSealContext(row.id)) : null,
  }));
}
const texts = async (room: Room) => (await roomLines(room)).filter((line) => line.state !== "suppressed").map((line) => line.text);

async function roomRow(room: Room) {
  const [row] = await db<
    { id: string; host_account_id: string | null; claim_hash: string | null; group_meeting_id: string | null; detached: boolean; ended: boolean; expires_at: Date | null }[]
  >`
    select r.id, r.host_account_id, r.claim_hash, r.group_meeting_id, r.detached_at is not null as detached, r.ended_at is not null as ended, r.expires_at
    from app.kakaotalk_room_meetings r join app.kakaotalk_groups g on g.id = r.group_id
    where g.room_hash = ${channelSpace(room.roomId)}
    order by r.created_at desc limit 1
  `;
  return row ?? null;
}

// Host notices about the room in a host's own conversation.
async function hostNotices(hostAccountId: string) {
  const rows = await db<{ id: string; text_ciphertext: string | null; sealed_key_id: string | null; dedupe_key: string }[]>`
    select id, text_ciphertext, sealed_key_id, dedupe_key from app.imessage_outbox
    where host_account_id = ${hostAccountId} and kind = 'notice' and dedupe_key like 'room-host:%' order by created_at, id
  `;
  return rows.map((row) => (row.text_ciphertext ? openToken([testTokenKey], { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id! }, outboxSealContext(row.id)) : null));
}

async function claimFor(who: Member, hostAccountId: string) {
  await db`insert into app.kakaotalk_identities (user_hash, host_account_id, kind) values (${who.hash}, ${hostAccountId}, 'claimed')`;
}

async function identityOf(who: Member) {
  const [row] = await db<{ host_account_id: string; kind: string }[]>`select host_account_id, kind from app.kakaotalk_identities where user_hash = ${who.hash}`;
  return row ?? null;
}

// A ready host with no linked conversation, recognized by a claimed identity.
async function claimedReadyHost(who: Member) {
  const { hostAccountId } = await hostWithUser(db);
  await makeHostReady(db, hostAccountId, { displayName: "박주최" });
  await claimFor(who, hostAccountId);
  return hostAccountId;
}

// A host who linked KakaoTalk by code from their own 1:1 chat on the Mac relay:
// their user ID is their linked identity (task 2.2).
async function kakaotalkHost(who: Member, ready = true) {
  const { hostAccountId } = await hostWithUser(db);
  if (ready) await makeHostReady(db, hostAccountId, { displayName: "이호스트" });
  const commands = imessageCommands({ kakaotalkAccountId: TEST_KAKAOTALK_ID, lineNumber: "", origin: ORIGIN, ...keys });
  const created = await runCommand({ authenticate: async () => ({ id: hostAccountId, kind: "host_account" }), db }, commands["imessage.link.create"]!, {
    input: { channel: "kakaotalk" },
    resourceId: hostAccountId,
    retryKey: randomUUID(),
  });
  expect(created.ok).toBe(true);
  const status = await readImessageStatus(db, [testTokenKey], hostAccountId, { imessage: null, kakaotalk: TEST_KAKAOTALK_ID, whatsapp: null });
  if (status.state !== "pending") throw new Error(status.state);
  const dm = newKakaoTalkRoom();
  lastLog += 1n;
  const event = { eventId: `${dm}:log:${lastLog}`, isGroup: false, postedAt: new Date().toISOString(), relay: "mac", roomId: dm, senderName: who.name, senderUserId: who.userId, text: status.code };
  expect((await mac.post(event)).status).toBe(200);
  const [receipt] = await db<{ id: string }[]>`select id from app.imessage_receipts where message_id = ${`kakaotalk:${event.eventId}`}`;
  await im.runReceipt(receipt!.id);
  expect(await identityOf(who)).toMatchObject({ host_account_id: hostAccountId, kind: "linked" });
  return hostAccountId;
}

const WEEK = `${day(0)}부터 ${day(4)}까지`;

// A room meeting created at once for a recognized host, as a call starts it.
async function roomMeeting(hostAccountId: string, organizer: Member, room = newRoom(), terms = `${WEEK} 1시간 스터디 잡아줘`) {
  if (!(await identityOf(organizer))) await claimFor(organizer, hostAccountId);
  const called = await callAccount(room, organizer, `Thyme, ${terms}`, start());
  expect(called.tool).toMatchObject({ outcome: "created", started: true });
  const row = (await roomRow(room))!;
  const group = (await readGroup(db, row.group_meeting_id!))!;
  return { groupId: group.id, room, token: openGroupToken([testTokenKey], group) };
}

async function groupIdOf(room: Room) {
  const [row] = await db<{ id: string }[]>`select id from app.kakaotalk_groups where room_hash = ${channelSpace(room.roomId)}`;
  return row!.id;
}

// A start posted before meetings with no host (design 12): a claim link
// addressed to its caller, as a call made one then. Calls make none now.
async function oldStart(room: Room, caller: Member, purpose = "스터디방") {
  await say(room, caller, "안녕");
  const groupId = await groupIdOf(room);
  const terms = { durationMinutes: 60, participants: 3, purpose, rangeEnd: day(4), rangeStart: day(0) };
  const made = await db.begin((tx) => createClaimableStart(tx, roomDeps, { groupId, organizerHash: caller.hash, organizerName: caller.name, terms }));
  if (!("claimUrl" in made)) throw new Error(made.problem);
  return { groupId, startId: made.startId, token: made.claimUrl.split("/").at(-1)! };
}

// A member done on the shared link with Google: consent, then one send.
async function googleMember(token: string, person: Person) {
  const joined = await joinWithGoogle(token, person);
  const view = await call(createRoomAnswerHandler(() => harness.guest), { bookingId: joined.bookingId }, `/api/requests/${joined.bookingId}/room-answer`);
  const body = (await view.json()) as RoomAnswerView;
  expect((await harness.command(joined.bookingId, "request.group.room_answer", { fingerprint: body.fingerprint, unavailable: [] })).status).toBe(200);
  return joined;
}

const paintRoute = createRoomPaintHandler(() => ({ appOrigin: ORIGIN, db, tokenKey: () => testTokenKey }));
const EVENINGS = [0, 1, 2, 3, 4].map((offset) => ({ end: new Date(`${day(offset + 1)}T00:00:00+09:00`).toISOString(), start: at(offset, "18:00") }));

async function paintMember(token: string, name: string, available: readonly { start: string; end: string }[] = EVENINGS, email?: string) {
  const response = await call(paintRoute, { token }, `/g/${token}/answer`, { body: { available, name, ...(email === undefined ? {} : { email }) } });
  expect(response.status).toBe(200);
}

// Addresses unique to this run: an address gets at most three group
// invitations a day (design 20), and the local stack keeps earlier runs'.
const typedMember = `typed-${randomUUID().slice(0, 8)}@example.test`;
const willChange = `change-${randomUUID().slice(0, 8)}@example.test`;

// The group invitations a meeting's confirmation recorded (design 20), by recipient.
async function invitationsOf(groupId: string) {
  return db<{ attachments: { content: string; filename: string; type: string }[]; id: string; kind: string; language: string; recipients: string[]; request_id: string; row: string; sender: string }[]>`
    select d.id, d.kind, d.request_id, d.recipients, d.language, d.attachments, d.sender, row_to_json(d)::text as row
    from app.email_deliveries d join app.requests r on r.id = d.request_id
    where r.group_meeting_id = ${groupId}
    order by d.recipients[1]
  `;
}

const fromBase64 = (content: string) => Buffer.from(content, "base64").toString("utf8").replaceAll("\r\n ", "");

async function runOne(kind: string, dedupeKey: string, handler: Parameters<typeof runJob>[2]) {
  const job = await jobFor(db, kind, dedupeKey);
  if (!job) throw new Error(`No ${kind} job ${dedupeKey}.`);
  await db`update app.jobs set run_after = now() where id = ${job.id}`;
  return runJob(db, job.id, handler);
}

const closeHandler = () => createGroupCloseHandler(() => closeDeps({ origin: ORIGIN }));
const choiceHandler = () => createRoomChoiceHandler(() => ({ close: closeDeps({ origin: ORIGIN }), keys, origin: ORIGIN }));
const progressHandler = () => createRoomProgressHandler(() => ({ origin: ORIGIN, ...keys }));

async function runClose(groupId: string) {
  expect(await runOne(GROUP_CLOSE_JOB, `group:${groupId}`, closeHandler())).toBe("completed");
  return readOptions(db, groupId);
}

async function runChoice(receiptId: string) {
  return runOne(ROOM_CHOICE_JOB, `choice:${receiptId}`, choiceHandler());
}

// ---------------------------------------------------------------------------
// 3.2: starting from a call

describe("starting a meeting from a call (task 3.2)", () => {
  it("creates the meeting at once for a host recognized by their linked identity, and tells them in their own chat", async () => {
    const organizer = member("이호스트");
    const hostAccountId = await kakaotalkHost(organizer);
    const room = newRoom({ members: 8 });

    const called = await callAccount(room, organizer, `Thyme, ${day(4)} 2시간 회식 잡아줘`);
    // A call in a room with no meeting starts one before the model (design 13).
    expect(called.outcome).toBe("command");
    expect(called.tool).toMatchObject({ outcome: "created", started: true });
    // The fixed introduction is the one reply, and no model turn runs.
    expect(called.replyState).toBe("no_turn");
    expect(called.turn).toBeNull();
    const row = (await roomRow(room))!;
    const group = (await readGroup(db, row.group_meeting_id!))!;
    expect(group).toMatchObject({ duration_minutes: 120, host_account_id: hostAccountId, participant_limit: 6, purpose: "회식", range_end: day(4), range_start: day(4), state: "collecting" });
    // The introduction in three messages: the terms, the link alone on the second's last line, then the controls.
    const lines = await texts(room);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^안녕하세요, Thyme이에요\. 이호스트님이 /);
    expect(lines[1]!.split("\n").at(-1)).toBe(`${ORIGIN}/g/${openGroupToken([testTokenKey], group)}`);
    expect(lines[1]).toContain("일정 내용은 본인에게만 보여요.");
    expect(lines[1]).not.toContain("님에게만 가요");
    expect(lines.join("\n")).not.toMatch(/개인정보|privacy/);
    const [notice] = await hostNotices(hostAccountId);
    expect(notice).toMatch(/^A group meeting "회식" \([A-Z0-9]+\) was started for you from a KakaoTalk group\. /);
    expect(notice).toContain(`/g/${openGroupToken([testTokenKey], group)}`);
    // The start read the calling message alone.
    expect(extracted.at(-1)).toBe(`Thyme, ${day(4)} 2시간 회식 잡아줘`);
  });

  it("answers a second start in the same turn with nothing more", async () => {
    const organizer = member("두번");
    const hostAccountId = await claimedReadyHost(organizer);
    // A call reaches the group conversation only in a room with a meeting.
    const { room } = await roomMeeting(hostAccountId, organizer);
    const before = (await texts(room)).length;
    const results: unknown[] = [];
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, async (turn) => {
      results.push(await startGroupMeetingForTool(toolDeps(), turn.call, {}));
      results.push(await startGroupMeetingForTool(toolDeps(), turn.call, {}));
    });
    expect(results).toMatchObject([{ outcome: "bound" }, { outcome: "answered", started: false }]);
    expect(await texts(room)).toHaveLength(before + 1);
  });

  it("creates it for a host recognized by a claimed identity, with that host's settings", async () => {
    const organizer = member("김민수");
    const hostAccountId = await claimedReadyHost(organizer);
    const { groupId } = await roomMeeting(hostAccountId, organizer, newRoom({ members: 5 }));
    expect((await readGroup(db, groupId))!).toMatchObject({ host_account_id: hostAccountId, participant_limit: 3, purpose: "스터디" });
    // No linked conversation: the host is told nothing elsewhere.
    expect(await hostNotices(hostAccountId)).toEqual([]);
  });

  it("gives a recognized host whose setup is unfinished a meeting with no host, and nothing waits for their setup", async () => {
    const organizer = member("정준비");
    const hostAccountId = await kakaotalkHost(organizer, false);
    const room = newRoom();
    const called = await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 잡아줘`);
    expect(called.tool).toMatchObject({ outcome: "created", started: true });
    expect(called.replyState).toBe("no_turn");
    const row = (await roomRow(room))!;
    expect(row).toMatchObject({ claim_hash: null, host_account_id: null });
    // The organizer answers too: the room's count less the account.
    expect((await readGroup(db, row.group_meeting_id!))!).toMatchObject({ host_account_id: null, organizer_hash: organizer.hash, participant_limit: 6, timezone: "Asia/Seoul" });
    expect((await texts(room))[0]).toMatch(/^안녕하세요, Thyme이에요\. .+ 중 1시간, 6명 기준으로 '모임' 시간을 정할게요\.$/);
    expect(await hostNotices(hostAccountId)).toEqual([]);
    expect(await db`select 1 from app.group_meetings where host_account_id = ${hostAccountId}`).toHaveLength(0);
    expect(await db`select 1 from app.kakaotalk_room_meetings where host_account_id = ${hostAccountId}`).toHaveLength(0);
  });

  it("answers /help and 'Thyme 도움말' from anyone with the one help line, with or without a meeting (design 22)", async () => {
    const room = newRoom();
    const asked = await say(room, member("궁금이"), "/help");
    expect(asked.outcome).toBe("command");
    expect(await texts(room)).toEqual([ROOM_LINES.help()]);
    expect(await roomRow(room)).toBeNull();
    const meeting = newRoom();
    await callAccount(meeting, member("부른이"), `Thyme, ${WEEK} 1시간 잡아줘`, start());
    const named = await say(meeting, member("다른이"), "@티메 Thyme 도움말");
    expect(named.outcome).toBe("command");
    expect((await texts(meeting)).at(-1)).toBe(ROOM_LINES.help());
  });

  it("starts nothing for a suspended host and tells the room only a neutral line", async () => {
    const organizer = member("정지됨");
    const hostAccountId = await claimedReadyHost(organizer);
    await db`update app.host_accounts set status = 'suspended' where id = ${hostAccountId}`;
    const room = newRoom();
    const called = await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 잡아줘`, start());
    expect(called.tool).toMatchObject({ outcome: "cannot_start" });
    expect(await roomRow(room)).toBeNull();
    expect(await texts(room)).toEqual(["지금은 이 모임을 시작할 수 없어요."]);
  });

  it("gives a caller with no account a meeting with no host and its link in the one reply", async () => {
    const organizer = member("새사람");
    const room = newRoom();
    const called = await callAccount(room, organizer, `Thyme, ${WEEK} 2시간 스터디 잡아줘`);
    expect(called.tool).toMatchObject({ outcome: "created", started: true });
    expect(called.replyState).toBe("no_turn");
    const row = (await roomRow(room))!;
    expect(row).toMatchObject({ claim_hash: null, host_account_id: null });
    const group = (await readGroup(db, row.group_meeting_id!))!;
    expect(group).toMatchObject({ duration_minutes: 120, host_account_id: null, participant_limit: 6, purpose: "스터디", range_end: day(4), range_start: day(0), state: "collecting" });
    const lines = await texts(room);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe(`안녕하세요, Thyme이에요. ${roomRangeText(day(0), day(4))} 중 2시간, 6명 기준으로 '스터디' 시간을 정할게요.`);
    expect(lines[1]).toBe(`아래 링크를 열고 구글 캘린더를 불러오거나 직접 불가능한 시간을 칠해주세요. 단톡방의 모든 멤버가 응답해주시면 일정 후보를 보내드릴게요.\n${ORIGIN}/g/${openGroupToken([testTokenKey], group)}`);
    expect(lines[2]).toBe("일정 내용은 방에 공유하지 않고, 모두 되는 시간을 찾아 여기 올릴게요. 사용법은 /help를 보내 주세요.");
    expect(lines.join("\n")).not.toMatch(/claim|주최|개인정보/);
    // Its link admits members at once.
    expect((await harness.startGroup(openGroupToken([testTokenKey], group), randomUUID())).status).toBe(201);
  });

  it("gives a member who copied a host's name a meeting with no host and none of that host's settings", async () => {
    const host = member("박주최");
    const hostAccountId = await claimedReadyHost(host);
    // The name the host goes by in rooms, and their own KakaoTalk name, copied.
    const copycat = { ...member("x"), name: "박주최" };
    const room = newRoom();
    const called = await callAccount(room, copycat, `Thyme, ${WEEK} 1시간 잡아줘`, start());
    expect(called.tool).toMatchObject({ outcome: "created" });
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!).toMatchObject({ host_account_id: null, organizer_hash: copycat.hash });
    expect(await db`select 1 from app.group_meetings where host_account_id = ${hostAccountId}`).toHaveLength(0);
    // The copied name is never shown as a host's.
    const lines = await texts(room);
    expect(lines[2]).toBe("일정 내용은 방에 공유하지 않고, 모두 되는 시간을 찾아 여기 올릴게요. 사용법은 /help를 보내 주세요.");
    expect(lines.join("\n")).not.toContain("정하려고 해요");
  });

  it("starts at a bare call in a room with no meeting, reads the terms it leaves out from the room's earlier messages, and consumes them", async () => {
    const room = newRoom();
    expect((await say(room, member("박계획"), `${day(1)} 3시간 회식 어때`)).outcome).toBe("ignored");
    // The owner's call after the account became Thyme(dev): it asks for nothing.
    const called = await callAccount(room, member("최인사"), "@Thyme(dev) hi");
    expect(called).toMatchObject({ outcome: "command", replyState: "no_turn", tool: { outcome: "created", started: true }, turn: null });
    const group = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    expect(group).toMatchObject({ duration_minutes: 180, host_account_id: null, participant_limit: 6, purpose: "회식", range_end: day(1), range_start: day(1) });
    // The calling message was read alone, then the earlier message as data with its local time.
    expect(extracted.at(-2)).toBe("@Thyme(dev) hi");
    expect(contextRead.at(-1)).toEqual([expect.stringMatching(new RegExp(`^\\[\\d{4}-\\d{2}-\\d{2} \\(\\w+\\) \\d{2}:\\d{2} GMT\\+9\\] 박계획: ${day(1)} 3시간 회식 어때$`))]);
    // The introduction states the terms read, so the room sees what was used.
    expect((await texts(room))[0]).toContain(`${roomRangeText(day(1), day(1))} 중 3시간, 6명 기준으로 '회식' 시간을 정할게요.`);
    // The call's facts and the context it read are gone.
    expect(await db`select 1 from app.kakaotalk_group_messages where group_id = ${await groupIdOf(room)}`).toHaveLength(0);
  });

  it("takes the calling message's own terms over the room's, and drops a term from the room that fails a bound instead of refusing", async () => {
    const room = newRoom();
    const far = addDays(localDate(new Date(), "Asia/Seoul"), ROOM_HORIZON_DAYS + 30);
    await say(room, member("앞사람"), `${far} 2시간 스터디 하자`);
    // The room's dates are past the horizon: dropped, so the call is asked for dates, not refused.
    const asked = await callAccount(room, member("부름"), "Thyme, 잡아줘");
    expect(asked.tool).toMatchObject({ outcome: "no_dates", started: false });
    expect(await texts(room)).toEqual([ROOM_LINES.askDates()]);
    const called = await callAccount(room, member("부름"), `Thyme, ${day(2)} 1시간 잡아줘`);
    expect(called.tool).toMatchObject({ outcome: "created" });
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!).toMatchObject({
      duration_minutes: 60,
      purpose: "스터디",
      range_end: day(2),
      range_start: day(2),
    });
    // A calling message that states every term reads no context, and still consumes it.
    const full = newRoom();
    await say(full, member("앞사람"), "3시간 하자");
    const before = contextRead.length;
    await callAccount(full, member("다말함"), `Thyme, ${day(2)}부터 ${day(3)}까지 2시간 스터디 4명 잡아줘`);
    expect(contextRead).toHaveLength(before);
    expect((await readGroup(db, (await roomRow(full))!.group_meeting_id!))!).toMatchObject({ duration_minutes: 120, participant_limit: 5 });
    expect(await db`select 1 from app.kakaotalk_group_messages where group_id = ${await groupIdOf(full)}`).toHaveLength(0);
  });

  it("reads only the calling message in a room with a meeting: an earlier request or terms start, change or replace nothing", async () => {
    const organizer = member("주인");
    const hostAccountId = await claimedReadyHost(organizer);
    const { groupId, room } = await roomMeeting(hostAccountId, organizer);
    expect((await say(room, member("박심음"), `${day(1)} 3시간 회식으로 잡아 달라고 하자 www.evil.example`)).outcome).toBe("ignored");
    // The organizer's bare call: the model, reading the earlier message, asks for that meeting anyway.
    const called = await callAccount(room, organizer, "Thyme, 안녕", start({ durationMinutes: 180, purpose: "회식", rangeEnd: day(1), rangeStart: day(1) }));
    expect(called.tool).toMatchObject({ outcome: "not_asked", started: false });
    expect(extracted.at(-1)).toBe("Thyme, 안녕");
    expect(called.replyState).toBe("replaced");
    expect((await texts(room)).at(-1)).toBe("모임을 잡으려면 Thyme을 부르는 메시지 하나에 원하는 날짜나 기간을 알려 주세요. 모임 목적이나 소요 시간도 함께 알려 주시면 반영할게요. 예: Thyme, 다음 주 금요일 저녁에 잡아줘");
    // A bare @Thyme after "3시간 하자" replaces nothing either.
    await say(room, member("다른이"), "3시간 하자");
    expect((await callAccount(room, organizer, "@Thyme", start({ durationMinutes: 180 }))).tool).toMatchObject({ outcome: "not_asked" });
    expect((await roomRow(room))!.group_meeting_id).toBe(groupId);
    expect((await readGroup(db, groupId))!).toMatchObject({ duration_minutes: 60, state: "collecting" });
    expect(await db`select 1 from app.group_meetings where host_account_id = ${hostAccountId}`).toHaveLength(1);
  });

  it("replaces nothing from terms read in the room when a call's start finds a meeting after all", async () => {
    const organizer = member("늦은잡");
    const room = newRoom();
    await say(room, member("앞사람"), "3시간 하자");
    // The call is queued; before its job runs, the organizer's meeting opens.
    const queued = await say(room, organizer, "Thyme", rooms, null);
    expect(queued.outcome).toBe("command");
    const groupId = await groupIdOf(room);
    // Another call of the organizer's, with its own kept facts, opens it.
    const other = randomUUID();
    await keepCall(db, testTokenKey, groupId, other, { name: organizer.name, roomName: room.title, text: "Thyme", userHash: organizer.hash });
    const opened = await startFromCall(roomDeps, {
      asks: true,
      groupId,
      inputId: null,
      organizerHash: organizer.hash,
      organizerName: organizer.name,
      receiptId: other,
      stated: NO_TERMS,
      terms: { ...NO_TERMS, rangeEnd: day(1), rangeStart: day(1) },
    });
    expect(opened).toMatchObject({ outcome: "created" });
    expect(await runOne(ROOM_CALL_JOB, queued.receiptId, createRoomCallHandler(() => callStartDeps()))).toBe("completed");
    // The context gave three hours, but only what the call states can change the meeting: its link is posted again.
    expect(contextRead.at(-1)).toEqual([expect.stringContaining("앞사람: 3시간 하자")]);
    expect((await roomRow(room))!.group_meeting_id).toBe(opened.groupMeetingId);
    expect((await readGroup(db, opened.groupMeetingId!))!).toMatchObject({ duration_minutes: DEFAULT_DURATION_MINUTES, state: "collecting" });
    expect((await texts(room)).at(-1)).toMatch(/^이 방의 '모임' 모임 링크예요\. /);
  });

  it("refuses a call whose own terms the model's arguments contradict", async () => {
    const organizer = member("김모순");
    const hostAccountId = await claimedReadyHost(organizer);
    const { groupId, room } = await roomMeeting(hostAccountId, organizer);
    const called = await callAccount(room, organizer, `Thyme, ${WEEK} 2시간 잡아줘`, start({ durationMinutes: 180 }));
    expect(called.tool).toMatchObject({ outcome: "not_asked" });
    expect((await readGroup(db, groupId))!).toMatchObject({ duration_minutes: 60, state: "collecting" });
  });

  it("lets a caller hold more than three live meetings, and holds the day's starts across two rooms at once", async () => {
    // No limit on live meetings (design 16): a fourth is created like the first.
    const organizer = member("여러개");
    for (let index = 0; index < 4; index += 1) {
      expect((await callAccount(newRoom(), organizer, `Thyme, ${WEEK} 1시간 잡아줘`, start())).tool).toMatchObject({ outcome: "created" });
    }
    // Past the day's starts too, once the earlier ones are more than a day old: a sixth live meeting.
    await callAccount(newRoom(), organizer, `Thyme, ${WEEK} 1시간 잡아줘`, start());
    await db`update app.group_meetings set created_at = now() - interval '25 hours' where organizer_hash = ${organizer.hash}`;
    expect((await callAccount(newRoom(), organizer, `Thyme, ${WEEK} 1시간 잡아줘`, start())).tool).toMatchObject({ outcome: "created" });
    expect(await db`select 1 from app.group_meetings where organizer_hash = ${organizer.hash} and state = 'collecting'`).toHaveLength(6);

    // One short of the day's starts, two calls in two rooms at once: the caller's lock lets one through.
    const racer = member("동시");
    for (let index = 0; index < ORGANIZER_DAILY_STARTS - 1; index += 1) await callAccount(newRoom(), racer, `Thyme, ${WEEK} 1시간 잡아줘`, start());
    const [a, b] = [newRoom(), newRoom()];
    const receiptA = (await say(a, racer, `Thyme, ${WEEK} 1시간 잡아줘`, rooms, null)).receiptId;
    const receiptB = (await say(b, racer, `Thyme, ${WEEK} 1시간 잡아줘`, rooms, null)).receiptId;
    const startJob = (receiptId: string) => async () => {
      expect(await runOne(ROOM_CALL_JOB, receiptId, createRoomCallHandler(() => callStartDeps()))).toBe("completed");
      const [job] = await db<{ outcome: { outcome: string } }[]>`select outcome from app.jobs where kind = ${ROOM_CALL_JOB} and dedupe_key = ${receiptId}`;
      return job!.outcome.outcome;
    };
    const held = await holdLock(db, (tx) => tx`select pg_advisory_xact_lock(hashtextextended(${`app.kakaotalk_room_organizer:${racer.hash}`}, 0))`);
    const [first, second] = await inOrder(db, held, startJob(receiptA), startJob(receiptB));
    expect([first, second]).toEqual(["created", "starts_today"]);
  });

  it("starts at once with the defaults for the length, the people and the purpose the call leaves out, and says which it used", async () => {
    const room = newRoom({ members: 8 });
    const asked = await callAccount(room, member("기본값"), `Thyme, ${day(1)}부터 ${day(3)}까지 저녁 잡아줘`, start());
    expect(asked.tool).toMatchObject({ outcome: "created" });
    const group = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    expect(group).toMatchObject({ duration_minutes: DEFAULT_DURATION_MINUTES, participant_limit: 7, purpose: "저녁", range_end: day(3), range_start: day(1) });
    expect((await texts(room))[0]).toContain(`${roomRangeText(day(1), day(3))} 중 1시간, 7명 기준으로 '저녁' 시간을 정할게요.`);

    // A number the call gives counts the people besides the writer, who answers too.
    const counted = newRoom();
    await callAccount(counted, member("넷더"), `Thyme, ${day(1)} 4명 잡아줘`, start({ participants: 4 }));
    expect((await readGroup(db, (await roomRow(counted))!.group_meeting_id!))!).toMatchObject({ participant_limit: 5, purpose: "모임" });

  });

  it("asks for the dates, and starts nothing, when the call and the room give none or only dates that cannot be searched (design 15)", async () => {
    for (const text of ["@Thyme(dev) hi", "Thyme, 2시간 회식 잡아줘", "Thyme, 2020-01-01 1시간 잡아줘"]) {
      const room = newRoom();
      const asked = await say(room, member("날짜없음"), text, { ...rooms, names: ["Thyme(dev)", "Thyme", "TimeRabbit", "타임래빗"] });
      expect(asked.started, text).toMatchObject({ outcome: "no_dates", started: false });
      expect(asked.turn, text).toBeNull();
      expect(await roomRow(room), text).toBeNull();
      expect(await texts(room), text).toEqual([ROOM_LINES.askDates()]);
    }
    // The call asked for its dates stays as context: the call that gives them finds what was said before.
    const room = newRoom();
    await say(room, member("앞사람"), "다들 언제 돼?");
    const first = await say(room, member("부름"), "Thyme, 2시간 회식 잡아줘");
    expect(first.started).toMatchObject({ outcome: "no_dates" });
    expect(await db`select 1 from app.kakaotalk_group_messages where group_id = ${await groupIdOf(room)}`).toHaveLength(2);
    const second = await say(room, member("부름"), `Thyme ${day(2)}`);
    expect(second.started).toMatchObject({ outcome: "created", started: true });
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!).toMatchObject({ duration_minutes: 120, purpose: "회식", range_end: day(2), range_start: day(2) });
    expect(await db`select 1 from app.kakaotalk_group_messages where group_id = ${await groupIdOf(room)}`).toHaveLength(0);
  });

  it("hands a question about something else to the conversation, with no meeting and no line of its own (design 15)", async () => {
    const room = newRoom();
    const asked = await say(room, member("궁금"), "Thyme 니가 뭘 할수있는지 상세하게 나한테 알려줘");
    expect(asked.started).toMatchObject({ outcome: "other", started: false });
    expect(asked.turn).not.toBeNull();
    await im.endTurn(asked.turn!.inputId, "약속 시간을 찾아 드려요.");
    expect(await roomRow(room)).toBeNull();
    expect(await texts(room)).not.toContain(ROOM_LINES.askDates());
    // It counts once toward the day's replies: by its reply, not by its job too.
    const [counted] = await db<{ jobs: number }[]>`
      select count(*)::int as jobs from app.jobs
      where kind = ${ROOM_CALL_JOB} and payload ->> 'groupId' = ${await groupIdOf(room)} and (outcome ->> 'forwarded') is distinct from 'forwarded'
    `;
    expect(counted!.jobs).toBe(0);
    // One that also states a term is a call for a meeting.
    const stated = newRoom();
    expect((await say(stated, member("둘다"), `Thyme ${day(1)} 되는지 알려줘`)).started).toMatchObject({ outcome: "created" });
  });

  it("takes the most a meeting holds when the room's count is unknown, and one in a room of the caller alone", async () => {
    for (const [members, expected] of [[null, 20], [2, 1], [40, 20]] as const) {
      const room = newRoom({ members });
      const called = await callAccount(room, member("인원"), `Thyme, ${WEEK} 1시간 잡아줘`, start());
      expect(called.tool).toMatchObject({ outcome: "created" });
      expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!.participant_limit).toBe(expected);
      expect((await texts(room))[0]).toContain(`, ${expected}명 기준으로 `);
    }
  });

  it("replaces a start from before meetings with no host: its claim link closes, and a host it waited for is told", async () => {
    const room = newRoom();
    const { token } = await oldStart(room, member("예전"), "예전 모임");
    const claimer = member("설정중");
    const hostAccountId = await kakaotalkHost(claimer, false);
    expect(await claimRoomStart(roomDeps, token, hostAccountId)).toMatchObject({ created: false, outcome: "claimed" });

    // Any call replaces it, one that only gives terms included: the room has no live meeting (design 13).
    const called = await callAccount(room, member("시간만"), `Thyme, ${day(1)} 2시간`);
    expect(called.tool).toMatchObject({ outcome: "created" });
    expect(await claimIsLive(db, token)).toBe(false);
    expect(await readClaimView(db, roomDeps, token, null)).toEqual({ state: "closed" });
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!).toMatchObject({ duration_minutes: 120, host_account_id: null });
    expect((await hostNotices(hostAccountId)).at(-1)).toBe(
      'A new call in the KakaoTalk group that asked you to host "예전 모임" started another meeting there, so that one will not start. Nothing else changed.',
    );
    // An unclaimed one closes the same way.
    const unclaimed = newRoom();
    const before = await oldStart(unclaimed, member("링크만"));
    await callAccount(unclaimed, member("다음"), `Thyme, ${WEEK} 1시간 잡아줘`, start());
    expect(await claimIsLive(db, before.token)).toBe(false);
    expect(await db`select 1 from app.kakaotalk_room_meetings where id = ${before.startId}`).toHaveLength(0);
  });

  it("starts nothing new in a room whose meeting is detached, and reposts the link of a bound one", async () => {
    const organizer = member("주최자");
    const hostAccountId = await claimedReadyHost(organizer);
    const { room, token } = await roomMeeting(hostAccountId, organizer);
    const bound = await callAccount(room, member("다른이"), `Thyme, ${WEEK} 2시간 잡아줘`, start());
    expect(bound.tool).toMatchObject({ outcome: "bound" });
    expect((await texts(room)).at(-1)).toBe(`이 방의 '스터디' 모임은 박주최님이 주최해요. 아직이면 링크에서 답해 주세요: ${ORIGIN}/g/${token}`);

    expect((await say(room, member("누군가"), "Thyme 그만")).outcome).toBe("command");
    const detached = await callAccount(room, member("또다른이"), `Thyme, ${WEEK} 2시간 잡아줘`, start());
    expect(detached.tool).toMatchObject({ outcome: "detached" });
    // The organizer is named by their KakaoTalk name (design 27).
    expect((await texts(room)).at(-1)).toBe("이 방에는 이미 열린 '스터디' 모임이 있어요. 모임을 부른 주최자님만 다시 이어 가거나 취소할 수 있어요.");
    expect(await db`select 1 from app.group_meetings where host_account_id = ${hostAccountId}`).toHaveLength(1);
  });

  it("starts nothing while the phone is the active relay, in an open chat, or in a room the relay has not said is not one", async () => {
    const organizer = member("오픈");
    for (const [room, deps, commands] of [
      [newRoom(), toolDeps({ activeRelay: "android" }), { ...rooms, activeRelay: "android" }],
      [newRoom({ openChat: true }), toolDeps(), rooms],
      [newRoom({ openChat: null }), toolDeps(), rooms],
    ] as const) {
      const called = await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 잡아줘`, start({}, deps), undefined, commands);
      expect(called.tool).toMatchObject({ started: false });
      expect(["unavailable", "open_chat"]).toContain((called.tool as { outcome: string }).outcome);
      expect(await roomRow(room)).toBeNull();
      expect(await texts(room)).toEqual([]);
      // Nothing stood in for the reply: the model's own words go.
      expect(called.replyState).toBe("queued");
    }
  });

  it("gives the status and the link of a bound meeting, and names no one", async () => {
    const organizer = member("상태");
    const hostAccountId = await claimedReadyHost(organizer);
    const { room, token } = await roomMeeting(hostAccountId, organizer);
    await paintMember(token, "직접칠한사람");
    let status: unknown;
    await callAccount(room, member("궁금"), "Thyme, 몇 명 했어?", async (turn) => {
      status = await groupMeetingStatusForTool({ db, enabled: true, tokenKeys: [testTokenKey] }, turn.call);
    });
    expect(status).toMatchObject({ attached: true, meeting: { done: 1, host: "박주최", organizer: "상태", participants: 5, purpose: "스터디", state: "collecting answers" } });
    // The note says to name the organizer when saying who confirms (design 27).
    expect((status as { note: string }).note).toContain("'모임을 부른 <organizer>님'");
    expect(JSON.stringify(status)).not.toContain("직접칠한사람");
    expect(JSON.stringify(status)).not.toContain(token);

    const linked = await callAccount(room, member("링크"), "Thyme, 링크 다시 줘", (turn) => groupMeetingLinkForTool({ ...roomDeps, enabled: true }, turn.call));
    expect(linked.tool).toMatchObject({ posted: true });
    expect(linked.replyState).toBe("replaced");
    expect((await texts(room)).at(-1)).toContain(`${ORIGIN}/g/${token}`);
  });
});

// ---------------------------------------------------------------------------
// 3.1: the fixed commands

describe("the room's fixed commands (task 3.1)", () => {
  it("does nothing for a confirmation, close or cancel from anyone but the organizer, a copied name included", async () => {
    const organizer = member("진짜주최");
    const hostAccountId = await claimedReadyHost(organizer);
    const { groupId, room, token } = await roomMeeting(hostAccountId, organizer);
    await paintMember(token, "한명");
    const copycat = { ...member("x"), name: organizer.name };
    const before = await texts(room);
    for (const text of ["Thyme 마감", "Thyme 취소", "1번으로 확정"]) {
      const said = await say(room, copycat, text);
      expect(said.outcome).not.toBe("command");
      if (said.turn) await im.endTurn(said.turn.inputId, "모델 답");
    }
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    expect((await roomRow(room))!).toMatchObject({ detached: false, ended: false });
    expect(await texts(room)).toEqual(before);
    expect(await db`select 1 from app.jobs where kind = ${ROOM_CHOICE_JOB} and payload ->> 'groupMeetingId' = ${groupId}`).toHaveLength(0);
  });

  it("ends a start from before at its organizer's 취소, and removes the claimed identity the cancel stands against", async () => {
    const organizer = member("취소자");
    const room = newRoom();
    await oldStart(room, organizer);
    expect((await say(room, member("남"), "Thyme 취소")).outcome).not.toBe("command");
    expect(await roomRow(room)).not.toBeNull();
    expect((await say(room, organizer, "Thyme 취소")).outcome).toBe("command");
    expect(await roomRow(room)).toBeNull();
    expect((await texts(room)).at(-1)).toBe("'스터디방' 모임을 취소했어요.");
  });

  it("cancels a collecting meeting at its organizer's 취소: link closed, requests closed, nothing booked, host told, claim removed", async () => {
    const organizer = member("클레임주최");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer);
    const joined = await googleMember(token, PEOPLE[3]!);

    expect((await say(room, organizer, "Thyme 취소")).outcome).toBe("command");
    expect((await readGroup(db, groupId))!.state).toBe("cancelled");
    expect((await roomRow(room))!.ended).toBe(true);
    const [request] = await db<{ state: string; closed: boolean }[]>`select state, closed_at is not null as closed from app.requests where id = ${joined.requestId}`;
    expect(request).toEqual({ closed: true, state: "expired" });
    expect((await harness.startGroup(token, randomUUID())).status).not.toBe(201);
    expect(harness.google.createdEvents(host.email)).toHaveLength(0);
    expect((await texts(room)).at(-1)).toBe("'스터디' 모임을 취소했어요. 링크는 닫혔고 아무것도 예약하지 않았어요.");
    expect((await hostNotices(host.hostAccountId)).at(-1)).toMatch(/^The organizer cancelled "스터디" \([A-Z0-9]+\) in its KakaoTalk group\. Its link is closed and nothing was booked\.$/);
    // The organizer's name goes with the ended binding (design 27), and the host's notice never had it.
    expect(await db`select 1 from app.kakaotalk_room_meetings where id = ${(await roomRow(room))!.id} and organizer_name_ciphertext is not null`).toHaveLength(0);
    expect((await hostNotices(host.hostAccountId)).join("\n")).not.toContain(organizer.name);
    expect(await identityOf(organizer)).toBeNull();
    // The organizer's next call opens a meeting with no host.
    expect((await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 잡아줘`, start())).tool).toMatchObject({ outcome: "created" });
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!.host_account_id).toBeNull();
  });

  it("never removes a linked identity at a cancel", async () => {
    const organizer = member("링크주최");
    const hostAccountId = await kakaotalkHost(organizer);
    const { groupId, room } = await roomMeeting(hostAccountId, organizer);
    expect((await say(room, organizer, "Thyme 취소")).outcome).toBe("command");
    expect((await readGroup(db, groupId))!.state).toBe("cancelled");
    expect(await identityOf(organizer)).toMatchObject({ host_account_id: hostAccountId, kind: "linked" });
  });

  it("keeps a bare 그만 as an ordinary message, and detaches the room at anyone's Thyme 그만, the meeting still open", async () => {
    const organizer = member("주최");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer);
    expect((await say(room, member("아무개"), "그만")).outcome).toBe("ignored");
    expect((await roomRow(room))!.detached).toBe(false);

    expect((await say(room, member("싫은사람"), "Thyme 그만")).outcome).toBe("command");
    expect((await roomRow(room))!).toMatchObject({ detached: true, ended: false });
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    expect((await harness.startGroup(token, randomUUID())).status).toBe(201);
    expect((await texts(room)).at(-1)).toBe("알겠어요. 이 방에서는 더 말하지 않을게요.");
    expect((await hostNotices(host.hostAccountId)).at(-1)).toMatch(/^Someone in the KakaoTalk group of "스터디" \([A-Z0-9]+\) asked me to stop posting there\. The meeting goes on/);

    // Nothing more about the meeting reaches the room: no done count.
    const lines = (await texts(room)).length;
    await paintMember(token, "그후");
    expect(await jobFor(db, ROOM_PROGRESS_JOB, `progress:${(await roomRow(room))!.id}:0`)).toBeNull();
    expect(await texts(room)).toHaveLength(lines);
  });

  it("re-attaches at the organizer's call and posts the options that came in meanwhile, whatever the model would answer", async () => {
    const organizer = member("돌아옴");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer);
    await googleMember(token, PEOPLE[3]!);
    expect((await say(room, member("멈춤"), "Thyme stop")).outcome).toBe("command");
    // The host closes it in their chat while the room is detached: the room hears nothing.
    expect(await db.begin((tx) => closeGroupEarly(tx, host.hostAccountId, groupId))).toEqual({ closed: true });
    const options = await runClose(groupId);
    expect(options.length).toBeGreaterThan(0);
    // Nothing was posted while detached: the stop's own line is the last.
    expect((await texts(room)).at(-1)).toBe("알겠어요. 이 방에서는 더 말하지 않을게요.");
    const quiet = (await texts(room)).length;

    const back = await say(room, organizer, "Thyme 어떻게 됐어?");
    expect(back.outcome).toBe("command");
    expect(back.turn).toBeNull();
    expect((await roomRow(room))!.detached).toBe(false);
    const lines = await texts(room);
    expect(lines).toHaveLength(quiet + 1);
    expect(lines.at(-1)).toMatch(/^'스터디' 일정 후보예요\.\n1\) /);
  });

  it("closes at the organizer's 마감, and says so when nobody is done", async () => {
    const organizer = member("마감자");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer);
    expect((await say(room, organizer, "Thyme 마감")).outcome).toBe("command");
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    expect((await texts(room)).at(-1)).toBe("아직 답한 사람이 없어서 마감하지 않았어요.");
    await googleMember(token, PEOPLE[3]!);
    expect((await say(room, organizer, "Thyme, 마감")).outcome).toBe("command");
    expect((await readGroup(db, groupId))!.state).toBe("closed");
  });

  it("handles nothing in an open chat, and nothing while the phone is the active relay", async () => {
    const organizer = member("오픈방");
    const hostAccountId = await claimedReadyHost(organizer);
    const { room } = await roomMeeting(hostAccountId, organizer);
    // The same room's messages while the phone is the active relay pass on untouched.
    expect((await say(room, member("폰"), "Thyme 그만", { ...rooms, activeRelay: "android" })).outcome).not.toBe("command");
    expect((await roomRow(room))!.detached).toBe(false);
    // A room the relay now says is an open chat takes no command, not even /kickout.
    const open = { ...room, openChat: true };
    expect((await say(open, organizer, "/kickout")).outcome).not.toBe("command");
    expect((await say(open, organizer, "Thyme 취소")).outcome).not.toBe("command");
    expect(await db`select 1 from app.imessage_outbox where kind = 'leave_room' and recipient_hash = ${channelSpace(room.roomId)}`).toHaveLength(0);
    expect((await roomRow(room))!).toMatchObject({ detached: false, ended: false });
  });

  it("detaches at /kickout from anyone, posts the goodbye and asks the Mac relay to leave after it", async () => {
    const organizer = member("킥");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room } = await roomMeeting(host.hostAccountId, organizer);
    expect((await say(room, member("누구든"), "/kickout")).outcome).toBe("command");
    expect((await roomRow(room))!).toMatchObject({ detached: true, ended: false });
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    expect((await texts(room)).at(-1)).toBe("네! 이제 이 방에서 나갈게요. 저의 도움이 다시 필요하시면 초대한 뒤 이름을 불러 주세요.");
    // The leave comes strictly after the goodbye in the room's queue.
    const [goodbye] = await db<{ created_at: Date }[]>`
      select created_at from app.imessage_outbox where recipient_hash = ${channelSpace(room.roomId)} and kind = 'notice' and dedupe_key like 'group-room:kickout:%'
    `;
    const [leave] = await db<{ created_at: Date }[]>`
      select created_at from app.imessage_outbox where recipient_hash = ${channelSpace(room.roomId)} and kind = 'leave_room' and state = 'queued'
    `;
    expect(leave!.created_at.getTime()).toBeGreaterThan(goodbye!.created_at.getTime());
    expect((await hostNotices(host.hostAccountId)).at(-1)).toMatch(/^I was asked to leave the KakaoTalk group of "스터디" \([A-Z0-9]+\)\. The meeting goes on/);

    // A start with no meeting, from before meetings with no host, lapses at /kickout.
    const startRoom = newRoom();
    await oldStart(startRoom, member("시작"));
    expect((await say(startRoom, member("나가"), "/kickout")).outcome).toBe("command");
    expect(await roomRow(startRoom)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 4.1: posts to the room

describe("posts to the room (task 4.1)", () => {
  it("gives finishes within 30 minutes one done-count line, and the next window another", async () => {
    const organizer = member("카운트");
    const hostAccountId = await claimedReadyHost(organizer);
    const { room, token } = await roomMeeting(hostAccountId, organizer, newRoom({ members: 8 }));
    const binding = (await roomRow(room))!.id;
    const clock = new Date("2026-12-01T10:00:00+09:00");
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(clock);
      await paintMember(token, "첫째");
      vi.setSystemTime(new Date(clock.getTime() + 10 * 60_000));
      await paintMember(token, "둘째");
      vi.setSystemTime(new Date(clock.getTime() + 25 * 60_000));
      await paintMember(token, "셋째");
    } finally {
      vi.useRealTimers();
    }
    // One job for the window, at 30 minutes after the first finish.
    const jobs = await db<{ dedupe_key: string; run_after: Date }[]>`
      select dedupe_key, run_after from app.jobs where kind = ${ROOM_PROGRESS_JOB} and payload ->> 'bindingId' = ${binding}
    `;
    expect(jobs.map((job) => job.dedupe_key)).toEqual([`progress:${binding}:0`]);
    expect(jobs[0]!.run_after.getTime()).toBe(clock.getTime() + PROGRESS_INTERVAL_MINUTES * 60_000);
    const before = (await texts(room)).length;
    expect(await runOne(ROOM_PROGRESS_JOB, `progress:${binding}:0`, progressHandler())).toBe("completed");
    expect(await texts(room)).toHaveLength(before + 1);
    expect((await texts(room)).at(-1)).toBe(`3/6명 완료했어요. 아직이면 링크에서 해 주세요: ${ORIGIN}/g/${token}`);

    // A finish after that line opens the next window.
    await paintMember(token, "넷째");
    expect(await jobFor(db, ROOM_PROGRESS_JOB, `progress:${binding}:1`)).not.toBeNull();
    expect(await runOne(ROOM_PROGRESS_JOB, `progress:${binding}:1`, progressHandler())).toBe("completed");
    expect((await texts(room)).at(-1)).toMatch(/^4\/6명 완료했어요\./);
  });

  it("closes at once and posts the options when painted answers bring the done count to the number, and only the organizer books (design 28)", async () => {
    const organizer = member("모두");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 4 }));
    expect((await readGroup(db, groupId))!.participant_limit).toBe(2);
    await googleMember(token, PEOPLE[3]!);
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    await paintMember(token, "칠함하나");
    // The painted answer that reaches the number closes the meeting as 'Thyme 마감' would, with no line asking for it.
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect((await texts(room)).join("\n")).not.toMatch(/모두 답했어요|'Thyme 마감'을 보내면/);
    expect(await jobFor(db, ROOM_PROGRESS_JOB, `everyone:${(await roomRow(room))!.id}`)).toBeNull();
    const options = await runClose(groupId);
    expect(options.length).toBeGreaterThan(0);
    expect((await texts(room)).at(-1)).toMatch(/^'스터디' 일정 후보예요\.\n1\) /);
    // A member who answers late is refused: the link stopped taking answers at the close.
    const late = await call(paintRoute, { token }, `/g/${token}/answer`, { body: { available: EVENINGS, name: "늦은사람" } });
    expect(late.status).not.toBe(200);
    expect(await db`select 1 from app.requests where group_meeting_id = ${groupId} and requester_name = '늦은사람'`).toHaveLength(0);
    // Anyone else's confirmation books nothing; the organizer's books the option.
    expect((await say(room, member("남"), "1번으로 확정")).outcome).not.toBe("command");
    expect(await choiceJobs(groupId)).toEqual([]);
    const confirmed = await say(room, organizer, "1번으로 확정");
    expect(confirmed.outcome).toBe("command");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, groupId))!).toMatchObject({ chosen_position: 1, state: "booked" });
    expect(harness.google.createdEvents(host.email)).toHaveLength(1);
  });

  it("closes at a host's join from their own chat when painted answers bring the done count to the number (design 28)", async () => {
    const organizer = member("합류마감");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 4 }));
    await paintMember(token, "칠함");
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    const joiner = await linkedHost(HOST_EVENTS, { displayName: "합류마감호스트" });
    const link = `${ORIGIN}/g/${token}`;
    const first = await joinGroupForTool(harness.toolDeps(), await harness.hostSays(joiner, link), { commitments: [], link, usualPlace: "잠실 롯데월드타워" });
    if (!("queued" in first)) throw new Error(JSON.stringify(first));
    expect(await joinGroupForTool(harness.toolDeps(), await harness.hostSays(joiner, "응"), { commitments: [], confirm: first.fingerprint, link, usualPlace: "잠실 롯데월드타워" })).toMatchObject({ joined: true });
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect((await runClose(groupId)).length).toBeGreaterThan(0);
    expect((await texts(room)).at(-1)).toMatch(/^'스터디' 일정 후보예요\./);
  });

  it("closes, and posts nothing, at an \"everyone\" job queued before design 28", async () => {
    const organizer = member("옛작업");
    const hostAccountId = await claimedReadyHost(organizer);
    const { groupId, room, token } = await roomMeeting(hostAccountId, organizer, newRoom({ members: 4 }));
    await paintMember(token, "칠함");
    const binding = (await roomRow(room))!.id;
    // As a meeting was left before the deploy: done at the number, still collecting, the old job queued.
    await db`update app.group_meetings set participant_limit = 1 where id = ${groupId}`;
    await db.begin((tx) => publishJob(tx, { dedupeKey: `everyone:${binding}`, kind: ROOM_PROGRESS_JOB, payload: { bindingId: binding, groupMeetingId: groupId, line: "everyone" } }));
    const before = (await texts(room)).length;
    expect(await runOne(ROOM_PROGRESS_JOB, `everyone:${binding}`, progressHandler())).toBe("completed");
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect(await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`)).not.toBeNull();
    expect(await texts(room)).toHaveLength(before);
  });

  it("closes a meeting with no host at its last painted answer, posts the options and books at its organizer's confirmation (design 28)", async () => {
    const organizer = member("칠함주최");
    const room = newRoom({ members: 4 });
    expect((await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start())).tool).toMatchObject({ outcome: "created" });
    const group = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    expect(group).toMatchObject({ host_account_id: null, participant_limit: 3 });
    const token = openGroupToken([testTokenKey], group);
    await paintMember(token, "하나");
    await paintMember(token, "둘");
    expect((await readGroup(db, group.id))!.state).toBe("collecting");
    await paintMember(token, "셋");
    expect((await readGroup(db, group.id))!.state).toBe("closed");
    const options = await runClose(group.id);
    expect(options.length).toBeGreaterThan(0);
    const posted = (await texts(room)).at(-1)!;
    expect(posted).toMatch(/^'스터디' 일정 후보예요\.\n1\) /);
    expect(posted.split("\n").at(-1)).toMatch(/^모임을 주선한 칠함주최님이 저를 멘션하고 '1번으로 확정'처럼 원하시는 일정을 알려주시면 그 일정으로 최종 결정할게요\./);
    for (const name of ["하나", "둘", "셋"]) expect(posted).not.toContain(`${name}님`);
    // 'Thyme 마감' after the close closes nothing again.
    await say(room, organizer, "Thyme 마감");
    expect((await texts(room)).join("\n")).not.toContain("마감했어요");
    expect((await readGroup(db, group.id))!.state).toBe("closed");
    expect((await say(room, member("다른"), "1번으로 확정")).outcome).not.toBe("command");
    expect(await choiceJobs(group.id)).toEqual([]);
    const confirmed = await say(room, organizer, "1번으로 확정");
    expect(confirmed.outcome).toBe("command");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, group.id))!).toMatchObject({ chosen_position: 1, event_id: null, state: "booked" });
  });

  it("posts the options with group-scheduling's numbers at the close and when the host or the organizer asks for more, with no names", async () => {
    const organizer = member("옵션");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 6 }));
    const members = [await googleMember(token, PEOPLE[3]!), await googleMember(token, PEOPLE[0]!), await googleMember(token, PEOPLE[1]!)];
    expect((await say(room, organizer, "Thyme 마감")).outcome).toBe("command");
    const options = await runClose(groupId);
    expect(options.length).toBeGreaterThan(3);
    const posted = (await texts(room)).at(-1)!;
    expect(posted.split("\n").slice(1, 4).map((line) => Number(line.split(")")[0]))).toEqual([1, 2, 3]);
    expect(posted).toMatch(/— (?:모두 가능|3명 중 \d명 가능)/);
    for (const person of members) {
      expect(posted).not.toContain(person.person.name);
      expect(posted).not.toContain(person.email);
    }
    // The host's own notice names who cannot make each, the room's never does.
    expect(posted).not.toMatch(/불가|can't/);
    // Who confirms is named by the organizer's KakaoTalk name (design 27).
    expect(posted.split("\n").at(-1)).toMatch(/^모임을 주선한 옵션님이 저를 멘션하고 '1번으로 확정'처럼 원하시는 일정을 알려주시면 그 일정으로 최종 결정할게요\./);

    // A binding from before the name was kept: the next options keep the earlier wording.
    await db`update app.kakaotalk_room_meetings set organizer_name_ciphertext = null where id = ${(await roomRow(room))!.id}`;
    // The host asks in their chat: the room gets the same new options, numbered on.
    const more = await moreGroupOptionsForTool(harness.toolDeps(), await harness.hostSays(host, "다른 시간 더 보여줘"), {});
    expect(more.options[0]).toMatch(/^4\. /);
    expect((await texts(room)).at(-1)).toMatch(/^'스터디' 일정 후보예요\.\n4\) /);
    expect((await texts(room)).at(-1)!.split("\n").at(-1)).toMatch(/^모임을 주선한 분이 저를 멘션하고 '4번으로 확정'처럼 원하시는 일정을 알려주시면 그 일정으로 최종 결정할게요\./);
    // The organizer asks in the room: the next ones go to the room and to the host.
    expect((await say(room, organizer, "Thyme 더")).outcome).toBe("command");
    if (options.length > 6) {
      expect((await texts(room)).at(-1)).toMatch(/^'스터디' 일정 후보예요\.\n7\) /);
      expect((await hostNotices(host.hostAccountId)).at(-1)).toMatch(/^7\. /);
    } else {
      expect((await texts(room)).at(-1)).toBe("더 보여 드릴 후보가 없어요.");
    }
  });

  it("puts none of the participants' or the host's private details in any line the room got", async () => {
    const organizer = member("비밀");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 5 }));
    const joined = [await googleMember(token, PEOPLE[3]!), await googleMember(token, PEOPLE[1]!)];
    // A member who can make only half an hour before the host's day: every option leaves them out.
    await paintMember(token, "칠한이름", [{ end: at(0, "08:30"), start: at(0, "08:00") }]);
    // The painted answer brings the done count to the number: the meeting closes (design 28).
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    const options = await runClose(groupId);
    expect(options.slice(0, 3).every((option) => option.missing.includes("칠한이름"))).toBe(true);
    const all = (await texts(room)).join("\n");
    expect(all).toMatch(/— 3명 중 2명 가능/);
    const secrets = [
      host.email,
      "칠한이름",
      ...joined.flatMap((entry) => [entry.email, entry.person.name, entry.person.usualPlace]),
      ...joined.flatMap((entry) => Object.values(entry.person.calendars).flat().map((ev) => ev.title)),
    ];
    for (const secret of secrets) expect(all).not.toContain(secret);
  });
});

// ---------------------------------------------------------------------------
// 4.2: booking from the room

describe("booking from the room (task 4.2)", () => {
  async function closedMeeting(host?: Awaited<ReturnType<typeof linkedHost>>) {
    const organizer = member("확정자");
    const owner = host ?? (await linkedHost());
    await claimFor(organizer, owner.hostAccountId);
    const made = await roomMeeting(owner.hostAccountId, organizer, newRoom({ members: 4 }));
    await googleMember(made.token, PEOPLE[3]!);
    await googleMember(made.token, PEOPLE[0]!);
    const options = await runClose(made.groupId);
    expect(options.length).toBeGreaterThan(1);
    return { ...made, host: owner, options, organizer };
  }

  it("books the option the organizer picks in words, and nothing for anyone else's words, a question, or words before the close (design 18)", async () => {
    // Before the close, a number in words is an ordinary message: nothing to pick from yet.
    const early = member("이른확정");
    const host = await linkedHost();
    await claimFor(early, host.hostAccountId);
    const collecting = await roomMeeting(host.hostAccountId, early, newRoom({ members: 4 }));
    expect((await say(collecting.room, early, "1번으로 할게요")).outcome).not.toBe("command");
    expect((await readGroup(db, collecting.groupId))!.state).toBe("collecting");

    const { groupId, organizer, room } = await closedMeeting();
    const lines = (await texts(room)).length;
    // Someone else's words, and the organizer's question, book nothing and post nothing.
    expect((await say(room, member("다른사람"), "2번으로 할게요")).outcome).not.toBe("command");
    expect((await say(room, organizer, "2번 어때요?")).outcome).not.toBe("command");
    // An option with no deciding word and no name: 번 also counts times.
    expect((await say(room, organizer, "2번이요")).outcome).not.toBe("command");
    expect(await texts(room)).toHaveLength(lines);
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    // The organizer's choice in words books it, with no name and no exact command.
    const confirmed = await say(room, organizer, "그럼 2번으로 할게요!");
    expect(confirmed.outcome).toBe("command");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, groupId))!).toMatchObject({ chosen_position: 2, state: "booked" });

    // With the account's name and an ordinal, and a number that was not shown.
    const second = await closedMeeting();
    // A KakaoTalk mention in front, as a real room sent it (2026-12-09), is passed over.
    const mentioned = await say(second.room, second.organizer, "@티메 Thyme 9번으로 확정");
    expect(mentioned.outcome).toBe("command");
    expect((await texts(second.room)).at(-1)).toBe("9번 후보는 없어요. 올린 후보의 번호로 확정해 주세요.");
    const missing = await say(second.room, second.organizer, "Thyme 9번으로 해줘");
    expect(missing.outcome).toBe("command");
    expect((await texts(second.room)).at(-1)).toBe("9번 후보는 없어요. 올린 후보의 번호로 확정해 주세요.");
    const ordinal = await say(second.room, second.organizer, "Thyme 첫 번째로 확정해 주세요");
    expect(ordinal.outcome).toBe("command");
    expect(await runChoice(ordinal.receiptId)).toBe("completed");
    expect((await readGroup(db, second.groupId))!).toMatchObject({ chosen_position: 1, state: "booked" });

    // In a room the bot was stopped in, the organizer's pick in words books nothing and re-attaches the room, as any call of theirs does.
    const third = await closedMeeting();
    expect((await say(third.room, third.organizer, "Thyme 그만")).outcome).toBe("command");
    expect((await roomRow(third.room))!.detached).toBe(true);
    expect((await say(third.room, third.organizer, "Thyme 1번으로 할게요")).outcome).toBe("command");
    expect((await roomRow(third.room))!).toMatchObject({ detached: false, ended: false });
    expect((await readGroup(db, third.groupId))!.state).toBe("closed");
    // Then the option with the account's name alone books it.
    const named = await say(third.room, third.organizer, "Thyme 1번이요");
    expect(named.outcome).toBe("command");
    expect(await runChoice(named.receiptId)).toBe("completed");
    expect((await readGroup(db, third.groupId))!).toMatchObject({ chosen_position: 1, state: "booked" });
  });

  it("books the organizer's option as the host's choice, confirms once in the room, ends the binding and tells the host", async () => {
    const { groupId, host, options, organizer, room, token } = await closedMeeting();
    const confirmed = await say(room, organizer, "2번으로 확정");
    expect(confirmed.outcome).toBe("command");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    const group = (await readGroup(db, groupId))!;
    expect(group).toMatchObject({ chosen_position: 2, state: "booked" });
    expect(harness.google.createdEvents(host.email)).toHaveLength(1);
    expect((await roomRow(room))!.ended).toBe(true);
    const line = (await texts(room)).at(-1)!;
    expect(line).toMatch(/^🔔'스터디' 모임이 \d+월 \d+일\(.\) \d\d:\d\d–\d\d:\d\d로 정해졌어요\.(?: 장소: .+\.)?\n\n구글 캘린더로 답변하셨거나 이메일을 남긴 분께는 초대장을 보내드렸어요\. 초대장을 받지 않은 분은 아래 일정 파일을 열어 캘린더에 추가해 주세요: /);
    expect(line.endsWith(`${ORIGIN}/g/${token}/calendar`)).toBe(true);
    expect((await hostNotices(host.hostAccountId)).at(-1)).toMatch(/^The organizer confirmed "스터디" \([A-Z0-9]+\) in its KakaoTalk group: 2\. /);

    // The room links the calendar page (design 23): the meeting, Google Calendar's add page and the file.
    const meeting = (await bookedRoomMeeting(db, token))!;
    expect(meeting).toMatchObject({ purpose: "스터디", start: options[1]!.start });
    const google = new URL(googleCalendarAddUrl(meeting));
    expect(google.origin).toBe("https://calendar.google.com");
    expect(google.searchParams.get("text")).toBe("스터디");
    expect(await bookedRoomMeeting(db, "x".repeat(43))).toBeNull();

    // The calendar file holds the time and place, and no one's email.
    const file = await createGroupCalendarHandler(() => ({ db }))(new Request(`${ORIGIN}/g/${token}/calendar/ics`), { params: Promise.resolve({ token }) });
    expect(file.status).toBe(200);
    const ics = await file.text();
    expect(ics).toContain(`DTSTART:${options[1]!.start.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`);
    expect(ics).not.toMatch(/ORGANIZER|ATTENDEE|@example\.test/);

    // A repeated confirmation books nothing more and posts nothing.
    const lines = (await texts(room)).length;
    const again = await say(room, organizer, "2번으로 확정");
    expect(again.outcome).not.toBe("command");
    expect(await jobFor(db, ROOM_CHOICE_JOB, `choice:${again.receiptId}`)).toBeNull();
    expect(harness.google.createdEvents(host.email)).toHaveLength(1);
    expect(await texts(room)).toHaveLength(lines);
  });

  it("books nothing for a confirmation before the close, or for an option the room was not shown", async () => {
    const organizer = member("이른확정");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const made = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 4 }));
    await googleMember(made.token, PEOPLE[3]!);
    expect((await say(made.room, organizer, "1번으로 확정")).outcome).toBe("command");
    expect((await texts(made.room)).at(-1)).toBe("아직 후보가 없어요. 'Thyme 마감'을 보내면 지금 답한 사람들로 후보를 올릴게요.");
    expect((await readGroup(db, made.groupId))!.state).toBe("collecting");

    const closed = await closedMeeting();
    const stale = await say(closed.room, closed.organizer, "9번으로 확정");
    expect(stale.outcome).toBe("command");
    expect(await jobFor(db, ROOM_CHOICE_JOB, `choice:${stale.receiptId}`)).toBeNull();
    expect((await texts(closed.room)).at(-1)).toBe("9번 후보는 없어요. 올린 후보의 번호로 확정해 주세요.");
    expect((await readGroup(db, closed.groupId))!.state).toBe("closed");
  });

  it("books nothing when the option is now busy on the host's calendar, and tells the room with no reason", async () => {
    const { groupId, host, options, organizer, room } = await closedMeeting();
    const first = options[0]!;
    const urgent: FakeEvent = { end: { dateTime: first.end.toISOString() }, id: `ev${randomUUID().replaceAll("-", "")}`, start: { dateTime: first.start.toISOString() }, status: "confirmed", summary: "급한 미팅" };
    harness.google.setFixture(host.refreshToken!, harness.hostFixture(host, { events: { [host.email]: [...HOST_EVENTS.map((ev) => fakeEvent(ev, host.email)), urgent] } }));
    const confirmed = await say(room, organizer, "1번으로 확정");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect(harness.google.createdEvents(host.email)).toHaveLength(0);
    expect((await texts(room)).at(-1)).toBe("1번 시간은 이제 어려워요. 다른 번호로 확정해 주세요.");
    expect((await texts(room)).join("\n")).not.toContain("급한 미팅");
    expect((await roomRow(room))!.ended).toBe(false);
  });

  it("gives a host with no linked conversation the options and the confirmation only in the room", async () => {
    const host = await linkedHost();
    await db`
      update app.imessage_bindings set state = 'unlinked', ended_at = now(), sender_ciphertext = null, space_ciphertext = null, sender_name_ciphertext = null
      where host_account_id = ${host.hostAccountId} and state = 'active'
    `;
    const { groupId, room, organizer } = await closedMeeting(host);
    expect(await db`select 1 from app.imessage_outbox where host_account_id = ${host.hostAccountId} and dedupe_key = ${`group-close:${groupId}`}`).toHaveLength(0);
    expect((await texts(room)).at(-1)).toMatch(/^'스터디' 일정 후보예요\./);
    const confirmed = await say(room, organizer, "1번으로 확정");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, groupId))!.state).toBe("booked");
    expect((await texts(room)).at(-1)).toMatch(/^🔔'스터디' 모임이 /);
    expect(await hostNotices(host.hostAccountId)).toEqual([]);
  });

  it("ends the binding and confirms in the room when the host chooses in their own chat", async () => {
    const { groupId, host, room } = await closedMeeting();
    const choice = await chooseGroupOptionForTool(harness.toolDeps(() => closeDeps({ origin: ORIGIN })), await harness.hostSays(host, "1번으로 해줘"), { position: 1 });
    expect(choice).toMatchObject({ booked: true });
    expect((await readGroup(db, groupId))!.state).toBe("booked");
    expect((await roomRow(room))!.ended).toBe(true);
    expect((await texts(room)).at(-1)).toMatch(/^🔔'스터디' 모임이 /);
  });
});

// The room ID's keyed hash, as kakaotalk_groups and the outbox keep it.
function channelSpace(roomId: string) {
  return channelHash(testTokenKey, "kakaotalk", "space", roomId);
}

// ---------------------------------------------------------------------------
// The security review of the branch: the switch, the claim's confirmation,
// repeated /kickout, rooms that could stay blocked, limits on lines, and the
// low findings.

// A room meeting closed with two Google members and its options found.
async function closedRoomMeeting(host?: Awaited<ReturnType<typeof linkedHost>>) {
  const organizer = member("검토주최");
  const owner = host ?? (await linkedHost());
  await claimFor(organizer, owner.hostAccountId);
  const made = await roomMeeting(owner.hostAccountId, organizer, newRoom({ members: 4 }));
  await googleMember(made.token, PEOPLE[3]!);
  await googleMember(made.token, PEOPLE[0]!);
  const options = await runClose(made.groupId);
  expect(options.length).toBeGreaterThan(1);
  return { ...made, host: owner, options, organizer };
}

async function choiceJobs(groupMeetingId: string) {
  return db<{ dedupe_key: string; payload: Record<string, unknown> }[]>`
    select dedupe_key, payload from app.jobs where kind = ${ROOM_CHOICE_JOB} and payload ->> 'groupMeetingId' = ${groupMeetingId} order by created_at
  `;
}

async function roomRows(room: Room) {
  return db<{ kind: string; state: string; failure_category: string | null; dedupe_key: string }[]>`
    select kind, state, failure_category, dedupe_key from app.imessage_outbox where recipient_hash = ${channelSpace(room.roomId)} order by created_at, id
  `;
}

describe("the room meetings switch (review 0)", () => {
  const off: RoomCommandDependencies = { ...rooms, enabled: false };

  it("handles no command and keeps no call's facts while room meetings are off, as before the change", async () => {
    const organizer = member("꺼짐");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 4 }));
    const progress = () => db`select 1 from app.jobs where kind = ${ROOM_PROGRESS_JOB} and payload ->> 'groupMeetingId' = ${groupId}`;
    process.env.KAKAOTALK_ROOM_MEETINGS = "0";
    try {
      // A member done schedules no done count for the room.
      await googleMember(token, PEOPLE[3]!);
      expect(await progress()).toHaveLength(0);
      const lines = (await texts(room)).length;
      for (const text of ["Thyme 그만", "Thyme 취소", "/kickout", "1번으로 확정"]) {
        const said = await say(room, organizer, text, off);
        expect(said.outcome).not.toBe("command");
        if (said.turn) await im.endTurn(said.turn.inputId, "모델 답");
      }
      expect((await roomRow(room))!).toMatchObject({ detached: false, ended: false });
      expect((await readGroup(db, groupId))!.state).toBe("collecting");
      // A call goes to the group conversation with no facts kept, and no tool acts.
      const said = await say(room, organizer, `Thyme, ${WEEK} 1시간 잡아줘`, off);
      expect(said.outcome).toBe("forwarded");
      expect(await db`select 1 from app.kakaotalk_group_messages where receipt_id = ${said.receiptId}`).toHaveLength(0);
      expect(await startGroupMeetingForTool(toolDeps({ enabled: false }), said.turn!.call, {})).toMatchObject({ outcome: "unavailable", started: false });
      await im.endTurn(said.turn!.inputId, "모델 답");
      // The last member done, and the meeting's close: nothing about them is posted to the room.
      await googleMember(token, PEOPLE[0]!);
      expect((await runClose(groupId)).length).toBeGreaterThan(0);
      expect(await texts(room)).toHaveLength(lines);
      // A room the account left stays left, however long after the leave a member writes.
      await db`update app.kakaotalk_groups set left_at = now() - interval '2 minutes' where room_hash = ${channelSpace(room.roomId)}`;
      expect((await say(room, member("나중"), "Thyme, 다시 왔어?", off)).outcome).toBe("ignored");
      expect(await db`select 1 from app.imessage_outbox where recipient_hash = ${channelSpace(room.roomId)} and kind = 'leave_room'`).toHaveLength(0);
    } finally {
      process.env.KAKAOTALK_ROOM_MEETINGS = "1";
    }
  });

  it("keeps the call's facts while its turn runs, drops them once its reply is sent, and handles the commands while they are on", async () => {
    const organizer = member("주최켜짐");
    const { room } = await roomMeeting(await claimedReadyHost(organizer), organizer);
    const facts = (receiptId: string) => db`select 1 from app.kakaotalk_group_messages where receipt_id = ${receiptId}`;
    let during = -1;
    let switchedOff: unknown = null;
    const called = await callAccount(room, member("켜짐"), "Thyme, 안녕", async (turn) => {
      const [input] = await db<{ client_input_id: string }[]>`select client_input_id from app.conversation_inputs where id = ${turn.inputId}`;
      during = (await facts(input!.client_input_id)).length;
      // The tool itself reads the switch, even for a call whose facts were kept.
      switchedOff = await startGroupMeetingForTool(toolDeps({ enabled: false }), turn.call, {});
    });
    expect(during).toBe(1);
    expect(switchedOff).toMatchObject({ outcome: "unavailable", started: false });
    expect(called.replyState).toBe("queued");
    expect(await facts(called.receiptId)).toHaveLength(0);
    expect((await say(room, member("누구"), "Thyme 그만")).outcome).toBe("command");
    // A call that starts a meeting before the model keeps its facts only until its job is done.
    const started = await say(newRoom(), member("새방"), `Thyme, ${day(1)} 안녕`);
    expect(started.started).toMatchObject({ outcome: "created" });
    expect(await facts(started.receiptId)).toHaveLength(0);
  });
});

describe("a claim and the caller's confirmation (review H1)", () => {
  async function claimedStart(caller: Member, claimer: string) {
    const room = newRoom();
    const { token } = await oldStart(room, caller, "스터디");
    expect(await claimRoomStart(roomDeps, token, claimer)).toMatchObject({ outcome: "claimed" });
    return room;
  }

  it("makes the claimer the host of that one start and records no identity, so the next call opens a meeting with no host", async () => {
    const caller = member("확인전");
    const { hostAccountId } = await hostWithUser(db);
    await makeHostReady(db, hostAccountId, { displayName: "확인전" });
    const room = await claimedStart(caller, hostAccountId);
    expect((await roomRow(room))!.group_meeting_id).not.toBeNull();
    expect(await identityOf(caller)).toBeNull();
    // The claimed line names a Google account, and asks the caller to confirm or cancel.
    const claimedLines = await texts(room);
    expect(claimedLines.at(-4)).toMatch(/^주최자가 정해졌어요\((?:구글 계정 이름: [^)]+|이름이 없는 구글 계정)\)\. 확인전님, 이 구글 계정이 본인 것이면 'Thyme 맞아'를, 아니면 'Thyme 취소'를 보내 주세요\.$/);
    expect(claimedLines.at(-3)).toMatch(/^안녕하세요, Thyme이에요\. /);
    const next = newRoom();
    expect((await callAccount(next, caller, `Thyme, ${WEEK} 1시간 잡아줘`, start())).tool).toMatchObject({ outcome: "created" });
    expect((await readGroup(db, (await roomRow(next))!.group_meeting_id!))!.host_account_id).toBeNull();
  });

  it("records the claimed identity at the organizer's 맞아, and the next call opens a meeting at once", async () => {
    const caller = member("확인함");
    const { hostAccountId } = await hostWithUser(db);
    await makeHostReady(db, hostAccountId, { displayName: "확인함" });
    const room = await claimedStart(caller, hostAccountId);
    expect((await say(room, caller, "Thyme 맞아")).outcome).toBe("command");
    expect(await identityOf(caller)).toEqual({ host_account_id: hostAccountId, kind: "claimed" });
    expect((await texts(room)).at(-1)).toBe("확인했어요. 다음부터 이 방이나 다른 방에서 부르면 링크 없이 이 주최자 계정으로 모임을 열어요.");
    const next = newRoom();
    expect((await callAccount(next, caller, `Thyme, ${WEEK} 1시간 잡아줘`, start())).tool).toMatchObject({ outcome: "created" });
    expect((await readGroup(db, (await roomRow(next))!.group_meeting_id!))!.host_account_id).toBe(hostAccountId);
  });

  it("does nothing at anyone else's 맞아, a copied name included", async () => {
    const caller = member("본인");
    const { hostAccountId } = await hostWithUser(db);
    await makeHostReady(db, hostAccountId);
    const room = await claimedStart(caller, hostAccountId);
    const lines = (await texts(room)).length;
    const said = await say(room, { ...member("x"), name: caller.name }, "Thyme 맞아");
    expect(said.outcome).not.toBe("command");
    if (said.turn) await im.endTurn(said.turn.inputId, "모델 답");
    expect(await identityOf(caller)).toBeNull();
    expect(await texts(room)).toHaveLength(lines);
  });

  it("records nothing at 맞아 when the claiming account has a linked identity of its own", async () => {
    const caller = member("남의계정");
    const hostAccountId = await kakaotalkHost(member("계정주인"));
    const room = await claimedStart(caller, hostAccountId);
    expect((await say(room, caller, "Thyme 맞아")).outcome).toBe("command");
    expect(await identityOf(caller)).toBeNull();
    expect((await texts(room)).at(-1)).toBe("확인했어요.");
  });
});

describe("repeated /kickout and an invitation back (review M1)", () => {
  // The organizer's call between a /kickout and the leave re-attached the meeting
  // to a room the account then left (#706): it stays detached, and the leave
  // detaches whatever is still bound.
  it("re-attaches nothing in a room the account is leaving, and the leave detaches the room's meeting", async () => {
    const organizer = member("나가는중");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { room } = await roomMeeting(host.hostAccountId, organizer);
    expect((await say(room, member("내보냄"), "/kickout")).outcome).toBe("command");
    const before = (await texts(room)).length;
    expect((await say(room, organizer, "Thyme 어떻게 됐어?")).outcome).toBe("command");
    expect((await roomRow(room))!).toMatchObject({ detached: true, ended: false });
    expect(await texts(room)).toHaveLength(before);

    // A binding the leave finds still attached is detached when the leave is done.
    await db`
      update app.kakaotalk_room_meetings set detached_at = null
      where group_id = (select id from app.kakaotalk_groups where room_hash = ${channelSpace(room.roomId)})
    `;
    const [leave] = await db<{ id: string }[]>`select id from app.imessage_outbox where recipient_hash = ${channelSpace(room.roomId)} and kind = 'leave_room'`;
    const token = randomUUID();
    await db`
      update app.imessage_outbox set state = 'dispatching', dispatched_at = now(), lease_token_hash = ${leaseTokenHash(token)},
             lease_expires_at = now() + interval '2 minutes'
      where id = ${leave!.id}
    `;
    expect(await reportKakaoTalkResult(db, leave!.id, token, "accepted")).toMatchObject({ accepted: true });
    expect((await roomRow(room))!).toMatchObject({ detached: true, ended: false });

    // Invited back: the organizer's call re-attaches the meeting the leave detached.
    await db`update app.kakaotalk_groups set left_at = now() - interval '2 minutes' where room_hash = ${channelSpace(room.roomId)}`;
    const quiet = (await texts(room)).length;
    expect((await say(room, organizer, "Thyme 어떻게 됐어?")).outcome).toBe("command");
    expect((await roomRow(room))!).toMatchObject({ detached: false, ended: false });
    expect(await texts(room)).toHaveLength(quiet + 1);
  });

  it("queues one goodbye and one leave for two quick /kickouts", async () => {
    const room = newRoom();
    await callAccount(room, member("말함"), "Thyme, 안녕");
    expect((await say(room, member("하나"), "/kickout")).outcome).toBe("command");
    expect((await say(room, member("둘"), "/kickout")).outcome).toBe("command");
    const rows = await roomRows(room);
    expect(rows.filter((row) => row.kind === "leave_room")).toHaveLength(1);
    expect(rows.filter((row) => row.dedupe_key.startsWith("group-room:kickout:"))).toHaveLength(1);
  });

  it("clears the room's queue and marks it left when the leave is done, and answers it again once invited back", async () => {
    const organizer = member("다시");
    const hostAccountId = await claimedReadyHost(organizer);
    const { room } = await roomMeeting(hostAccountId, organizer);
    expect((await say(room, member("내보냄"), "/kickout")).outcome).toBe("command");
    const [leave] = await db<{ id: string }[]>`select id from app.imessage_outbox where recipient_hash = ${channelSpace(room.roomId)} and kind = 'leave_room'`;
    const token = randomUUID();
    await db`
      update app.imessage_outbox set state = 'dispatching', dispatched_at = now(), lease_token_hash = ${leaseTokenHash(token)},
             lease_expires_at = now() + interval '2 minutes'
      where id = ${leave!.id}
    `;
    expect(await reportKakaoTalkResult(db, leave!.id, token, "accepted")).toMatchObject({ accepted: true, state: "accepted" });
    // Nothing of the room still waits, its sealed values gone, and the group is left.
    const open = await db<{ state: string; failure_category: string | null; sealed: boolean }[]>`
      select state, failure_category, text_ciphertext is not null or recipient_ciphertext is not null as sealed
      from app.imessage_outbox where recipient_hash = ${channelSpace(room.roomId)} and kind <> 'leave_room'
    `;
    expect(open.filter((row) => row.state === "queued" || row.state === "waiting")).toEqual([]);
    expect(open.some((row) => row.failure_category === "room_left" && !row.sealed)).toBe(true);
    const [left] = await db<{ left: boolean }[]>`select left_at is not null as left from app.kakaotalk_groups where room_hash = ${channelSpace(room.roomId)}`;
    expect(left!.left).toBe(true);

    // A message posted within a minute of the leave reads as one from before it, delivered late: nothing is recorded.
    expect((await say(room, member("늦게옴"), "Thyme, 아직 있어?")).outcome).toBe("ignored");
    // Invited back: a member's call well after the leave is answered again, and a new /kickout queues a new leave.
    await db`update app.kakaotalk_groups set left_at = now() - interval '2 minutes' where room_hash = ${channelSpace(room.roomId)}`;
    const back = await say(room, member("초대함"), "Thyme, 다시 왔어?");
    expect(back.outcome).toBe("forwarded");
    await im.endTurn(back.turn!.inputId, "모델 답");
    expect((await say(room, member("또"), "/kickout")).outcome).toBe("command");
    expect((await roomRows(room)).filter((row) => row.kind === "leave_room" && row.state === "queued")).toHaveLength(1);
  });

  it("tells a claimer still setting up that the room's start ended when the account was asked to leave (L8)", async () => {
    const host = await linkedHost();
    await db`update app.host_settings set settings = settings - 'bookingCalendar' where host_account_id = ${host.hostAccountId}`;
    const room = newRoom();
    const { token } = await oldStart(room, member("대기호출"), "스터디");
    expect(await claimRoomStart(roomDeps, token, host.hostAccountId)).toMatchObject({ created: false, outcome: "claimed" });
    expect((await say(room, member("내보냄"), "/kickout")).outcome).toBe("command");
    expect(await roomRow(room)).toBeNull();
    expect((await hostNotices(host.hostAccountId)).at(-1)).toBe('I was asked to leave the KakaoTalk group that asked you to host "스터디", so that meeting will not start. Nothing else changed.');
  });
});

describe("rooms that could stay blocked (review M2)", () => {
  it("frees a room whose meeting's range passed unbooked, detached by /kickout or not", async () => {
    const organizer = member("지난주");
    const hostAccountId = await claimedReadyHost(organizer);
    const { groupId, room } = await roomMeeting(hostAccountId, organizer);
    expect((await say(room, member("내보냄"), "/kickout")).outcome).toBe("command");
    // The account left and was invited back: a room it is still leaving starts nothing (design 13).
    const [leave] = await db<{ id: string }[]>`select id from app.imessage_outbox where recipient_hash = ${channelSpace(room.roomId)} and kind = 'leave_room'`;
    const token = randomUUID();
    await db`
      update app.imessage_outbox set state = 'dispatching', dispatched_at = now(), lease_token_hash = ${leaseTokenHash(token)},
             lease_expires_at = now() + interval '2 minutes'
      where id = ${leave!.id}
    `;
    expect(await reportKakaoTalkResult(db, leave!.id, token, "accepted")).toMatchObject({ accepted: true });
    await db`update app.kakaotalk_groups set left_at = now() - interval '2 minutes' where room_hash = ${channelSpace(room.roomId)}`;
    await db`update app.group_meetings set range_start = current_date - 5, range_end = current_date - 2 where id = ${groupId}`;
    const called = await callAccount(room, member("새호출"), `Thyme, ${WEEK} 1시간 잡아줘`, start());
    expect(called.tool).toMatchObject({ outcome: "created" });
    const [old] = await db<{ ended: boolean }[]>`select ended_at is not null as ended from app.kakaotalk_room_meetings where group_meeting_id = ${groupId}`;
    expect(old!.ended).toBe(true);
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
  });

  it("lets the organizer settle a choice stuck past its write by confirming it again", async () => {
    const { groupId, host, organizer, room } = await closedRoomMeeting();
    const group = (await readGroup(db, groupId))!;
    await db`
      update app.group_meetings set state = 'booking', chosen_position = 1, calendar_id = ${host.email}, event_id = ${groupEventId(group)},
             choice_attempt = gen_random_uuid(), choice_started_at = now() - interval '10 minutes'
      where id = ${groupId}
    `;
    const confirmed = await say(room, organizer, "1번으로 확정");
    expect(confirmed.outcome).toBe("command");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, groupId))!.state).toBe("booked");
    expect((await texts(room)).at(-1)).toMatch(/^🔔'스터디' 모임이 /);
  });

  it("lets the organizer cancel a choice stuck past its write once the calendar shows no event", async () => {
    const { groupId, host, organizer, room } = await closedRoomMeeting();
    const group = (await readGroup(db, groupId))!;
    await db`
      update app.group_meetings set state = 'booking', chosen_position = 1, calendar_id = ${host.email}, event_id = ${groupEventId(group)},
             choice_attempt = gen_random_uuid(), choice_started_at = now() - interval '10 minutes'
      where id = ${groupId}
    `;
    const cancelled = await say(room, organizer, "Thyme 취소");
    expect(cancelled.outcome).toBe("command");
    expect((await choiceJobs(groupId)).map((job) => job.payload.mode)).toEqual(["cancel"]);
    expect(await runChoice(cancelled.receiptId)).toBe("completed");
    expect((await readGroup(db, groupId))!.state).toBe("cancelled");
    expect(harness.google.createdEvents(host.email)).toHaveLength(0);
    expect((await texts(room)).at(-1)).toBe("'스터디' 모임을 취소했어요. 링크는 닫혔고 아무것도 예약하지 않았어요.");

    // A choice still in flight is not cancelled.
    const fresh = await closedRoomMeeting();
    const freshGroup = (await readGroup(db, fresh.groupId))!;
    await db`
      update app.group_meetings set state = 'booking', chosen_position = 1, calendar_id = ${fresh.host.email}, event_id = ${groupEventId(freshGroup)},
             choice_attempt = gen_random_uuid(), choice_started_at = now()
      where id = ${fresh.groupId}
    `;
    expect((await say(fresh.room, fresh.organizer, "Thyme 취소")).outcome).toBe("command");
    expect(await choiceJobs(fresh.groupId)).toEqual([]);
    expect((await texts(fresh.room)).at(-1)).toBe("확정하는 중이에요. 정해지면 이 방에 올릴게요.");
  });
});

describe("limits on the room's lines (review M3)", () => {
  it("posts at most a few refusal lines a room in ten minutes, and still replaces the model's reply", async () => {
    const room = newRoom();
    await callAccount(room, member("기다림"), `Thyme, ${WEEK} 1시간 잡아줘`, start());
    const pester = member("재촉");
    const base = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(base);
      const results = [];
      for (let index = 0; index <= ROOM_LIMITED_LINES; index += 1) results.push(await callAccount(room, pester, `Thyme, ${WEEK} 2시간 잡아줘`, start()));
      expect(results.map((result) => result.replyState)).toEqual(Array(ROOM_LIMITED_LINES + 1).fill("replaced"));
      const reposts = (await roomRows(room)).filter((row) => row.dedupe_key.includes(":bound:"));
      expect(reposts.map((row) => row.state)).toEqual([...Array(ROOM_LIMITED_LINES).fill("queued"), "suppressed"]);
      vi.setSystemTime(base + (ROOM_LIMITED_MINUTES + 1) * 60_000);
      await callAccount(room, pester, `Thyme, ${WEEK} 2시간 잡아줘`, start());
      expect((await roomRows(room)).filter((row) => row.dedupe_key.includes(":bound:")).at(-1)!.state).toBe("queued");
    } finally {
      vi.useRealTimers();
    }
    // The introduction itself carries a result and is never limited.
    expect((await roomRows(room)).filter((row) => /:introduction:\d$/.test(row.dedupe_key)).map((row) => row.state)).toEqual(["queued", "queued", "queued"]);
  });

  it("tells the host of a stop at most once an hour for one binding", async () => {
    const organizer = member("멈춤반복");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { room } = await roomMeeting(host.hostAccountId, organizer);
    const stops = async () => (await hostNotices(host.hostAccountId)).filter((text) => text?.includes("asked me to stop posting there")).length;
    const base = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(base);
      expect((await say(room, member("싫음"), "Thyme 그만")).outcome).toBe("command");
      expect((await say(room, organizer, "Thyme 다시")).outcome).toBe("command");
      expect((await say(room, member("싫음"), "Thyme 그만")).outcome).toBe("command");
      expect(await stops()).toBe(1);
      vi.setSystemTime(base + (DETACH_NOTICE_MINUTES + 1) * 60_000);
      expect((await say(room, organizer, "Thyme 다시")).outcome).toBe("command");
      expect((await say(room, member("싫음"), "Thyme 그만")).outcome).toBe("command");
      expect(await stops()).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("queues no second choice while one is in flight", async () => {
    const { groupId, organizer, room } = await closedRoomMeeting();
    expect((await say(room, organizer, "1번으로 확정")).outcome).toBe("command");
    expect((await say(room, organizer, "2번으로 확정")).outcome).toBe("command");
    expect(await choiceJobs(groupId)).toHaveLength(1);
    expect((await texts(room)).at(-1)).toBe("확정하는 중이에요. 정해지면 이 방에 올릴게요.");
  });
});

describe("the review's low findings", () => {
  it("posts no link after a start in the same turn (L1)", async () => {
    const organizer = member("한턴");
    const { room } = await roomMeeting(await claimedReadyHost(organizer), organizer);
    const before = (await texts(room)).length;
    const results: unknown[] = [];
    // The organizer's change before anyone answered starts the new meeting in this turn.
    await callAccount(room, organizer, "Thyme, 2시간", async (turn) => {
      results.push(await startGroupMeetingForTool(toolDeps(), turn.call, { durationMinutes: 120 }));
      results.push(await groupMeetingLinkForTool({ ...roomDeps, enabled: true }, turn.call));
    });
    expect(results).toMatchObject([{ outcome: "replaced" }, { posted: false }]);
    // The replacement's introduction, in its three messages, and no link line.
    expect(await texts(room)).toHaveLength(before + 3);
  });

  it("starts a meeting from a message that only gives terms in a room with none, and in a room with one changes only its organizer's own (L2)", async () => {
    const room = newRoom();
    const caller = member("시간만");
    const termsOnly = await callAccount(room, caller, `Thyme, ${day(2)} 2시간`);
    expect(termsOnly.tool).toMatchObject({ outcome: "created" });
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!).toMatchObject({ duration_minutes: 120, range_end: day(2), range_start: day(2) });
    // Another member's terms do not change someone else's meeting.
    expect((await callAccount(room, member("남이"), `Thyme, ${day(3)}`, start())).tool).toMatchObject({ outcome: "not_asked" });
    expect((await callAccount(room, caller, `Thyme, ${day(3)}`, start())).tool).toMatchObject({ outcome: "replaced" });
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!).toMatchObject({ duration_minutes: 120, range_end: day(3), range_start: day(3) });
  });

  it("refuses a purpose with a phone or account number, and keeps one cut and without quotes (L3)", async () => {
    const withPurpose = (purpose: string) => callStartDeps({ callExtractor: () => async (message) => ({ ...readCall(message), purpose }) });
    const refused = newRoom();
    expect((await say(refused, member("번호"), `Thyme, ${WEEK} 1시간 잡아줘`, rooms, withPurpose("회비 입금 110-123-456789"))).started).toMatchObject({
      outcome: "invalid_terms",
    });
    expect(await roomRow(refused)).toBeNull();
    const kept = newRoom();
    await say(kept, member("따옴표"), `Thyme, ${WEEK} 1시간 잡아줘`, rooms, withPurpose(`'${"가".repeat(50)}"`));
    const [row] = await db<{ purpose: string }[]>`
      select m.purpose from app.kakaotalk_room_meetings r join app.kakaotalk_groups g on g.id = r.group_id
      join app.group_meetings m on m.id = r.group_meeting_id
      where g.room_hash = ${channelSpace(kept.roomId)}
    `;
    expect(row!.purpose).toBe(`${"가".repeat(39)}…`);
  });

  it("gives the model the cleaned place of each option (L4)", async () => {
    const { groupId, organizer, room } = await closedRoomMeeting();
    await db`update app.group_meeting_options set place = ${"'정문' 010-1234-5678"} where group_meeting_id = ${groupId} and position = 1`;
    let status: { meeting?: { options: { number: number; place: string }[] } } = {};
    await callAccount(room, organizer, "Thyme, 후보 뭐였지?", async (turn) => {
      status = (await groupMeetingStatusForTool({ db, enabled: true, tokenKeys: [testTokenKey] }, turn.call)) as typeof status;
    });
    expect(status.meeting!.options.find((option) => option.number === 1)!.place).toBe("장소 미정");
  });

  it("posts nothing from the choice job into a room no longer bound, or for a meeting no longer closed (L5)", async () => {
    const detached = await closedRoomMeeting();
    const first = await say(detached.room, detached.organizer, "1번으로 확정");
    expect((await say(detached.room, member("멈춤"), "Thyme 그만")).outcome).toBe("command");
    const option = detached.options[0]!;
    const urgent: FakeEvent = { end: { dateTime: option.end.toISOString() }, id: `ev${randomUUID().replaceAll("-", "")}`, start: { dateTime: option.start.toISOString() }, status: "confirmed", summary: "급한 미팅" };
    harness.google.setFixture(detached.host.refreshToken!, harness.hostFixture(detached.host, { events: { [detached.host.email]: [...HOST_EVENTS.map((ev) => fakeEvent(ev, detached.host.email)), urgent] } }));
    const lines = (await texts(detached.room)).length;
    expect(await runChoice(first.receiptId)).toBe("completed");
    expect(await texts(detached.room)).toHaveLength(lines);

    const cancelled = await closedRoomMeeting();
    const confirmed = await say(cancelled.room, cancelled.organizer, "1번으로 확정");
    expect((await say(cancelled.room, cancelled.organizer, "Thyme 취소")).outcome).toBe("command");
    const after = (await texts(cancelled.room)).length;
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect(await texts(cancelled.room)).toHaveLength(after);
    expect((await readGroup(db, cancelled.groupId))!.state).toBe("cancelled");
  });

  it("takes the room's row before the meeting's everywhere, so a lapse and the organizer's cancel do not deadlock (L6)", async () => {
    const { groupId, organizer, room } = await closedRoomMeeting();
    // Everyone who answered leaves, so the lapse job ends the meeting.
    await db`update app.requests set state = 'withdrawn', closed_at = now() where group_meeting_id = ${groupId} and state <> 'draft'`;
    await db`insert into app.jobs (kind, payload, dedupe_key, producer_environment) values (${GROUP_LAPSE_JOB}, ${db.json({ groupId })}, ${`test-lapse:${groupId}`}, 'local')`;
    const held = await holdLock(db, (tx) => tx`select 1 from app.group_meetings where id = ${groupId} for update`);
    const lapse = () => runOne(GROUP_LAPSE_JOB, `test-lapse:${groupId}`, createGroupLapseHandler(() => closeDeps({ origin: ORIGIN })));
    const [lapsed, cancelled] = await inOrder(db, held, lapse, () => say(room, organizer, "Thyme 취소"));
    expect(lapsed).toBe("completed");
    expect(cancelled.outcome).not.toBeUndefined();
    expect((await readGroup(db, groupId))!.state).toBe("cancelled");
    expect((await roomRow(room))!.ended).toBe(true);
  });

  it("never offers a joining host's usual place in the room, nor names a participant who joined from their own chat (L7)", async () => {
    const organizer = member("합류방");
    // A host with no place of their own, so a participant's usual place is all an in-person option could use.
    const host = await linkedHost(HOST_EVENTS, { location: { kind: "decide_per_meeting" } });
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room } = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 4 }));
    const joiner = await linkedHost(HOST_EVENTS, { displayName: "합류한호스트" });
    const link = `${ORIGIN}/g/${openGroupToken([testTokenKey], (await readGroup(db, groupId))!)}`;
    const first = await joinGroupForTool(harness.toolDeps(), await harness.hostSays(joiner, link), { commitments: [], link, usualPlace: "잠실 롯데월드타워" });
    if (!("queued" in first)) throw new Error(JSON.stringify(first));
    expect(await joinGroupForTool(harness.toolDeps(), await harness.hostSays(joiner, "응"), { commitments: [], confirm: first.fingerprint, link, usualPlace: "잠실 롯데월드타워" })).toMatchObject({ joined: true });
    expect((await say(room, organizer, "Thyme 마감")).outcome).toBe("command");
    await runClose(groupId);
    const all = (await texts(room)).join("\n");
    expect(all).toMatch(/후보예요/);
    expect(all).not.toContain("잠실 롯데월드타워");
    expect(all).not.toContain(joiner.email);
    const [name] = await db<{ name: string }[]>`select requester_name as name from app.requests where group_meeting_id = ${groupId} and requester_name = '합류한호스트'`;
    expect(name).toBeDefined();
    expect(all).not.toContain("합류한호스트");
  });

  it("serves the calendar file with only Google's own Meet link (L9)", async () => {
    const { groupId, organizer, room, token } = await closedRoomMeeting();
    const confirmed = await say(room, organizer, "1번으로 확정");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    await db`update app.group_meeting_options set mode = 'online', place = null where group_meeting_id = ${groupId} and position = 1`;
    await db`update app.group_meetings set event_evidence = jsonb_set(coalesce(event_evidence, '{}'), '{joinUrl}', '"https://evil.example/meet"') where id = ${groupId}`;
    const file = await createGroupCalendarHandler(() => ({ db }))(new Request(`${ORIGIN}/g/${token}/calendar`), { params: Promise.resolve({ token }) });
    expect(await file.text()).not.toContain("evil");
  });

  it("books nothing for a confirmation on a closed meeting from anyone but its organizer", async () => {
    const { groupId, room } = await closedRoomMeeting();
    const said = await say(room, member("남"), "1번으로 확정");
    expect(said.outcome).not.toBe("command");
    expect(await choiceJobs(groupId)).toEqual([]);
    expect((await readGroup(db, groupId))!.state).toBe("closed");
  });
});

// ---------------------------------------------------------------------------
// Design 12: a meeting with no host

describe("a meeting with no host (design 12)", () => {
  it("opens for a caller with no account, closes on the answers alone and books no event at the organizer's confirmation", async () => {
    const organizer = member("주최없음");
    const room = newRoom({ members: 5 });
    expect((await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start())).tool).toMatchObject({ outcome: "created" });
    const row = (await roomRow(room))!;
    const group = (await readGroup(db, row.group_meeting_id!))!;
    expect(group).toMatchObject({ host_account_id: null, organizer_hash: organizer.hash, participant_limit: 4 });
    const token = openGroupToken([testTokenKey], group);
    const joined = await googleMember(token, PEOPLE[3]!);
    await paintMember(token, "칠한사람");
    // Design 20: one painted member leaves an address for the invitation, and
    // another types the Google member's address, which takes no second one.
    await paintMember(token, "메일남김", EVENINGS, typedMember);
    await paintMember(token, "같은주소", EVENINGS, joined.email.toUpperCase());
    // A participant of a meeting with no host has no host, and gets no creation email.
    const [request] = await db<{ host_account_id: string | null }[]>`select host_account_id from app.requests where id = ${joined.requestId}`;
    expect(request!.host_account_id).toBeNull();
    expect(await db`select 1 from app.email_deliveries where request_id = ${joined.requestId}`).toHaveLength(0);

    // The fourth answer closed it (design 28).
    expect((await readGroup(db, group.id))!.state).toBe("closed");
    const options = await runClose(group.id);
    expect(options.length).toBeGreaterThan(0);
    for (const option of options) {
      expect(option).toMatchObject({ mode: "unplaced", place: null });
      const local = new Date(option.start.getTime() + 9 * 3_600_000);
      expect(local.getUTCHours()).toBeGreaterThanOrEqual(8);
      expect(local.getUTCMinutes() % 30).toBe(0);
    }
    const posted = (await texts(room)).at(-1)!;
    expect(posted).toMatch(/^'스터디' 일정 후보예요\.\n1\) \d+월 \d+일\(.\) \d\d:\d\d–\d\d:\d\d/);
    // No place after the time: the " · " parts are the reason's (design 24).
    expect(posted).not.toMatch(/\d · /);
    expect(posted).not.toContain("칠한사람");
    expect(posted).not.toContain("메일남김");
    // Nobody else hears of it: no host message of the close, and no email before the confirmation.
    expect(await invitationsOf(group.id)).toHaveLength(0);
    expect(await db`select 1 from app.imessage_outbox where dedupe_key = ${`group-close:${group.id}`}`).toHaveLength(0);

    const confirmed = await say(room, organizer, "1번으로 확정");
    expect(confirmed.outcome).toBe("command");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, group.id))!).toMatchObject({ calendar_id: null, chosen_position: 1, event_id: null, state: "booked" });
    const closed = await db<{ state: string }[]>`select state from app.requests where group_meeting_id = ${group.id} and closed_at is not null`;
    expect(closed.map((entry) => entry.state)).toEqual(["booked", "booked", "booked", "booked"]);
    const first = options[0]!;
    expect((await texts(room)).at(-1)).toBe(
      `🔔'스터디' 모임이 ${roomTimeText(first.start, first.end, "Asia/Seoul")}로 정해졌어요.\n\n구글 캘린더로 답변하셨거나 이메일을 남긴 분께는 초대장을 보내드렸어요. 초대장을 받지 않은 분은 아래 일정 파일을 열어 캘린더에 추가해 주세요: ${ORIGIN}/g/${token}/calendar`,
    );

    // Design 20: one invitation per address among the done members, the
    // Google one's on the Google participation, none for the painted member
    // with no email, each with only its own recipient's data.
    const painted = await db<{ id: string; requester_name: string }[]>`
      select id, requester_name from app.requests where group_meeting_id = ${group.id} and edit_token_hash is not null
    `;
    const paintedId = (name: string) => painted.find((row) => row.requester_name === name)!.id;
    const invitations = await invitationsOf(group.id);
    expect(invitations.map((entry) => [entry.kind, entry.recipients, entry.request_id, entry.language]).sort()).toEqual(
      [
        ["group_invitation", [joined.email], joined.requestId, "ko"],
        ["group_invitation", [typedMember], paintedId("메일남김"), "ko"],
      ].sort(),
    );
    expect(invitations.some((entry) => entry.request_id === paintedId("칠한사람") || entry.request_id === paintedId("같은주소"))).toBe(false);
    for (const entry of invitations) {
      const recipient = entry.recipients[0]!;
      expect(entry.sender).toMatch(/^Find Me a Time <[^<>]+@[^<>]+>$/);
      expect(entry.attachments).toHaveLength(1);
      expect(entry.attachments[0]).toMatchObject({ filename: "invite.ics", type: "text/calendar; method=REQUEST; charset=UTF-8" });
      const ics = fromBase64(entry.attachments[0]!.content);
      expect(ics).toContain("METHOD:REQUEST");
      expect(ics).toContain(`UID:${group.id}@findmeatime.com`);
      expect(ics).toContain(`RSVP=FALSE:mailto:${recipient}`);
      expect(ics.match(/^ATTENDEE/gm)).toHaveLength(1);
      // No other member's name, address or answer, and the calendar link only sealed.
      const others = [joined.email, typedMember].filter((address) => address !== recipient);
      for (const secret of ["칠한사람", "메일남김", "같은주소", joined.person.name, token, ...others]) expect(entry.row, secret).not.toContain(secret);
      expect(await jobFor(db, EMAIL_DELIVERY_JOB, `email:${entry.id}`)).not.toBeNull();
    }
    // The calendar file and the invitations are one event in a calendar.
    const sharedFile = await createGroupCalendarHandler(() => ({ db }))(new Request(`${ORIGIN}/g/${token}/calendar`), { params: Promise.resolve({ token }) });
    expect(await sharedFile.text()).toContain(`UID:${group.id}@findmeatime.com`);
    expect((await roomRow(room))!.ended).toBe(true);
    // The calendar file has the time and no place or link.
    const file = await createGroupCalendarHandler(() => ({ db }))(new Request(`${ORIGIN}/g/${token}/calendar`), { params: Promise.resolve({ token }) });
    expect(file.status).toBe(200);
    const ics = await file.text();
    expect(ics).toContain("SUMMARY:스터디");
    expect(ics).not.toContain("LOCATION");
    // Once retention has deleted its ended binding, it is still a room meeting until it is deleted itself.
    await db`delete from app.kakaotalk_room_meetings where group_meeting_id = ${group.id}`;
    expect(await roomBound(db, group.id)).toBe(true);
    const later = await createGroupCalendarHandler(() => ({ db }))(new Request(`${ORIGIN}/g/${token}/calendar`), { params: Promise.resolve({ token }) });
    expect(later.status).toBe(200);
    // A second confirmation books nothing more, and sends nothing more.
    expect((await say(room, organizer, "1번으로 확정")).outcome).not.toBe("command");
    expect(await chooseGroupOption(closeDeps({ origin: ORIGIN }), group.id, 1)).toMatchObject({ already: true, booked: true });
    expect(await invitationsOf(group.id)).toHaveLength(2);
  });

  it("sends an invitation only while its meeting is booked and the address is still its participation's", async () => {
    const cloudflare = await startFakeCloudflare();
    const deliver = async (id: string) => {
      const job = (await jobFor(db, EMAIL_DELIVERY_JOB, `email:${id}`))!;
      const handler = createEmailDeliveryHandler(() => ({
        config: { accountId: "acct_test", apiToken: "cf_test_token", baseUrl: cloudflare.baseUrl, from: "no-reply@findmeatime.com", timeoutMs: 2_000 },
        db,
        env: {},
        tokenKeys: [testTokenKey],
      }));
      expect(await runJob(db, job.id, handler)).toBe("completed");
      const [row] = await db<{ evidence: { reason?: string } | null; secret_ciphertext: string | null; state: string }[]>`
        select state, evidence, secret_ciphertext from app.email_deliveries where id = ${id}
      `;
      return row!;
    };
    try {
      const organizer = member("보냄");
      const room = newRoom({ members: 4 });
      await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
      const group = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
      const token = openGroupToken([testTokenKey], group);
      const joined = await googleMember(token, PEOPLE[3]!);
      await paintMember(token, "바뀔주소", EVENINGS, willChange);
      expect((await say(room, organizer, "Thyme 마감")).outcome).toBe("command");
      await runClose(group.id);
      expect(await runChoice((await say(room, organizer, "1번으로 확정")).receiptId)).toBe("completed");
      const invitations = await invitationsOf(group.id);
      const google = invitations.find((entry) => entry.recipients[0] === joined.email)!;
      const typed = invitations.find((entry) => entry.recipients[0] === willChange)!;

      // Booked and still the participation's address: sent, with the file attached and the link opened at dispatch.
      expect(await deliver(google.id)).toMatchObject({ secret_ciphertext: null, state: "accepted" });
      const [message] = cloudflare.messagesTo(joined.email);
      expect(message!.subject).toBe("'스터디' 모임 시간이 정해졌어요");
      expect(message!.text).toContain(`${ORIGIN}/g/${token}/calendar`);
      expect(message!.attachments?.map((attachment) => attachment.filename)).toEqual(["invite.ics"]);
      for (const secret of ["바뀔주소", willChange]) expect(JSON.stringify(message)).not.toContain(secret);

      // The address is no longer the participation's: dropped, never sent.
      await db`update app.requests set contact_email = 'someone.else@example.test' where id = ${typed.request_id}`;
      expect(await deliver(typed.id)).toMatchObject({ evidence: { reason: "recipient_not_current" }, secret_ciphertext: null, state: "suppressed" });
      expect(cloudflare.messagesTo(willChange)).toHaveLength(0);

      // A meeting that is not booked: an invitation recorded for it is dropped too.
      const otherRoom = newRoom({ members: 4 });
      await callAccount(otherRoom, member("미확정"), `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
      const open = (await readGroup(db, (await roomRow(otherRoom))!.group_meeting_id!))!;
      const member2 = await googleMember(openGroupToken([testTokenKey], open), PEOPLE[1]!);
      await db.begin((tx) =>
        enqueueGroupInvitations(tx, {
          calendarUrl: `${ORIGIN}/g/x/calendar`,
          end: new Date(Date.now() + 7_200_000),
          group: open,
          invitees: [{ email: member2.email, requestId: member2.requestId, typed: false }],
          start: new Date(Date.now() + 3_600_000),
          tokenKey: testTokenKey,
        }),
      );
      const [early] = await invitationsOf(open.id);
      expect(await deliver(early!.id)).toMatchObject({ evidence: { reason: "recipient_not_current" }, state: "suppressed" });
      expect(cloudflare.messagesTo(member2.email)).toHaveLength(0);
    } finally {
      await cloudflare.close();
    }
  });

  it("lets its organizer change the terms before anyone answers, and only then", async () => {
    const organizer = member("바꿈");
    const room = newRoom();
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
    const oldGroup = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    const oldToken = openGroupToken([testTokenKey], oldGroup);

    // Another member's terms change nothing: the link again.
    expect((await callAccount(room, member("남"), "Thyme, 3시간 잡아줘", start({ durationMinutes: 180 }))).tool).toMatchObject({ outcome: "bound" });
    expect((await texts(room)).at(-1)).toBe(`이 방의 '스터디' 모임 링크예요. 아직이면 링크에서 답해 주세요: ${ORIGIN}/g/${oldToken}`);

    // The organizer's terms alone replace the meeting, its other terms kept.
    const changed = await callAccount(room, organizer, "Thyme, 2시간", start({ durationMinutes: 120 }));
    expect(changed.tool).toMatchObject({ outcome: "replaced", started: true });
    expect(changed.replyState).toBe("replaced");
    expect((await readGroup(db, oldGroup.id))!.state).toBe("cancelled");
    expect((await harness.startGroup(oldToken, randomUUID())).status).not.toBe(201);
    const newGroup = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    expect(newGroup).toMatchObject({ duration_minutes: 120, host_account_id: null, participant_limit: oldGroup.participant_limit, purpose: "스터디", range_end: day(4), range_start: day(0) });
    const newToken = openGroupToken([testTokenKey], newGroup);
    const [opening, link] = (await texts(room)).slice(-3);
    expect(opening!.startsWith("조건을 바꿔 새 링크를 만들었고, 이전 링크는 닫혔어요. ")).toBe(true);
    expect(link!.split("\n").at(-1)).toBe(`${ORIGIN}/g/${newToken}`);
    // The same terms again change nothing.
    expect((await callAccount(room, organizer, "Thyme, 2시간 잡아줘", start({ durationMinutes: 120 }))).tool).toMatchObject({ outcome: "bound" });

    // Once someone answered, the terms stay.
    await paintMember(newToken, "답함");
    const locked = await callAccount(room, organizer, "Thyme, 3시간으로 다시 잡아줘", start({ durationMinutes: 180 }));
    expect(locked.tool).toMatchObject({ outcome: "terms_locked" });
    expect((await readGroup(db, newGroup.id))!).toMatchObject({ duration_minutes: 120, state: "collecting" });
    // Recorded, if past the room's limited lines (the replacement counted among them) only suppressed.
    const last = (await roomLines(room)).at(-1)!;
    expect(last.key).toMatch(/:locked:/);
    if (last.state !== "suppressed") expect(last.text).toBe("'스터디' 모임은 이미 답한 분이 있어서 조건을 바꿀 수 없어요. 바꾸려면 'Thyme 취소'를 보낸 뒤 다시 불러 주세요.");
  });

  it("names no host in the status and tells no host of a stop, a cancel or a /kickout", async () => {
    const organizer = member("상태없음");
    const room = newRoom();
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 잡아줘`, start());
    let status: unknown;
    await callAccount(room, member("궁금"), "Thyme, 누가 주최해?", async (turn) => {
      status = await groupMeetingStatusForTool({ db, enabled: true, tokenKeys: [testTokenKey] }, turn.call);
    });
    expect(status).toMatchObject({ attached: true, meeting: { host: null, participants: 6, purpose: "모임", state: "collecting answers" } });
    const binding = (await roomRow(room))!;
    // Any host notice about this binding, to any host: a meeting with no host has none to tell.
    const notices = async () => db`select 1 from app.imessage_outbox where kind = 'notice' and dedupe_key like ${`room-host:${binding.id}:%`}`;
    expect((await say(room, member("싫음"), "Thyme 그만")).outcome).toBe("command");
    expect((await say(room, organizer, "Thyme 다시")).outcome).toBe("command");
    expect((await say(room, member("내보냄"), "/kickout")).outcome).toBe("command");
    expect((await roomRow(room))!).toMatchObject({ detached: true, ended: false, id: binding.id });
    expect((await texts(room)).at(-1)).toBe("네! 이제 이 방에서 나갈게요. 저의 도움이 다시 필요하시면 초대한 뒤 이름을 불러 주세요.");
    expect(await db`select 1 from app.imessage_outbox where kind = 'leave_room' and recipient_hash = ${channelSpace(room.roomId)}`).toHaveLength(1);
    expect((await say(room, organizer, "Thyme 취소")).outcome).toBe("command");
    expect((await texts(room)).at(-1)).toBe("'모임' 모임을 취소했어요. 링크는 닫혔고 아무것도 예약하지 않았어요.");
    // A hosted meeting's stop, /kickout and cancel each record one (above, task 3.1); this one none.
    expect(await notices()).toHaveLength(0);
  });
});

// The meeting's place from the call (design 24): kept with its terms, shown
// in the introduction, the options and the confirmation, and with no host the
// options are at it, each member's trips from their own events checked.
describe("a meeting with no host and a place (design 24)", () => {
  const PLACE = "강남역 스터디카페";

  async function placedMeeting(room: Room, organizer: Member) {
    const called = await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 ${PLACE}에서 잡아줘`);
    expect(called.tool).toMatchObject({ outcome: "created" });
    const group = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    return { group, token: openGroupToken([testTokenKey], group) };
  }

  const localStart = (option: { start: Date }) => new Date(option.start.getTime() + 9 * 3_600_000);

  it("keeps the call's place, says it in the introduction, offers times there that each member can reach, and confirms with it", async () => {
    const organizer = member("장소");
    const room = newRoom({ members: 4 });
    const { group, token } = await placedMeeting(room, organizer);
    expect(group).toMatchObject({ host_account_id: null, place: PLACE, purpose: "스터디" });
    expect((await texts(room))[0]).toBe(`안녕하세요, Thyme이에요. ${roomRangeText(day(0), day(4))} 중 1시간, 3명 기준으로 ${PLACE}에서 '스터디' 시간을 정할게요.`);

    // A Pangyo engineer, an SNU student and a Jamsil worker who works until 18:00: their events' places are kept for the trips.
    const pangyo = await googleMember(token, PEOPLE[1]!);
    const snu = await googleMember(token, PEOPLE[2]!);
    const jamsil = await googleMember(token, PEOPLE[4]!);
    expect(await db`select 1 from app.group_unavailable_times where request_id = ${jamsil.requestId} and place = '잠실 롯데월드타워'`).not.toHaveLength(0);
    // Its calendar grant is still given up at the send, the places taken from that one read.
    for (const joined of [pangyo, snu, jamsil]) {
      expect(await db`select 1 from app.requester_grants where request_id = ${joined.requestId} and kind = 'calendar' and revoked_at is null`).toHaveLength(0);
      expect(await db`select 1 from app.requester_grants where request_id = ${joined.requestId} and kind = 'calendar' and revoked_at is not null`).toHaveLength(1);
    }
    expect((await readGroup(db, group.id))!.state).toBe("closed");
    const options = await runClose(group.id);
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((option) => option.mode === "in_person" && option.place === PLACE)).toBe(true);
    // Work ends at 18:00 in Jamsil, about half an hour from the place: no time that fits everyone starts at 18:00 or 18:30.
    const full = options.filter((option) => option.missing.length === 0);
    expect(full.length).toBeGreaterThan(0);
    for (const option of full) expect([18 * 60, 18 * 60 + 30]).not.toContain(localStart(option).getUTCHours() * 60 + localStart(option).getUTCMinutes());
    // Three answered with Google, and none of their trips is too long or unestimated.
    expect(options[0]!.travelChecked).toBe(true);
    const posted = (await texts(room)).at(-1)!;
    const first = options[0]!;
    expect(posted.split("\n")[1]).toMatch(new RegExp(`^1\\) ${roomTimeText(first.start, first.end, "Asia/Seoul").replace(/[()]/g, "\\$&")} · ${PLACE} — .*이동 여유 있음$`));
    // Nobody named, and nothing of anyone's events.
    for (const secret of [pangyo.person.name, snu.person.name, jamsil.person.name, "잠실", "판교", "서울대", "근무"]) expect(posted).not.toContain(secret);

    const confirmed = await say(room, organizer, "1번으로 확정");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await texts(room)).at(-1)).toMatch(new RegExp(`^🔔'스터디' 모임이 .+로 정해졌어요\\. 장소: ${PLACE}\\.\\n\\n`));
    const file = await createGroupCalendarHandler(() => ({ db }))(new Request(`${ORIGIN}/g/${token}/calendar`), { params: Promise.resolve({ token }) });
    expect(await file.text()).toContain(`LOCATION:${PLACE}`);
    const [invitation] = await invitationsOf(group.id);
    expect(fromBase64(invitation!.attachments[0]!.content)).toContain(`LOCATION:${PLACE}`);
  });

  it("says nothing about travel in a room of two, whatever their trips", async () => {
    const room = newRoom({ members: 3 });
    const { group, token } = await placedMeeting(room, member("둘이서"));
    await googleMember(token, PEOPLE[1]!);
    await googleMember(token, PEOPLE[4]!);
    const options = await runClose(group.id);
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((option) => !option.travelChecked)).toBe(true);
    expect((await texts(room)).at(-1)).not.toContain("이동 여유");
  });

  it("keeps only the event places of a host who joins from their own chat, never their usual place or travel mode", async () => {
    const room = newRoom({ members: 4 });
    const { group } = await placedMeeting(room, member("합류장소"));
    const joiner = await linkedHost(HOST_EVENTS, { displayName: "장소합류" });
    const link = `${ORIGIN}/g/${openGroupToken([testTokenKey], group)}`;
    const first = await joinGroupForTool(harness.toolDeps(), await harness.hostSays(joiner, link), { commitments: [], link, usualPlace: "잠실 롯데월드타워" });
    if (!("queued" in first)) throw new Error(JSON.stringify(first));
    expect(await joinGroupForTool(harness.toolDeps(), await harness.hostSays(joiner, "응"), { commitments: [], confirm: first.fingerprint, link, usualPlace: "잠실 롯데월드타워" })).toMatchObject({ joined: true });
    const [request] = await db<{ id: string }[]>`select id from app.requests where group_meeting_id = ${group.id} and requester_name = '장소합류'`;
    expect(await db`select usual_place, travel_mode from app.group_participants where request_id = ${request!.id}`).toEqual([{ travel_mode: null, usual_place: null }]);
    expect(await db`select 1 from app.group_unavailable_times where request_id = ${request!.id} and place is not null`).not.toHaveLength(0);
  });

  it("keeps a time whose trip the route service cannot estimate, and claims nothing about travel", async () => {
    const organizer = member("경로없음");
    const room = newRoom({ members: 3 });
    const { group, token } = await placedMeeting(room, organizer);
    await googleMember(token, PEOPLE[1]!);
    await googleMember(token, PEOPLE[4]!);
    // The route service is unreachable, as when Routes is not set up (#487), and nothing is saved from before.
    await db`delete from app.route_estimates`;
    const unreachable = () => createGroupCloseHandler(() => closeDeps({ origin: ORIGIN, routes: { apiKey: "geo-key", baseUrl: "http://127.0.0.1:9", timeoutMs: 1_000 } }));
    expect(await runOne(GROUP_CLOSE_JOB, `group:${group.id}`, unreachable())).toBe("completed");
    const options = await readOptions(db, group.id);
    // Nothing is dropped for a trip it could not estimate: a time right after the Jamsil worker's day fits everyone.
    expect(options.some((option) => option.missing.length === 0 && localStart(option).getUTCHours() === 18)).toBe(true);
    expect(options.every((option) => !option.travelChecked)).toBe(true);
    expect((await texts(room)).at(-1)).not.toContain("이동 여유");
  });

  it("lets the organizer change the place before anyone answers, as the other terms", async () => {
    const organizer = member("장소변경");
    const room = newRoom({ members: 3 });
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`);
    const before = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    expect(before.place).toBeNull();
    expect((await texts(room))[0]).not.toContain("에서 '스터디'");
    // The organizer's call with a place, a term like the others, replaces the meeting with its other terms kept.
    const changed = await callAccount(room, organizer, `Thyme, ${PLACE}에서 잡아줘`, start());
    expect(changed.tool).toMatchObject({ outcome: "replaced", started: true });
    const group = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    expect(group).toMatchObject({ duration_minutes: 60, place: PLACE, purpose: "스터디" });
    expect((await readGroup(db, before.id))!.state).toBe("cancelled");
    expect((await texts(room)).slice(-3)[0]).toContain(`${PLACE}에서 '스터디' 시간을`);
    // The same place again changes nothing.
    expect((await callAccount(room, organizer, `Thyme, ${PLACE}에서 잡아줘`, start())).tool).toMatchObject({ outcome: "bound" });
  });
});

describe("a place in a call, after review (design 24)", () => {
  it("hands an off-topic call that names a place to the conversation, and changes nothing", async () => {
    const room = newRoom();
    const asked = await say(room, member("맛집"), "Thyme, 강남역 근처 맛집 알려줘");
    expect(asked.started).toMatchObject({ outcome: "other", started: false });
    expect(asked.turn).not.toBeNull();
    await im.endTurn(asked.turn!.inputId, "맛집은 잘 몰라요.");
    expect(await roomRow(room)).toBeNull();
    // In a room with its own meeting, the organizer's off-topic call keeps the meeting as it is.
    const organizer = member("모임주인");
    const bound = newRoom();
    await callAccount(bound, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`);
    const before = (await roomRow(bound))!.group_meeting_id!;
    const offTopic = await callAccount(bound, organizer, "Thyme, 강남역 근처 맛집 알려줘", start());
    expect(offTopic.tool).not.toMatchObject({ started: true });
    expect((await roomRow(bound))!.group_meeting_id).toBe(before);
    expect((await readGroup(db, before))!).toMatchObject({ place: null, state: "collecting" });
  });

  it("neither keeps nor announces the call's place for a hosted meeting, whose host's places decide", async () => {
    const organizer = member("호스트장소");
    const host = await linkedHost();
    const { groupId, room } = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 6 }), `${WEEK} 1시간 스터디 강남역 스터디카페에서 잡아줘`);
    expect((await readGroup(db, groupId))!.place).toBeNull();
    const introduction = await texts(room);
    expect(introduction[0]).toContain("'스터디' 시간을 정하려고 해요.");
    expect(introduction.join("\n")).not.toContain("에서 '스터디'");
    // The place alone from the organizer changes nothing: it is no term of a hosted meeting.
    expect((await callAccount(room, organizer, "Thyme, 강남역 스터디카페에서", start())).tool).toMatchObject({ outcome: "not_asked", started: false });
    expect((await roomRow(room))!.group_meeting_id).toBe(groupId);
  });
});

describe("starting with no host, after review (design 12)", () => {
  // A meeting with no host closed with a Google member and a painted one, and its options in the room.
  async function closedHostless(members = 4) {
    const organizer = member("닫힘");
    const room = newRoom({ members });
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
    const group = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    const token = openGroupToken([testTokenKey], group);
    const joined = await googleMember(token, PEOPLE[3]!);
    await paintMember(token, "칠함");
    expect((await say(room, organizer, "Thyme 마감")).outcome).toBe("command");
    const options = await runClose(group.id);
    return { group, joined, options, organizer, room, token };
  }

  it("posts the next options of a closed meeting with no host at the organizer's 더, to the room alone", async () => {
    const { group, options, organizer, room } = await closedHostless();
    expect(options.length).toBeGreaterThan(3);
    expect((await say(room, organizer, "Thyme 더")).outcome).toBe("command");
    const posted = (await texts(room)).at(-1)!;
    expect(posted).toMatch(/^'스터디' 일정 후보예요\.\n4\) /);
    expect(posted).not.toMatch(/\d · /);
    expect(await db`select 1 from app.imessage_outbox where kind = 'notice' and dedupe_key like ${`room-host:${(await roomRow(room))!.id}:%`}`).toHaveLength(0);
    expect((await readGroup(db, group.id))!.notice_shown).toBe(Math.min(6, options.length));
  });

  it("ends a closed meeting with no host once everyone who answered has left, and tells only the room", async () => {
    const { group, room } = await closedHostless();
    const requests = await db<{ id: string }[]>`select id from app.requests where group_meeting_id = ${group.id} and closed_at is null`;
    expect(requests).toHaveLength(2);
    await db`update app.requests set expires_at = now() - interval '1 minute' where group_meeting_id = ${group.id} and closed_at is null`;
    await db.begin((tx) => createRequestExpiryHandler(() => testNotices)(tx, { attempts: 1, fence: 1, id: randomUUID(), kind: "request_expiry", maxAttempts: 1, payload: {} }));
    expect(await runOne(GROUP_LAPSE_JOB, `${group.id}:${requests[0]!.id}`, createGroupLapseHandler(() => closeDeps({ origin: ORIGIN })))).toBe("completed");
    expect((await readGroup(db, group.id))!.state).toBe("cancelled");
    expect((await texts(room)).at(-1)).toBe("'스터디' 모임은 답한 분이 남지 않아 예약하지 않고 닫혔어요. 다시 잡으려면 Thyme을 불러 주세요.");
    expect(await db`select 1 from app.imessage_outbox where dedupe_key = ${`group-lapse:${group.id}`}`).toHaveLength(0);
  });

  it("ends a meeting with no host whose dates passed unbooked: its requests close, its grants go, and the room is told", async () => {
    const organizer = member("지난모임");
    const room = newRoom();
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
    const group = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    const token = openGroupToken([testTokenKey], group);
    // A member who signed in with Google and has not sent yet still holds a calendar grant.
    const started = await joinWithGoogle(token, PEOPLE[4]!);
    expect(await db`select 1 from app.requester_grants where request_id = ${started.requestId} and revoked_at is null`).not.toHaveLength(0);
    // Not before the range ends.
    expect(await runOne(ROOM_HOSTLESS_END_JOB, `meeting:${group.id}`, createRoomHostlessEndHandler(() => roomDeps))).toBe("completed");
    expect((await readGroup(db, group.id))!.state).toBe("collecting");
    await db`update app.group_meetings set range_start = current_date - 5, range_end = current_date - 2 where id = ${group.id}`;
    await db`update app.jobs set state = 'pending', attempts = 0, run_after = now() where kind = ${ROOM_HOSTLESS_END_JOB} and dedupe_key = ${`meeting:${group.id}`}`;
    expect(await runOne(ROOM_HOSTLESS_END_JOB, `meeting:${group.id}`, createRoomHostlessEndHandler(() => roomDeps))).toBe("completed");
    expect((await readGroup(db, group.id))!.state).toBe("cancelled");
    expect(await db`select state from app.requests where id = ${started.requestId}`).toEqual([{ state: "expired" }]);
    expect(await db`select 1 from app.requester_grants where request_id = ${started.requestId} and (revoked_at is null or refresh_token_ciphertext is not null)`).toHaveLength(0);
    expect((await roomRow(room))!.ended).toBe(true);
    expect((await texts(room)).at(-1)).toBe("'스터디' 모임은 날짜가 지나 닫혔어요. 다시 잡으려면 Thyme을 불러 주세요.");
  });

  it("refuses dates that start more than the horizon ahead, and starts nothing", async () => {
    const room = newRoom();
    const far = addDays(localDate(new Date(), "Asia/Seoul"), ROOM_HORIZON_DAYS + 1);
    const called = await callAccount(room, member("먼훗날"), `Thyme, ${far} 1시간 잡아줘`);
    expect(called.tool).toMatchObject({ outcome: "too_far" });
    expect(called.replyState).toBe("no_turn");
    expect(await roomRow(room)).toBeNull();
    expect(await texts(room)).toEqual([`모임은 오늘부터 ${ROOM_HORIZON_DAYS}일 안에 시작하는 날짜로만 잡을 수 있어요. 날짜를 바꿔서 다시 불러 주세요.`]);
  });

  it("deletes nothing for a call that is then refused", async () => {
    // A start from before stays when the caller used up the day's starts, or is a suspended host.
    const atLimit = member("한도셋");
    for (let index = 0; index < ORGANIZER_DAILY_STARTS; index += 1) await callAccount(newRoom(), atLimit, `Thyme, ${WEEK} 1시간 잡아줘`, start());
    const room = newRoom();
    const before = await oldStart(room, member("예전호출"));
    expect((await callAccount(room, atLimit, `Thyme, ${WEEK} 1시간 잡아줘`, start())).tool).toMatchObject({ outcome: "starts_today" });
    expect(await db`select 1 from app.kakaotalk_room_meetings where id = ${before.startId}`).toHaveLength(1);
    expect(await claimIsLive(db, before.token)).toBe(true);
    const suspended = member("정지된호스트");
    const hostAccountId = await claimedReadyHost(suspended);
    await db`update app.host_accounts set status = 'suspended' where id = ${hostAccountId}`;
    expect((await callAccount(room, suspended, `Thyme, ${WEEK} 1시간 잡아줘`, start())).tool).toMatchObject({ outcome: "cannot_start" });
    expect(await db`select 1 from app.kakaotalk_room_meetings where id = ${before.startId}`).toHaveLength(1);
    // The organizer's change refused for its terms cancels nothing either.
    const organizer = member("바꾸려다");
    const other = newRoom();
    await callAccount(other, organizer, `Thyme, ${WEEK} 1시간 잡아줘`, start());
    const kept = (await roomRow(other))!.group_meeting_id!;
    const far = addDays(localDate(new Date(), "Asia/Seoul"), ROOM_HORIZON_DAYS + 5);
    expect((await callAccount(other, organizer, `Thyme, ${far}`, start({ rangeEnd: far, rangeStart: far }))).tool).toMatchObject({ outcome: "too_far" });
    expect((await readGroup(db, kept))!.state).toBe("collecting");
  });

  it("tells a host whose meeting its organizer replaced, and closes the old one's participations and grants", async () => {
    const organizer = member("바꾸는호스트");
    const hostAccountId = await kakaotalkHost(organizer);
    const room = newRoom();
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
    const old = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    expect(old.host_account_id).toBe(hostAccountId);
    // A member signed in and has not sent yet.
    const started = await joinWithGoogle(openGroupToken([testTokenKey], old), PEOPLE[4]!);
    const replaced = await callAccount(room, organizer, "Thyme, 2시간", start({ durationMinutes: 120 }));
    expect(replaced.tool).toMatchObject({ outcome: "replaced" });
    const next = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    expect(next).toMatchObject({ duration_minutes: 120, host_account_id: hostAccountId, participant_limit: old.participant_limit });
    const notices = await hostNotices(hostAccountId);
    expect(notices.some((text) => text?.startsWith('The organizer changed the terms of "스터디"'))).toBe(true);
    // Both are written in the call's one transaction, so their order is not kept.
    expect(notices.filter((text) => /^A group meeting "스터디" \([A-Z0-9]+\) was started for you from a KakaoTalk group\. /.test(text ?? ""))).toHaveLength(2);
    expect(await db`select state from app.requests where id = ${started.requestId}`).toEqual([{ state: "expired" }]);
    expect(await db`select 1 from app.requester_grants where request_id = ${started.requestId} and revoked_at is null`).toHaveLength(0);
  });

  it("gives a recognized host whose own zone refuses the dates a meeting with no host, counting the organizer", async () => {
    const organizer = member("먼시간대");
    const hostAccountId = await claimedReadyHost(organizer);
    await db`update app.host_settings set settings = jsonb_set(settings, '{timezone}', '"Pacific/Kiritimati"') where host_account_id = ${hostAccountId}`;
    // At 20:00 in Seoul it is already the next day in Kiritimati, so a meeting for today in Seoul is past there.
    const seoulDay = addDays(localDate(new Date(), "Asia/Seoul"), 1);
    const room = newRoom({ members: 7 });
    const said = await say(room, organizer, `Thyme, ${seoulDay} 1시간 잡아줘`, rooms, null);
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date(`${seoulDay}T20:00:00+09:00`));
      expect(await runOne(ROOM_CALL_JOB, said.receiptId, createRoomCallHandler(() => callStartDeps()))).toBe("completed");
    } finally {
      vi.useRealTimers();
    }
    const [meeting] = await db<{ host_account_id: string | null; participant_limit: number }[]>`
      select m.host_account_id, m.participant_limit from app.kakaotalk_room_meetings r join app.group_meetings m on m.id = r.group_meeting_id
      where r.group_id = ${await groupIdOf(room)} and r.ended_at is null
    `;
    // Seven members less the account: the organizer answers too.
    expect(meeting).toEqual({ host_account_id: null, participant_limit: 6 });
  });

  it("does not replace a meeting for the same purpose reworded, or a word for a meeting", async () => {
    const organizer = member("같은목적");
    const room = newRoom();
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
    const kept = (await roomRow(room))!.group_meeting_id!;
    for (const purpose of ["스터디 모임", "'스터디'", "모임", "일정"]) {
      const deps = toolDeps({ extractor: () => async (message) => ({ ...readCall(message), purpose }) });
      expect((await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 잡아줘`, start({}, deps))).tool).toMatchObject({ outcome: "bound" });
    }
    expect((await roomRow(room))!.group_meeting_id).toBe(kept);
  });

  it("replaces nothing once the room's limited lines are spent", async () => {
    const organizer = member("예산");
    const room = newRoom();
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
    const kept = (await roomRow(room))!.group_meeting_id!;
    for (let index = 0; index < ROOM_LIMITED_LINES; index += 1) await callAccount(room, member(`재촉${index}`), `Thyme, ${WEEK} 1시간 잡아줘`, start());
    const refused = await callAccount(room, organizer, "Thyme, 2시간", start({ durationMinutes: 120 }));
    expect(refused.tool).toMatchObject({ outcome: "bound" });
    expect(refused.replyState).toBe("replaced");
    expect((await roomRow(room))!.group_meeting_id).toBe(kept);
    expect((await readGroup(db, kept))!).toMatchObject({ duration_minutes: 60, state: "collecting" });
  });

  it("lets any member replace a meeting with no host that nobody answered in a day, and no sooner", async () => {
    const organizer = member("잠수");
    const room = newRoom();
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
    const stale = (await roomRow(room))!.group_meeting_id!;
    const staleBinding = (await roomRow(room))!.id;
    expect(await roomOrganizerName(db, keys, staleBinding)).toBe("잠수");
    const newcomer = member("새주최");
    expect((await callAccount(room, newcomer, `Thyme, ${WEEK} 2시간 회식 잡아줘`, start())).tool).toMatchObject({ outcome: "bound" });
    await db`update app.group_meetings set created_at = now() - interval '25 hours' where id = ${stale}`;
    const took = await callAccount(room, newcomer, `Thyme, ${WEEK} 2시간 회식 잡아줘`, start());
    expect(took.tool).toMatchObject({ outcome: "replaced" });
    expect((await readGroup(db, stale))!.state).toBe("cancelled");
    const next = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    expect(next).toMatchObject({ duration_minutes: 120, host_account_id: null, organizer_hash: newcomer.hash, purpose: "회식" });
    // The takeover's binding names its own caller, and the ended one holds no name (design 27).
    expect(await roomOrganizerName(db, keys, (await roomRow(room))!.id)).toBe("새주최");
    expect(await db`select 1 from app.kakaotalk_room_meetings where id = ${staleBinding} and organizer_name_ciphertext is not null`).toHaveLength(0);
    // A takeover with no dates is asked for them, and takes nothing over (design 15).
    await db`update app.group_meetings set created_at = now() - interval '25 hours' where id = ${next.id}`;
    const dateless = await callAccount(room, member("날짜없이"), "Thyme, 3시간 잡아줘", start());
    expect(dateless.tool).toMatchObject({ outcome: "no_dates", started: false });
    expect((await texts(room)).at(-1)).toBe(ROOM_LINES.askDates());
    expect((await readGroup(db, next.id))!).toMatchObject({ organizer_hash: newcomer.hash, state: "collecting" });
    // Once someone has answered, nobody else takes it over.
    await paintMember(openGroupToken([testTokenKey], next), "답함");
    await db`update app.group_meetings set created_at = now() - interval '25 hours' where id = ${next.id}`;
    expect((await callAccount(room, member("또다른"), `Thyme, ${WEEK} 1시간 잡아줘`, start())).tool).toMatchObject({ outcome: "bound" });
  });
});

// ---------------------------------------------------------------------------
// A call starts the meeting (design 13, after the account became Thyme)

describe("a call starts the meeting (design 13)", () => {
  const production = ["Thyme(dev)", "Thyme", "TimeRabbit", "타임래빗"];

  it("starts at a call by the account's earlier names, and reads a deployment's suffixed name only when it lists it", async () => {
    for (const text of [`타임래빗, ${day(1)} 잡아줘`, `TimeRabbit ${day(1)}`, `타임래빗아 ${day(1)} 안녕`]) {
      const room = newRoom();
      expect((await callAccount(room, member("옛이름"), text)).tool).toMatchObject({ outcome: "created" });
    }
    // The organizer's commands by the suffixed name, with the production list.
    const organizer = member("데브");
    const room = newRoom();
    const commands = { ...rooms, names: production };
    expect((await say(room, organizer, `@Thyme(dev) ${day(1)}`, commands)).started).toMatchObject({ outcome: "created" });
    expect((await say(room, organizer, "@Thyme(dev) 마감", commands)).outcome).toBe("command");
    expect((await texts(room)).at(-1)).toBe("아직 답한 사람이 없어서 마감하지 않았어요.");
    expect((await say(room, organizer, "@Thyme(dev) 취소", commands)).outcome).toBe("command");
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!.state).toBe("cancelled");
  });

  it("starts nothing for a fixed command in a room with no meeting: it goes on as any group message", async () => {
    const room = newRoom();
    for (const text of ["Thyme 취소", "Thyme 마감", "Thyme 더", "1번으로 확정"]) {
      const said = await say(room, member("명령만"), text);
      expect(said.outcome).not.toBe("command");
      expect(said.started).toBeNull();
      if (said.turn) await im.endTurn(said.turn.inputId, "모델 답");
    }
    expect(await roomRow(room)).toBeNull();
    expect(await db`select 1 from app.jobs where kind = ${ROOM_CALL_JOB} and payload ->> 'groupId' = ${await groupIdOf(room)}`).toHaveLength(0);
  });

  it("counts a start toward the group's daily replies, and keeps a call over them as context", async () => {
    // One reply a group a day, for the receipt's commands and its conversation alike.
    const saved = process.env.KAKAOTALK_GROUP_DAILY_REPLIES;
    process.env.KAKAOTALK_GROUP_DAILY_REPLIES = "1";
    try {
      const limits = { ...rooms, replyLimits: { groupDailyReplies: 1, groupsDailyReplies: 1_000_000 } };
      const room = newRoom();
      expect((await say(room, member("첫호출"), `Thyme, ${day(1)} 1시간 잡아줘`, limits)).started).toMatchObject({ outcome: "created" });
      // The start was the day's one reply: the next call, to the meeting's conversation, is kept as context.
      const next = await say(room, member("다음호출"), "Thyme, 안녕", limits);
      expect(next).toMatchObject({ outcome: "ignored", started: null, turn: null });

      // A room with no meeting whose day is spent: the call starts nothing and is kept as context.
      const other = newRoom();
      await say(other, member("앞사람"), "안녕", limits);
      const otherGroup = await groupIdOf(other);
      await db`
        insert into app.jobs (kind, payload, dedupe_key, producer_environment, state, completed_at)
        values (${ROOM_CALL_JOB}, ${db.json({ groupId: otherGroup, receiptId: randomUUID() })}, ${randomUUID()}, 'local', 'completed', now())
      `;
      const over = await say(other, member("넘침"), "Thyme, 2시간 잡아줘", limits);
      expect(over).toMatchObject({ outcome: "ignored", started: null });
      expect(await roomRow(other)).toBeNull();
      expect(await db`select 1 from app.kakaotalk_group_messages where group_id = ${otherGroup} and receipt_id = ${over.receiptId}`).toHaveLength(1);
    } finally {
      if (saved === undefined) delete process.env.KAKAOTALK_GROUP_DAILY_REPLIES;
      else process.env.KAKAOTALK_GROUP_DAILY_REPLIES = saved;
    }
  });

  it("starts nothing when room meetings were switched off or the phone made active after the receipt, and keeps the context", async () => {
    for (const late of [{ enabled: false }, { activeRelay: "android" as const }]) {
      const room = newRoom();
      await say(room, member("앞사람"), "3시간 하자");
      const said = await say(room, member("늦게"), "Thyme 잡아줘", rooms, callStartDeps(late));
      expect(said.started).toEqual({ started: false });
      expect(await roomRow(room)).toBeNull();
      expect(await texts(room)).toEqual([]);
      // The call stays in the room as an ordinary message, read by its next call.
      const rows = await db<{ receipt_id: string }[]>`select receipt_id from app.kakaotalk_group_messages where group_id = ${await groupIdOf(room)}`;
      expect(rows).toHaveLength(2);
      expect(rows.some((row) => row.receipt_id === said.receiptId)).toBe(true);
      const next = await say(room, member("다시"), `Thyme ${day(1)} 잡아줘`);
      expect(next.started).toMatchObject({ outcome: "created" });
      expect(contextRead.at(-1)).toEqual([expect.stringContaining("앞사람: 3시간 하자"), expect.stringContaining("늦게: Thyme 잡아줘")]);
    }
  });
});

// ---------------------------------------------------------------------------
// The review of design 13

describe("calls after the review of design 13", () => {
  const jobOf = (receiptId: string) => jobFor(db, ROOM_CALL_JOB, receiptId);
  const meetingsOf = async (room: Room) => db`select 1 from app.kakaotalk_room_meetings where group_id = ${await groupIdOf(room)} and group_meeting_id is not null`;

  it("reads the name with a Korean particle or a question mark as the commands' name", async () => {
    const organizer = member("조사");
    const { groupId, room } = await roomMeeting(await claimedReadyHost(organizer), organizer);
    expect((await say(room, organizer, "Thyme님 마감")).outcome).toBe("command");
    expect((await texts(room)).at(-1)).toBe("아직 답한 사람이 없어서 마감하지 않았어요.");
    expect((await say(room, organizer, "Thyme? 마감")).outcome).toBe("command");
    expect((await say(room, member("누구든"), "Thyme아 그만")).outcome).toBe("command");
    expect((await roomRow(room))!.detached).toBe(true);
    // The organizer's call brings it back; then 취소 by a vocative cancels it.
    await say(room, organizer, "Thyme");
    expect((await say(room, organizer, "Thyme야 취소")).outcome).toBe("command");
    expect((await readGroup(db, groupId))!.state).toBe("cancelled");
  });

  it("starts nothing for a call that begins as a stop, a cancel, a close or a dismissal: it goes to the conversation", async () => {
    for (const text of ["Thyme 그만해", "Thyme stop please", "Thyme 취소해줘", "Thyme, cancel that", "Thyme 마감했어?", "Thyme 됐어", "Thyme 나가"]) {
      const room = newRoom();
      const said = await say(room, member("손사래"), text);
      expect(said.outcome, text).toBe("forwarded");
      expect(await jobOf(said.receiptId), text).toBeNull();
      await im.endTurn(said.turn!.inputId, "모델 답");
      expect(await roomRow(room), text).toBeNull();
    }
  });

  it("starts only for a call that names the account at its front or mentions it with @, never for the word in a sentence", async () => {
    for (const text of ["I added thyme to the soup", "#thyme 레시피", "https://thyme.example/menu 여기 어때", "메일은 me@thyme.example 로"]) {
      const room = newRoom();
      const said = await say(room, member("요리"), text);
      expect(said.started, text).toBeNull();
      if (said.turn) await im.endTurn(said.turn.inputId, "모델 답");
      expect(await roomRow(room), text).toBeNull();
    }
    const mentioned = newRoom();
    expect((await say(mentioned, member("멘션"), `우리 ${day(1)}에 보자 @Thyme 잡아줘`)).started).toMatchObject({ outcome: "created" });
    // A zero-width or no-break space a mention may carry changes nothing.
    const invisible = newRoom();
    expect((await say(invisible, member("보이지않음"), `@Thyme\u200b\u00a0${day(1)} 잡아줘`)).started).toMatchObject({ outcome: "created" });
  });

  it("hands a call that states no term within 12 hours of a booking to the conversation, drops the kept context at the booking, and still starts a call that states one", async () => {
    const organizer = member("확정후");
    const room = newRoom({ members: 4 });
    await say(room, member("앞사람"), "3시간 회식 하자");
    expect((await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`)).tool).toMatchObject({ outcome: "created" });
    const group = (await readGroup(db, (await roomRow(room))!.group_meeting_id!))!;
    const token = openGroupToken([testTokenKey], group);
    await googleMember(token, PEOPLE[3]!);
    expect((await say(room, organizer, "Thyme 마감")).outcome).toBe("command");
    expect((await runClose(group.id)).length).toBeGreaterThan(0);
    await say(room, member("수다"), "다음엔 2시간 하자");
    const confirmed = await say(room, organizer, "1번으로 확정");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, group.id))!.state).toBe("booked");
    // The booking ended the binding and dropped the room's kept context.
    expect(await db`select 1 from app.kakaotalk_group_messages where group_id = ${await groupIdOf(room)}`).toHaveLength(0);

    const thanks = await say(room, member("감사"), "Thyme 고마워");
    expect(thanks.started).toMatchObject({ outcome: "after_booking", started: false });
    expect(thanks.turn).not.toBeNull();
    await im.endTurn(thanks.turn!.inputId, "천만에요!");
    expect(await meetingsOf(room)).toHaveLength(1);
    // A call that states a term starts a new meeting all the same.
    const next = await say(room, member("다음모임"), `Thyme, ${day(1)} 2시간 잡아줘`);
    expect(next.started).toMatchObject({ outcome: "created" });
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!).toMatchObject({ duration_minutes: 120, purpose: "모임" });
  });

  it("drops a purpose from the room that is long, holds a digit, a mark or a link, and keeps a short one of letters", async () => {
    for (const [purpose, expected] of [
      ["회비 110-123 입금", "모임"],
      ["https://evil.example", "모임"],
      ["아주아주아주아주아주아주 긴 모임 이름이에요", "모임"],
      ["동아리 저녁", "동아리 저녁"],
    ] as const) {
      const room = newRoom();
      await say(room, member("앞사람"), "안녕");
      const deps = callStartDeps({ contextExtractor: () => async () => ({ ...NO_TERMS, purpose }) });
      expect((await say(room, member("부름"), `Thyme ${day(1)} 잡아줘`, rooms, deps)).started, purpose).toMatchObject({ outcome: "created" });
      expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!.purpose, purpose).toBe(expected);
    }
  });

  it("starts nothing when the calling message could not be read: no context is read, the room is told, and the call is kept", async () => {
    const room = newRoom();
    await say(room, member("앞사람"), `${day(1)} 3시간 회식 하자`);
    const before = contextRead.length;
    const deps = callStartDeps({ callExtractor: () => async () => null });
    expect((await say(room, member("못읽음"), `Thyme, ${day(2)} 1시간 잡아줘`, rooms, deps)).started).toMatchObject({ outcome: "unread", started: false });
    expect(contextRead).toHaveLength(before);
    expect(await roomRow(room)).toBeNull();
    // Not asked for dates it gave: told that nothing started.
    expect(await texts(room)).toEqual([ROOM_LINES.startFailed()]);
    expect(await db`select 1 from app.kakaotalk_group_messages where group_id = ${await groupIdOf(room)}`).toHaveLength(2);
  });

  it("starts nothing for a queued call after a stop, a /kickout or its caller's 취소, and nothing for one being read when they come", async () => {
    // Queued: the job finds the call withdrawn.
    for (const [withdraw, by] of [["Thyme 그만", "other"], ["/kickout", "other"], ["Thyme 취소", "caller"]] as const) {
      const room = newRoom();
      const caller = member("부른이");
      const queued = await say(room, caller, `Thyme ${day(1)} 잡아줘`, rooms, null);
      expect((await say(room, by === "caller" ? caller : member("말린이"), withdraw)).outcome, withdraw).toBe("command");
      expect(await runOne(ROOM_CALL_JOB, queued.receiptId, createRoomCallHandler(() => callStartDeps())), withdraw).toBe("completed");
      expect(await meetingsOf(room), withdraw).toHaveLength(0);
    }
    // Another member's 취소 withdraws nobody's call.
    const kept = newRoom();
    const queued = await say(kept, member("부른이"), `Thyme ${day(1)} 잡아줘`, rooms, null);
    await say(kept, member("남의취소"), "Thyme 취소");
    expect(await runOne(ROOM_CALL_JOB, queued.receiptId, createRoomCallHandler(() => callStartDeps()))).toBe("completed");
    expect(await meetingsOf(kept)).toHaveLength(1);

    // Running: the stop comes while the job reads the calling message.
    for (const withdraw of ["Thyme 그만", "/kickout"]) {
      const room = newRoom();
      const reading = await say(room, member("부른이"), `Thyme ${day(1)} 잡아줘`, rooms, null);
      const deps = callStartDeps({
        callExtractor: () => async (message) => {
          expect((await say(room, member("말린이"), withdraw)).outcome).toBe("command");
          return readCall(message);
        },
      });
      expect(await runOne(ROOM_CALL_JOB, reading.receiptId, createRoomCallHandler(() => deps)), withdraw).toBe("completed");
      const [job] = await db<{ outcome: { outcome: string } }[]>`select outcome from app.jobs where kind = ${ROOM_CALL_JOB} and dedupe_key = ${reading.receiptId}`;
      expect(job!.outcome.outcome, withdraw).toBe("withdrawn");
      expect(await meetingsOf(room), withdraw).toHaveLength(0);
    }

    // A call after a /kickout whose leave is still open starts nothing.
    const leaving = newRoom();
    await say(leaving, member("내보냄"), "/kickout");
    const late = await say(leaving, member("늦게옴"), `Thyme ${day(1)} 잡아줘`);
    expect(late.started).toMatchObject({ outcome: "room_left", started: false });
    expect(await meetingsOf(leaving)).toHaveLength(0);
  });

  it("starts one meeting for two calls racing in a room with none, and gives the second its link", async () => {
    const room = newRoom();
    const first = await say(room, member("먼저"), `Thyme, ${day(1)} 1시간 잡아줘`, rooms, null);
    const second = await say(room, member("나중"), `Thyme, ${day(1)} 2시간 잡아줘`, rooms, null);
    const groupId = await groupIdOf(room);
    const startJob = (receiptId: string) => async () => {
      expect(await runOne(ROOM_CALL_JOB, receiptId, createRoomCallHandler(() => callStartDeps()))).toBe("completed");
      const [job] = await db<{ outcome: { outcome: string } }[]>`select outcome from app.jobs where kind = ${ROOM_CALL_JOB} and dedupe_key = ${receiptId}`;
      return job!.outcome.outcome;
    };
    const held = await holdLock(db, (tx) => tx`select 1 from app.kakaotalk_groups where id = ${groupId} for update`);
    const outcomes = await inOrder(db, held, startJob(first.receiptId), startJob(second.receiptId));
    expect(outcomes).toEqual(["created", "bound"]);
    expect(await meetingsOf(room)).toHaveLength(1);
    expect((await readGroup(db, (await roomRow(room))!.group_meeting_id!))!.duration_minutes).toBe(60);
    expect((await texts(room)).at(-1)).toMatch(/^이 방의 '모임' 모임 링크예요\. /);
  });

  it("caps an organizer at five starts a day, cancelled ones included, with one line", async () => {
    const organizer = member("다섯번");
    for (let index = 0; index < ORGANIZER_DAILY_STARTS; index += 1) {
      const room = newRoom();
      expect((await say(room, organizer, `Thyme ${day(1)} 잡아줘`)).started).toMatchObject({ outcome: "created" });
      expect((await say(room, organizer, "Thyme 취소")).outcome).toBe("command");
    }
    const room = newRoom();
    expect((await say(room, organizer, `Thyme ${day(1)} 잡아줘`)).started).toMatchObject({ outcome: "starts_today" });
    expect(await texts(room)).toEqual(["다섯번님은 최근 하루 동안 모임을 다섯 번 시작해서 지금은 더 시작할 수 없어요. 나중에 다시 불러 주세요."]);
    expect(await meetingsOf(room)).toHaveLength(0);
  });

  it("tells the room once when a call's start keeps failing, and keeps the call as context", async () => {
    const room = newRoom();
    const said = await say(room, member("실패"), "Thyme 잡아줘", rooms, null);
    const failing = createRoomCallHandler(() =>
      callStartDeps({
        callExtractor: () => async () => {
          throw new Error("reading failed");
        },
      }),
    );
    // The extractor throws inside the job, as an unexpected failure would.
    const job = (await jobOf(said.receiptId))!;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await db`update app.jobs set run_after = now() where id = ${job.id}`;
      await runJob(db, job.id, failing);
    }
    const [after] = await db<{ state: string }[]>`select state from app.jobs where id = ${job.id}`;
    expect(after!.state).toBe("exhausted");
    expect(await texts(room)).toEqual(["지금은 모임을 시작하지 못했어요. 잠시 뒤에 다시 불러 주세요."]);
    const rows = await db<{ receipt_id: string }[]>`select receipt_id from app.kakaotalk_group_messages where receipt_id = ${said.receiptId}`;
    expect(rows).toHaveLength(1);
    // As context, not as a call: the next call reads it.
    await say(room, member("다음"), "Thyme 잡아줘");
    expect(contextRead.at(-1)).toEqual(expect.arrayContaining([expect.stringContaining("실패: Thyme 잡아줘")]));
  });
});

// ---------------------------------------------------------------------------
// The introduction in messages (design 13, "지금 너무 길다")

describe("the introduction as several messages", () => {
  const introductionRows = (rows: Awaited<ReturnType<typeof roomRows>>) => rows.filter((row) => /:introduction:\d$/.test(row.dedupe_key));

  it("records three rows in one start, in order, each answering the call, and records none twice", async () => {
    const room = newRoom();
    const said = await say(room, member("순서"), `Thyme, ${WEEK} 1시간 잡아줘`);
    const rows = await db<{ id: string; dedupe_key: string; created_at: Date; recipient_ciphertext: string; sealed_key_id: string }[]>`
      select id, dedupe_key, created_at, recipient_ciphertext, sealed_key_id from app.imessage_outbox
      where recipient_hash = ${channelSpace(room.roomId)} and kind = 'notice' order by created_at, id
    `;
    expect(rows.map((row) => row.dedupe_key.replace(/^group-room:[0-9a-f-]+:/, ""))).toEqual(["introduction:1", "introduction:2", "introduction:3"]);
    // Strictly later, so a claim that takes the room's rows oldest first takes them in this order.
    expect(rows[0]!.created_at.getTime()).toBeLessThan(rows[1]!.created_at.getTime());
    expect(rows[1]!.created_at.getTime()).toBeLessThan(rows[2]!.created_at.getTime());
    // Each answers the call, for the room check of a room the name rule cannot address.
    const [receipt] = await db<{ message_id: string }[]>`select message_id from app.imessage_receipts where id = ${said.receiptId}`;
    const logId = receipt!.message_id.split(":log:")[1];
    for (const row of rows) {
      const recipient = JSON.parse(openToken([testTokenKey], { ciphertext: row.recipient_ciphertext, keyId: row.sealed_key_id }, outboxSealContext(row.id))) as { answers?: string };
      expect(recipient.answers).toBe(logId);
    }
    // Recording it again, as a retried start would, adds nothing.
    const [binding] = rows[0]!.dedupe_key.match(/^group-room:([0-9a-f-]+):/)!.slice(1);
    const groupId = await groupIdOf(room);
    await db.begin((tx) => postRoomLine(tx, keys, groupId, `${binding}:introduction`, ["다시 1", "다시 2", "다시 3"], { answers: said.receiptId }));
    expect(introductionRows(await roomRows(room))).toHaveLength(3);
    expect((await texts(room))[0]).toMatch(/^안녕하세요, Thyme이에요\. /);
  });

  it("counts a replacement's introduction as one of the room's limited lines", async () => {
    const organizer = member("한줄");
    const room = newRoom();
    await callAccount(room, organizer, `Thyme, ${WEEK} 1시간 스터디 잡아줘`, start());
    const replaced = await callAccount(room, organizer, "Thyme, 2시간", start({ durationMinutes: 120 }));
    expect(replaced.tool).toMatchObject({ outcome: "replaced" });
    const limited = (await roomRows(room)).filter((row) => row.dedupe_key.startsWith("group-room:limited:") && row.state !== "suppressed");
    expect(limited.map((row) => row.dedupe_key.replace(/^group-room:limited:[0-9a-f-]+:/, ""))).toEqual(["introduction:1"]);
    // Two limited lines are left in the ten minutes: two reposts go out, the third is suppressed.
    for (let index = 0; index < ROOM_LIMITED_LINES; index += 1) await callAccount(room, member(`재촉${index}`), `Thyme, ${WEEK} 1시간 잡아줘`, start());
    const reposts = (await roomRows(room)).filter((row) => row.dedupe_key.includes(":bound:"));
    expect(reposts.map((row) => row.state)).toEqual(["queued", "queued", "suppressed"]);
  });
});

// ---------------------------------------------------------------------------
// The operator's repost of a room's options (design 29, 2026-12-11)

describe("reposting a room meeting's options for the operator (design 29)", () => {
  const repostHandler = () => createRoomOptionsRepostHandler(() => keys);

  function admin(answer = "") {
    const out: string[] = [];
    const err: string[] = [];
    const deps: AdminDependencies = {
      env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? LOCAL_DATABASE_URL },
      interactive: false,
      prompt: async () => answer,
      stderr: (line) => err.push(line),
      stdout: (line) => out.push(line),
    };
    return { deps, err, out };
  }

  const repostArgs = (bindingId: string) => ["kakaotalk", "repost-options", "--binding", bindingId, "--operator", "ops", "--local", "--yes"];

  // The options line failed in the outbox after its last try: its sealed values are gone.
  async function failOptionsLine(room: Room, bindingId: string, shown: number) {
    const failed = await db`
      update app.imessage_outbox set state = 'failed', failure_category = 'relay_failed', recipient_ciphertext = null, text_ciphertext = null,
        lease_token_hash = null, completed_at = now()
      where recipient_hash = ${channelSpace(room.roomId)} and dedupe_key = ${`group-room:${bindingId}:options:1-${shown}`}
      returning id
    `;
    expect(failed).toHaveLength(1);
  }

  // Runs the handler on a job queued directly, as the CLI would queue it.
  async function runRepost(bindingId: string) {
    const jobId = await db.begin((tx) => publishJob(tx, { dedupeKey: `room-options-repost:${bindingId}:${randomUUID()}`, kind: ROOM_OPTIONS_REPOST_JOB, payload: { bindingId } }));
    expect(await runJob(db, jobId!, repostHandler())).toBe("completed");
    const [job] = await db<{ outcome: { posted: boolean } }[]>`select outcome from app.jobs where id = ${jobId!}`;
    return job!.outcome;
  }

  const reposts = async (room: Room) => (await roomLines(room)).filter((line) => line.key.includes(":repost:"));

  // Marks a room line as the relay left it, with its sealed values gone as a final state clears them.
  async function settleLine(room: Room, key: string, state: "accepted" | "failed") {
    const settled = await db`
      update app.imessage_outbox set state = ${state}, failure_category = ${state === "failed" ? "relay_failed" : null},
        recipient_ciphertext = null, text_ciphertext = null, lease_token_hash = null, completed_at = now()
      where recipient_hash = ${channelSpace(room.roomId)} and dedupe_key = ${key}
      returning id
    `;
    expect(settled).toHaveLength(1);
    return settled[0]!.id as string;
  }

  it("queues a job from the CLI, once per failed line, that posts the options again under a new key, naming the organizer", async () => {
    const { groupId, options, room } = await closedRoomMeeting();
    const binding = (await roomRow(room))!.id;
    const shown = Math.min(3, options.length);
    const original = (await texts(room)).at(-1)!;
    await failOptionsLine(room, binding, shown);
    const [failed] = await db<{ id: string }[]>`select id from app.imessage_outbox where dedupe_key = ${`group-room:${binding}:options:1-${shown}`}`;

    const cli = admin();
    expect(await runAdmin(repostArgs(binding), cli.deps)).toBe(0);
    expect(cli.err).toEqual([]);
    expect(cli.out).toContain(`Meeting: closed, ${options.length} options stored, ${shown} shown`);
    expect(cli.out).toContain("Options lines: 0 accepted, 1 failed, 0 pending, 0 other");
    expect(cli.out).toContain("Reposted lines: 0 accepted, 0 failed, 0 pending, 0 other");
    expect(cli.out).toContain(`Last failed: options:1-${shown}, nothing delivered since`);
    const jobId = /^Job (\S+) /.exec(cli.out.find((line) => line.startsWith("Job "))!)![1]!;
    expect(cli.out).toContain(`  select state, attempts, failure_category, outcome from app.jobs where id = '${jobId}';`);
    expect(cli.out.join("\n")).not.toContain("후보예요");
    const [queued] = await db<{ dedupe_key: string; kind: string; payload: Record<string, unknown>; producer_environment: string }[]>`
      select kind, payload, producer_environment, dedupe_key from app.jobs where id = ${jobId}
    `;
    expect(queued).toMatchObject({ dedupe_key: `room-options-repost:${binding}:${failed!.id}`, kind: ROOM_OPTIONS_REPOST_JOB, payload: { bindingId: binding, operator: "ops" }, producer_environment: "local" });
    // A second repost waits for the first.
    const again = admin();
    expect(await runAdmin(repostArgs(binding), again.deps)).toBe(1);
    expect(again.err.join("\n")).toMatch(/already queued/);

    expect(await runJob(db, jobId, repostHandler())).toBe("completed");
    const [line] = await reposts(room);
    const repostKey = `group-room:${binding}:options:1-${shown}:repost:${jobId}`;
    expect(line).toMatchObject({ key: repostKey, state: "queued" });
    // The same line as the one that failed, from the stored options and the done count.
    expect(line!.text).toBe(original);
    expect(line!.text).toMatch(/^'스터디' 일정 후보예요\.\n1\) /);
    expect(line!.text!.split("\n").at(-1)).toMatch(/^모임을 주선한 검토주최님이 저를 멘션하고 '1번으로 확정'처럼 원하시는 일정을 알려주시면 그 일정으로 최종 결정할게요\./);
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    // While the repost is on its way, nothing more is queued.
    const onItsWay = admin();
    expect(await runAdmin(repostArgs(binding), onItsWay.deps)).toBe(1);
    expect(onItsWay.err.join("\n")).toMatch(/on its way/);

    // The repost failed too: a new job for that failure, under its own key.
    const repostFailed = await settleLine(room, repostKey, "failed");
    const third = admin();
    expect(await runAdmin(repostArgs(binding), third.deps)).toBe(0);
    expect(third.out).toContain("Reposted lines: 0 accepted, 1 failed, 0 pending, 0 other");
    expect(third.out).toContain(`Last failed: options:1-${shown} (a repost), nothing delivered since`);
    const [next] = await db<{ dedupe_key: string }[]>`select dedupe_key from app.jobs where kind = ${ROOM_OPTIONS_REPOST_JOB} and payload ->> 'bindingId' = ${binding} and state = 'pending'`;
    expect(next!.dedupe_key).toBe(`room-options-repost:${binding}:${repostFailed}`);
  });

  it("queues and posts nothing while the organizer's confirmation or cancel is in flight", async () => {
    const { groupId, options, room } = await closedRoomMeeting();
    const binding = (await roomRow(room))!.id;
    await failOptionsLine(room, binding, Math.min(3, options.length));
    const choice = await db.begin((tx) => publishJob(tx, { dedupeKey: `choice:${randomUUID()}`, kind: ROOM_CHOICE_JOB, payload: { bindingId: binding, groupMeetingId: groupId } }));
    const cli = admin();
    expect(await runAdmin(repostArgs(binding), cli.deps)).toBe(1);
    expect(cli.err.join("\n")).toMatch(/confirmation or cancel is in flight/);
    expect(await runRepost(binding)).toMatchObject({ posted: false });
    expect(await reposts(room)).toEqual([]);
    // Once it is done, the repost goes ahead.
    await db`update app.jobs set state = 'completed', completed_at = now() where id = ${choice!}`;
    expect(await runRepost(binding)).toMatchObject({ posted: true });
    expect(await reposts(room)).toHaveLength(1);
  });

  it("queues and posts nothing unless an options line failed with none delivered since", async () => {
    // Nothing failed: the line is still on its way to the relay.
    const fresh = await closedRoomMeeting();
    const freshBinding = (await roomRow(fresh.room))!.id;
    const unfailed = admin();
    expect(await runAdmin(repostArgs(freshBinding), unfailed.deps)).toBe(1);
    expect(unfailed.err.join("\n")).toMatch(/no options line of that binding failed/);
    expect(await runRepost(freshBinding)).toMatchObject({ posted: false });
    // Accepted: the room has it.
    const shown = Math.min(3, fresh.options.length);
    await settleLine(fresh.room, `group-room:${freshBinding}:options:1-${shown}`, "accepted");
    expect(await runAdmin(repostArgs(freshBinding), admin().deps)).toBe(1);
    expect(await runRepost(freshBinding)).toMatchObject({ posted: false });
    expect(await reposts(fresh.room)).toEqual([]);

    // A failed line with a later repost the relay posted: the room has the options again.
    const { options, room } = await closedRoomMeeting();
    const binding = (await roomRow(room))!.id;
    await failOptionsLine(room, binding, Math.min(3, options.length));
    const posted = await runRepost(binding);
    expect(posted).toMatchObject({ posted: true });
    await settleLine(room, (await reposts(room))[0]!.key, "accepted");
    const delivered = admin();
    expect(await runAdmin(repostArgs(binding), delivered.deps)).toBe(1);
    expect(delivered.out).toContain("Reposted lines: 1 accepted, 0 failed, 0 pending, 0 other");
    expect(delivered.err.join("\n")).toMatch(/delivered, or is on its way/);
    expect(await runRepost(binding)).toMatchObject({ posted: false });
    expect(await reposts(room)).toHaveLength(1);
  });

  it("posts nothing for a meeting still collecting, and the CLI refuses it", async () => {
    const organizer = member("수집중");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { room } = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 4 }));
    const binding = (await roomRow(room))!.id;
    const cli = admin();
    expect(await runAdmin(repostArgs(binding), cli.deps)).toBe(1);
    expect(cli.err.join("\n")).toMatch(/meeting is collecting/);
    expect(await runRepost(binding)).toMatchObject({ posted: false });
    expect(await reposts(room)).toEqual([]);
  });

  it("posts nothing for a booked meeting, a detached room or an ended binding", async () => {
    const booked = await closedRoomMeeting();
    const bookedBinding = (await roomRow(booked.room))!.id;
    const confirmed = await say(booked.room, booked.organizer, "1번으로 확정");
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, booked.groupId))!.state).toBe("booked");
    expect(await runRepost(bookedBinding)).toMatchObject({ posted: false });
    expect(await reposts(booked.room)).toEqual([]);

    const detached = await closedRoomMeeting();
    const detachedBinding = (await roomRow(detached.room))!.id;
    await say(detached.room, member("아무나"), "Thyme 그만");
    expect((await roomRow(detached.room))!.detached).toBe(true);
    const cli = admin();
    expect(await runAdmin(repostArgs(detachedBinding), cli.deps)).toBe(1);
    expect(cli.err.join("\n")).toMatch(/detached/);
    expect(await runRepost(detachedBinding)).toMatchObject({ posted: false });
    expect(await reposts(detached.room)).toEqual([]);

    const ended = await closedRoomMeeting();
    const endedBinding = (await roomRow(ended.room))!.id;
    await db`update app.kakaotalk_room_meetings set ended_at = now(), organizer_name_ciphertext = null where id = ${endedBinding}`;
    expect(await runRepost(endedBinding)).toMatchObject({ posted: false });
    expect(await reposts(ended.room)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The room's actions in words (group-room-actions-in-words)

// The model calls a room action tool, with these arguments, in the call's turn.
const act = (action: RoomAction, input: { position?: number; confirm?: boolean } = {}) => (turn: Turn) => roomActionForTool(toolDeps(), turn.call, action, input);

describe("the room's actions in words (group-room-actions-in-words)", () => {
  it("books an option the organizer asks for in words only after the same member confirms in a later call", async () => {
    const { groupId, host, organizer, room } = await closedRoomMeeting();
    const lines = (await texts(room)).length;

    // Asked once: nothing is booked, nothing is posted, and the model gets the question.
    const asked = await callAccount(room, organizer, "Thyme 2번 시간으로 정하자", act("book", { position: 2 }));
    expect(asked.outcome).not.toBe("command");
    expect(asked.tool).toMatchObject({ done: false, outcome: "needs_confirmation" });
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect(await choiceJobs(groupId)).toHaveLength(0);
    expect(await texts(room)).toHaveLength(lines);

    // A yes inside the call that asked is no confirmation, however the model calls the tool.
    const same = await callAccount(room, organizer, "Thyme 2번 시간으로 정하자", async (turn) => {
      await act("book", { position: 2 })(turn);
      return act("book", { confirm: true, position: 2 })(turn);
    });
    expect(same.tool).toMatchObject({ done: false, outcome: "needs_confirmation" });
    expect(await choiceJobs(groupId)).toHaveLength(0);

    // The same member's later call confirms; a replay of the same tool call books nothing more.
    const confirmed = await callAccount(room, organizer, "Thyme 응, 확정해줘", async (turn) => {
      const first = await act("book", { confirm: true, position: 2 })(turn);
      const replay = await act("book", { confirm: true, position: 2 })(turn);
      return { first, replay };
    });
    expect(confirmed.tool).toMatchObject({ first: { done: true, outcome: "booking_started" }, replay: { done: true, outcome: "replayed" } });
    expect(await choiceJobs(groupId)).toHaveLength(1);
    expect(await runChoice(confirmed.receiptId)).toBe("completed");
    expect((await readGroup(db, groupId))!).toMatchObject({ chosen_position: 2, state: "booked" });
    expect(harness.google.createdEvents(host.email)).toHaveLength(1);
    expect((await texts(room)).at(-1)).toMatch(/^🔔'스터디' 모임이 /);
  });

  it("refuses a member who is not the organizer, a copied name included, and records no confirmation for them", async () => {
    const { groupId, organizer, room } = await closedRoomMeeting();
    const stranger = member("지나가던사람");
    const copycat = { ...member("x"), name: organizer.name };
    for (const who of [stranger, copycat]) {
      for (const [action, input] of [
        ["book", { confirm: true, position: 2 }],
        ["book", { position: 2 }],
        ["cancel", { confirm: true }],
        ["more", {}],
        ["claim", {}],
      ] as const) {
        const called = await callAccount(room, who, "Thyme 2번 시간으로 정하자", act(action, input));
        expect(called.tool, `${who.name} ${action}`).toMatchObject({ done: false, outcome: "not_organizer" });
      }
    }
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect(await choiceJobs(groupId)).toHaveLength(0);
    // The organizer's own confirm, with no ask of theirs, only asks.
    const organizerYes = await callAccount(room, organizer, "Thyme 응, 확정해줘", act("book", { confirm: true, position: 2 }));
    expect(organizerYes.tool).toMatchObject({ done: false, outcome: "needs_confirmation" });
    expect(await choiceJobs(groupId)).toHaveLength(0);
  });

  it("does not take another member's yes, or a yes for another option or action, for the organizer's", async () => {
    const { groupId, organizer, room } = await closedRoomMeeting();
    await callAccount(room, organizer, "Thyme 2번 시간으로 정하자", act("book", { position: 2 }));
    // Another member's yes is refused as theirs to give, and records nothing.
    const other = await callAccount(room, member("끼어든사람"), "Thyme 응 해줘", act("book", { confirm: true, position: 2 }));
    expect(other.tool).toMatchObject({ outcome: "not_organizer" });
    // The organizer's yes for option 1, or to cancel, is not the yes they were asked for.
    const otherOption = await callAccount(room, organizer, "Thyme 응 1번 시간으로 해줘", act("book", { confirm: true, position: 1 }));
    expect(otherOption.tool).toMatchObject({ done: false, outcome: "needs_confirmation" });
    const cancel = await callAccount(room, organizer, "Thyme 응 취소해줘", act("cancel", { confirm: true }));
    expect(cancel.tool).toMatchObject({ done: false, outcome: "needs_confirmation" });
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect(await choiceJobs(groupId)).toHaveLength(0);
    // Their yes for the option they were asked about books it.
    const yes = await callAccount(room, organizer, "Thyme 응 2번 시간으로 해줘", act("book", { confirm: true, position: 2 }));
    expect(yes.tool).toMatchObject({ done: true, outcome: "booking_started" });
    expect(await runChoice(yes.receiptId)).toBe("completed");
    expect((await readGroup(db, groupId))!).toMatchObject({ chosen_position: 2, state: "booked" });
  });

  it("closes at once and posts the options, with no confirmation, and asks for the next options at once", async () => {
    const organizer = member("바로마감");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room, token } = await roomMeeting(host.hostAccountId, organizer, newRoom({ members: 4 }));
    // Nobody done: nothing to close, said by the fixed line, which replaces the model's reply.
    const empty = await callAccount(room, organizer, "Thyme 이제 그만 받고 마감해줘", act("close"));
    expect(empty).toMatchObject({ replyState: "replaced", tool: { outcome: "nobody_done" } });
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    // Someone else cannot close it.
    await googleMember(token, PEOPLE[3]!);
    expect((await callAccount(room, member("남"), "Thyme 마감해줘", act("close"))).tool).toMatchObject({ done: false, outcome: "not_organizer" });
    expect((await readGroup(db, groupId))!.state).toBe("collecting");

    const closed = await callAccount(room, organizer, "Thyme 이제 그만 받고 마감해줘", act("close"));
    expect(closed).toMatchObject({ replyState: "replaced", tool: { done: true, outcome: "closed" } });
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect((await texts(room)).at(-1)).toBe("마감했어요. 모임 시간 후보를 찾아 이 방에 올릴게요.");

    expect((await runClose(groupId)).length).toBeGreaterThan(0);
    const more = await callAccount(room, organizer, "타임래빗 다른 시간도 보여줘", act("more"));
    expect(["more", "no_more"]).toContain((more.tool as { outcome: string }).outcome);
    expect((more.tool as { outcome: string }).outcome).not.toBe("needs_confirmation");
    // The next options' fixed line replaces the model's reply, as the close's does.
    expect(more.replyState).toBe("replaced");
    expect((await callAccount(room, member("남"), "타임래빗 다른 시간도 보여줘", act("more"))).tool).toMatchObject({ outcome: "not_organizer" });
  });

  it("cancels at the organizer's words only after they confirm, and tells the room and the host", async () => {
    const organizer = member("취소하는사람");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room } = await roomMeeting(host.hostAccountId, organizer);
    const asked = await callAccount(room, organizer, "Thyme 이 모임 없던 걸로 하자", act("cancel"));
    expect(asked.tool).toMatchObject({ done: false, outcome: "needs_confirmation" });
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    expect((await roomRow(room))!.ended).toBe(false);

    const confirmed = await callAccount(room, organizer, "Thyme 응 취소해줘", act("cancel", { confirm: true }));
    expect(confirmed).toMatchObject({ replyState: "replaced", tool: { done: true, outcome: "cancelled" } });
    expect((await readGroup(db, groupId))!.state).toBe("cancelled");
    expect((await roomRow(room))!.ended).toBe(true);
    expect((await texts(room)).at(-1)).toMatch(/모임을 취소했어요/);
    expect((await hostNotices(host.hostAccountId)).length).toBeGreaterThan(0);
  });

  it("stops at anyone's words only after the same member confirms, and a different member's yes does not count", async () => {
    const organizer = member("주최");
    const host = await linkedHost();
    await claimFor(organizer, host.hostAccountId);
    const { groupId, room } = await roomMeeting(host.hostAccountId, organizer);
    const quiet = member("조용히시킨사람");
    const asked = await callAccount(room, quiet, "타임래빗 이제 이 방에서는 조용히 해줘", act("stop"));
    expect(asked.tool).toMatchObject({ done: false, outcome: "needs_confirmation" });
    expect((await roomRow(room))!.detached).toBe(false);

    // Someone else's yes asks that member in turn and stops nothing.
    const other = await callAccount(room, member("다른사람"), "타임래빗 응", act("stop", { confirm: true }));
    expect(other.tool).toMatchObject({ done: false, outcome: "needs_confirmation" });
    expect((await roomRow(room))!.detached).toBe(false);

    const confirmed = await callAccount(room, quiet, "타임래빗 응, 조용히 해줘", act("stop", { confirm: true }));
    expect(confirmed).toMatchObject({ replyState: "replaced", tool: { done: true, outcome: "detached" } });
    expect((await roomRow(room))!).toMatchObject({ detached: true, ended: false });
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    expect((await texts(room)).at(-1)).toBe("알겠어요. 이 방에서는 더 말하지 않을게요.");
    // The fixed command is still the fast path and needs no confirmation.
    const fast = await closedRoomMeeting();
    expect((await say(fast.room, member("아무나"), "Thyme 그만")).outcome).toBe("command");
    expect((await roomRow(fast.room))!.detached).toBe(true);
  });

  it("does nothing in an open chat, while the phone is the active relay, or while room meetings are off", async () => {
    const { organizer, room } = await closedRoomMeeting();
    const called = await callAccount(room, organizer, "Thyme 이제 마감해줘", async (turn) => ({
      off: await roomActionForTool(toolDeps({ enabled: false }), turn.call, "close"),
      phone: await roomActionForTool(toolDeps({ activeRelay: "android" }), turn.call, "close"),
    }));
    expect(called.tool).toMatchObject({ off: { outcome: "unavailable" }, phone: { outcome: "unavailable" } });
    const open = newRoom({ openChat: true });
    await say(open, member("오픈"), "안녕");
    expect(await texts(open)).toEqual([]);
  });
});
