import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { addDays, localDate } from "../../lib/contracts/timezone";
import { deliverNextAfterTurn } from "../../lib/server/conversations";
import { GROUP_NAMES, GROUP_TURN_JOB, keepCall, receiveGroupMessage } from "../../lib/server/kakaotalk-groups";
import { createGroupTurnHandler } from "../../lib/server/kakaotalk-group-turn";
import { kakaotalkUserHash } from "../../lib/server/kakaotalk-identities";
import { type RoomToolCall, startGroupMeetingForTool } from "../../lib/server/kakaotalk-room-tools";
import type { ExtractedCall } from "../../lib/server/kakaotalk-room-terms";
import type { RoomCommandDependencies } from "../../lib/server/kakaotalk-room-commands";
import { channelHash } from "../../lib/server/photon-receiver";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { imessageHarness } from "./support/imessage";
import { kakaotalkRelay, newKakaoTalkRoom } from "./support/kakaotalk-relay";
import { jobFor, runJob, testTokenKey } from "./support/requests";

// Calls in a burst answered together (kakaotalk-group-conversations design 9),
// against the local stack. Every member message goes through the Mac relay's
// webhook and its receipt job, as on the Mac mini. A call while the group's
// last input still waits for its turn joins it; a new input waits out its
// batch window (KAKAOTALK_GROUP_BATCH_SECONDS) in its kakaotalk_group_turn job
// before its turn starts; a call while a turn runs joins the input queued
// behind it. The room's fixed commands stay immediate, and a batch counts once
// toward the daily replies.

const db = testDatabase();
let photon: FakePhoton;
const im = imessageHarness(db, () => photon);
const mac = kakaotalkRelay(db, { KAKAOTALK_ACTIVE_RELAY: "mac" });
const saved: Record<string, string | undefined> = {};
const made: string[] = [];

beforeAll(async () => {
  photon = await startFakePhoton();
  // The service-wide count of group replies a day is shared with other suites.
  saved.KAKAOTALK_GROUPS_DAILY_REPLIES = process.env.KAKAOTALK_GROUPS_DAILY_REPLIES;
  process.env.KAKAOTALK_GROUPS_DAILY_REPLIES = "1000000";
  saved.KAKAOTALK_GROUP_BATCH_SECONDS = process.env.KAKAOTALK_GROUP_BATCH_SECONDS;
  saved.KAKAOTALK_ROOM_MEETINGS = process.env.KAKAOTALK_ROOM_MEETINGS;
});

afterEach(() => {
  delete process.env.KAKAOTALK_GROUP_DAILY_REPLIES;
  delete process.env.KAKAOTALK_ROOM_MEETINGS;
});

afterAll(async () => {
  await db`
    update app.imessage_outbox set state = 'suppressed', failure_category = 'test', recipient_ciphertext = null, text_ciphertext = null, completed_at = now()
    where channel = 'kakaotalk' and state in ('waiting', 'queued')
      and recipient_hash = any(${made.map((roomId) => channelHash(testTokenKey, "kakaotalk", "space", roomId))}::text[])
  `;
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await photon.close();
  await db.end();
});

beforeEach(() => {
  process.env.KAKAOTALK_GROUP_BATCH_SECONDS = "5";
});

type Room = { readonly roomId: string; readonly hash: string };

function newRoom(): Room {
  const roomId = newKakaoTalkRoom();
  made.push(roomId);
  return { hash: channelHash(testTokenKey, "kakaotalk", "space", roomId), roomId };
}

let lastUser = 860_000_000_000 + Math.floor(Math.random() * 1_000_000) * 1000;
const userOf = new Map<string, string>();
function userId(name: string) {
  if (!userOf.has(name)) userOf.set(name, String((lastUser += 1)));
  return userOf.get(name)!;
}

let lastLog = BigInt(Date.now()) * 1_000_000n + BigInt(Math.floor(Math.random() * 1_000_000));

// A member's message through the Mac relay's webhook, stored as a receipt.
async function post(room: Room, name: string, text: string) {
  lastLog += 1n;
  const event = {
    activeMembersCount: 5,
    eventId: `${room.roomId}:log:${lastLog}`,
    isOpenChat: false,
    kind: "group_message",
    postedAt: new Date().toISOString(),
    relay: "mac",
    roomId: room.roomId,
    roomName: "주말 모임",
    senderName: name,
    senderUserId: userId(name),
    text,
  };
  expect((await mac.post(event)).status).toBe(200);
  const [receipt] = await db<{ id: string }[]>`select id from app.imessage_receipts where message_id = ${`kakaotalk:${event.eventId}`}`;
  return receipt!.id;
}

// The room's fixed commands on, as with KAKAOTALK_ROOM_MEETINGS (the other
// messages here go to the conversation with them off).
const rooms: RoomCommandDependencies = { activeRelay: "mac", db, enabled: true, names: GROUP_NAMES, origin: "http://localhost:3000", tokenKey: testTokenKey, tokenKeys: [testTokenKey] };

// Posts a member's message and runs its receipt job; its outcome.
async function say(room: Room, name: string, text: string, options: { readonly commands?: boolean } = {}) {
  const receiptId = await post(room, name, text);
  expect(await im.runReceipt(receiptId, options.commands ? { ...im.receiptDeps(), rooms } : im.receiptDeps())).toBe("completed");
  const [after] = await db<{ outcome: string }[]>`select outcome from app.imessage_receipts where id = ${receiptId}`;
  return after!.outcome;
}

async function inputsOf(room: Room) {
  return db<{ id: string; message: string; state: string; session_id: string | null }[]>`
    select i.id, i.message, i.state, i.session_id from app.conversation_inputs i
    join app.discussions d on d.id = i.discussion_id
    join app.kakaotalk_groups g on g.id = d.principal_id
    where d.principal_type = 'kakaotalk_group' and g.room_hash = ${room.hash}
    order by i.accepted_at, i.id
  `;
}

async function rowsOf(room: Room, kind = "turn") {
  return db<{ id: string; input_id: string | null; state: string; dedupe_key: string }[]>`
    select id, input_id, state, dedupe_key from app.imessage_outbox where recipient_hash = ${room.hash} and kind = ${kind} order by created_at, id
  `;
}

// Runs an input's turn job as the worker would, recording how long it waited.
async function runTurnJob(inputId: string, batchSeconds = 5) {
  const job = await jobFor(db, GROUP_TURN_JOB, inputId);
  expect(job?.state).toBe("pending");
  const waited: number[] = [];
  const handler = createGroupTurnHandler(() => ({
    batchSeconds,
    conversation: im.receiptDeps().conversation,
    sleep: async (milliseconds) => {
      waited.push(milliseconds);
    },
  }));
  expect(await runJob(db, job!.id, handler)).toBe("completed");
  return waited;
}

const sentTo = (sessionId: string) => im.sessions.get(sessionId)?.sent.map((entry) => entry.message) ?? [];

async function groupIdOf(room: Room) {
  const [group] = await db<{ id: string }[]>`select id from app.kakaotalk_groups where room_hash = ${room.hash}`;
  return group!.id;
}

// The tools' view of the turn an input is running in.
async function toolCall(room: Room, inputId: string): Promise<RoomToolCall> {
  const groupId = await groupIdOf(room);
  const [input] = await db<{ discussion_id: string; session_id: string }[]>`select discussion_id, session_id from app.conversation_inputs where id = ${inputId}`;
  return {
    auth: { attributes: { audience: "group_chat", discussionId: input!.discussion_id, generation: "1", groupId }, principalId: `group:${groupId}`, principalType: "user" } as never,
    callId: randomUUID(),
    sessionId: input!.session_id,
  };
}

// The calling message as the extraction reads it: it asks when it says 잡아줘,
// and gives its ISO dates.
function readCall(message: string): ExtractedCall {
  const dates = message.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  const asks = /잡아\s*줘/.test(message);
  return { asksSomethingElse: !asks, asksToSchedule: asks, durationMinutes: null, participants: null, place: null, purpose: null, rangeEnd: dates.at(-1) ?? null, rangeStart: dates[0] ?? null };
}

const toolDeps = () => ({
  activeRelay: "mac" as const,
  db,
  enabled: true,
  extractor: () => async (message: string) => readCall(message),
  origin: "http://localhost:3000",
  tokenKey: testTokenKey,
  tokenKeys: [testTokenKey],
});

describe("calls in a burst (design 9)", () => {
  it("answers three rapid calls in one turn whose input lists them in order, with one reply", async () => {
    const room = newRoom();
    expect(await say(room, "Kim", "이번 주말에 다같이 볼까?")).toBe("ignored");
    expect(await say(room, "Lee", "타임래빗, 토요일 점심 어때?")).toBe("forwarded");
    expect(await say(room, "Park", "@Thyme 일요일은 안 돼?")).toBe("forwarded");
    expect(await say(room, "Kim", "난 토요일이 좋아")).toBe("ignored");
    expect(await say(room, "Choi", "Thyme 몇 시간 정도 잡을까?")).toBe("forwarded");

    const [input, ...others] = await inputsOf(room);
    expect(others).toEqual([]);
    expect(input!.message).toBe(
      [
        "[KakaoTalk group] 주말 모임",
        "Earlier messages:",
        "Kim: 이번 주말에 다같이 볼까?",
        "",
        "Messages to you (3), in order:",
        "[call 1] Lee: 타임래빗, 토요일 점심 어때?",
        "[call 2] Park: @Thyme 일요일은 안 돼?",
        "  Kim: 난 토요일이 좋아",
        "[call 3] Choi: Thyme 몇 시간 정도 잡을까?",
      ].join("\n"),
    );
    // Held for its window: nothing reached the model yet, and one reply waits
    // for its turn. (Its state is not read: other suites on the same stack
    // suppress every KakaoTalk row still waiting when they start.)
    expect(input!.state).toBe("accepted");
    expect((await rowsOf(room)).map((row) => [row.input_id, row.dedupe_key])).toEqual([[input!.id, `group-input:${input!.id}`]]);
    // The context went with the calls.
    const [kept] = await db<{ count: number }[]>`
      select count(*)::int as count from app.kakaotalk_group_messages m join app.kakaotalk_groups g on g.id = m.group_id where g.room_hash = ${room.hash}
    `;
    expect(kept!.count).toBe(0);

    // The job waits out what is left of the window, then starts the one turn.
    const waited = await runTurnJob(input!.id);
    expect(waited).toHaveLength(1);
    expect(waited[0]).toBeGreaterThan(0);
    expect(waited[0]).toBeLessThanOrEqual(5000);
    const [sent] = await inputsOf(room);
    expect(sent!.state).toBe("sent");
    expect(sentTo(sent!.session_id!)).toEqual([input!.message]);

    await im.endTurn(input!.id, "토요일 점심이 좋겠어요. 일요일이 어려운 분도 계시니 토요일로 보고, 두 시간이면 충분해요.");
    expect((await inputsOf(room)).map((row) => row.state)).toEqual(["completed"]);
    expect(await rowsOf(room)).toHaveLength(1);
  });

  it("starts a new turn for a call after the turn finished", async () => {
    const room = newRoom();
    expect(await say(room, "Lee", "타임래빗 안녕")).toBe("forwarded");
    const [first] = await inputsOf(room);
    await runTurnJob(first!.id);
    await im.endTurn(first!.id, "안녕하세요!");

    expect(await say(room, "Park", "@Thyme 이번 주 언제가 좋아?")).toBe("forwarded");
    const inputs = await inputsOf(room);
    expect(inputs.map((input) => input.state)).toEqual(["completed", "accepted"]);
    expect(inputs[1]!.message).toBe("[KakaoTalk group] 주말 모임\nMessage to you:\nPark: @Thyme 이번 주 언제가 좋아?");
    expect((await rowsOf(room)).map((row) => row.input_id)).toEqual(inputs.map((input) => input.id));
    expect(await jobFor(db, GROUP_TURN_JOB, inputs[1]!.id)).toMatchObject({ state: "pending" });
  });

  it("joins calls made while a turn runs into one input behind it, delivered when that turn ends", async () => {
    process.env.KAKAOTALK_GROUP_BATCH_SECONDS = "0";
    const room = newRoom();
    expect(await say(room, "Lee", "타임래빗 토요일 어때?")).toBe("forwarded");
    // With no window the call's turn starts at once, as before batching.
    const [running] = await inputsOf(room);
    expect(running!.state).toBe("sent");
    expect(await jobFor(db, GROUP_TURN_JOB, running!.id)).toBeNull();

    expect(await say(room, "Park", "@Thyme 일요일은?")).toBe("forwarded");
    expect(await say(room, "Choi", "Thyme 나도 일요일!")).toBe("forwarded");
    const inputs = await inputsOf(room);
    expect(inputs.map((input) => input.state)).toEqual(["sent", "accepted"]);
    expect(inputs[1]!.message).toBe("[KakaoTalk group] 주말 모임\nMessages to you (2), in order:\n[call 1] Park: @Thyme 일요일은?\n[call 2] Choi: Thyme 나도 일요일!");
    expect((await rowsOf(room)).map((row) => row.input_id)).toEqual(inputs.map((input) => input.id));

    await im.endTurn(running!.id, "토요일 좋아요.");
    await deliverNextAfterTurn(im.receiptDeps().conversation, running!.session_id!);
    const [, next] = await inputsOf(room);
    expect(next!.state).toBe("sent");
    expect(sentTo(running!.session_id!)).toEqual([running!.message, next!.message]);
  });

  it("lists a call its retried receipt joined once", async () => {
    const room = newRoom();
    expect(await say(room, "Lee", "타임래빗 토요일 어때?")).toBe("forwarded");
    const receiptId = await post(room, "Park", "@Thyme 일요일은?");
    expect(await im.processTwice(receiptId)).toBe("completed");
    const [input, ...others] = await inputsOf(room);
    expect(others).toEqual([]);
    expect(input!.message).toBe("[KakaoTalk group] 주말 모임\nMessages to you (2), in order:\n[call 1] Lee: 타임래빗 토요일 어때?\n[call 2] Park: @Thyme 일요일은?");
  });

  it("keeps the room's fixed commands immediate while a batch waits", async () => {
    // Room lines are posted only with room meetings on (kakaotalk-room-switch.ts).
    process.env.KAKAOTALK_ROOM_MEETINGS = "1";
    const room = newRoom();
    expect(await say(room, "Lee", "타임래빗 토요일 어때?")).toBe("forwarded");
    expect(await say(room, "Park", "/help", { commands: true })).toBe("command");
    // The help line is queued for the relay at once, not behind the batch's turn.
    const [help] = await rowsOf(room, "notice");
    expect(help!.dedupe_key).toContain("help:");
    expect(help!.input_id).toBeNull();
    expect(await say(room, "Choi", "@Thyme 일요일은?")).toBe("forwarded");
    const [input] = await inputsOf(room);
    expect(input!.state).toBe("accepted");
    expect(input!.message).not.toContain("/help");
    expect(input!.message).toContain("Messages to you (2), in order:");
  });

  it("counts a batch once toward the group's daily replies", async () => {
    process.env.KAKAOTALK_GROUP_DAILY_REPLIES = "1";
    const room = newRoom();
    // The first call takes the day's one reply; the others join it at no cost.
    expect(await say(room, "Lee", "타임래빗 토요일 어때?")).toBe("forwarded");
    expect(await say(room, "Park", "@Thyme 일요일은?")).toBe("forwarded");
    expect(await say(room, "Choi", "Thyme 몇 시?")).toBe("forwarded");
    const [input] = await inputsOf(room);
    expect(input!.message).toContain("Messages to you (3), in order:");
    expect(await rowsOf(room)).toHaveLength(1);

    await runTurnJob(input!.id);
    await im.endTurn(input!.id, "토요일 점심 12시는 어떠세요?");
    // The day's reply is spent: a call after the batch's turn is kept as context.
    expect(await say(room, "Kim", "타임래빗 다시 물어볼게")).toBe("ignored");
    expect(await inputsOf(room)).toHaveLength(1);
    expect(await rowsOf(room)).toHaveLength(1);
  });

  it("records one input for two calls whose receipts are processed at once", async () => {
    const room = newRoom();
    expect(await say(room, "Kim", "주말에 볼까?")).toBe("ignored");
    const deps = { conversation: im.receiptDeps().conversation, roomMeetings: false, tokenKey: testTokenKey, tokenKeys: [testTokenKey] };
    const message = (name: string, text: string) => ({ receiptId: randomUUID(), roomId: room.roomId, roomName: "주말 모임", senderName: name, sentAt: null, text });
    const outcomes = await Promise.all([
      db.begin((tx) => receiveGroupMessage(tx, deps, message("Lee", "타임래빗 토요일 어때?"))),
      db.begin((tx) => receiveGroupMessage(tx, deps, message("Park", "@Thyme 일요일은?"))),
    ]);
    expect(outcomes).toEqual(["forwarded", "forwarded"]);
    const [input, ...others] = await inputsOf(room);
    expect(others).toEqual([]);
    expect(input!.message).toContain("Messages to you (2), in order:");
    expect(await rowsOf(room)).toHaveLength(1);
  });

  it("still sends a batch's reply when a room meeting tool posts a fixed line for its first call", async () => {
    process.env.KAKAOTALK_ROOM_MEETINGS = "1";
    const room = newRoom();
    const from = addDays(localDate(new Date(), "Asia/Seoul"), 3);
    const to = addDays(from, 2);
    const first = `타임래빗 ${from}부터 ${to} 사이에 모임 잡아줘`;
    const receiptId = await post(room, "Lee", first);
    expect(await im.runReceipt(receiptId)).toBe("completed");
    // The first call's facts, as the receipt keeps them with room meetings on.
    await keepCall(db, testTokenKey, await groupIdOf(room), receiptId, { name: "Lee", roomName: "주말 모임", text: first, userHash: kakaotalkUserHash(testTokenKey, userId("Lee")) });
    expect(await say(room, "Park", "@Thyme 장소는 어디가 좋을까?")).toBe("forwarded");
    const [input] = await inputsOf(room);
    await runTurnJob(input!.id);

    expect(await startGroupMeetingForTool(toolDeps(), await toolCall(room, input!.id), {})).toMatchObject({ started: true });
    const lines = await db<{ id: string }[]>`select id from app.imessage_outbox where input_id = ${input!.id} and kind = 'notice'`;
    expect(lines.length).toBeGreaterThan(0);

    await im.endTurn(input!.id, "장소는 다들 가까운 강남역이 어떨까요?");
    const [reply] = await rowsOf(room);
    await im.send(reply!.id);
    const [after] = await db<{ failure_category: string | null }[]>`select failure_category from app.imessage_outbox where id = ${reply!.id}`;
    expect(after!.failure_category).not.toBe("fixed_reply");
  });

  it("starts nothing and posts nothing for a batch whose first call does not ask for a meeting", async () => {
    process.env.KAKAOTALK_ROOM_MEETINGS = "1";
    const room = newRoom();
    const receiptId = await post(room, "Lee", "타임래빗 안녕");
    expect(await im.runReceipt(receiptId)).toBe("completed");
    await keepCall(db, testTokenKey, await groupIdOf(room), receiptId, { name: "Lee", roomName: "주말 모임", text: "타임래빗 안녕", userHash: kakaotalkUserHash(testTokenKey, userId("Lee")) });
    expect(await say(room, "Park", "@Thyme 모임 잡아줘")).toBe("forwarded");
    const [input] = await inputsOf(room);
    await runTurnJob(input!.id);

    expect(await startGroupMeetingForTool(toolDeps(), await toolCall(room, input!.id), {})).toMatchObject({ outcome: "not_asked", started: false });
    expect(await db`select 1 from app.imessage_outbox where input_id = ${input!.id} and kind = 'notice'`).toHaveLength(0);
  });

  it("leaves an input a turn's end already delivered to it", async () => {
    const room = newRoom();
    expect(await say(room, "Lee", "타임래빗 안녕")).toBe("forwarded");
    const [input] = await inputsOf(room);
    // Delivered meanwhile (here by its window's end on another worker).
    await runTurnJob(input!.id, 0);
    const [sent] = await inputsOf(room);
    expect(sent!.state).toBe("sent");
    await db`update app.jobs set state = 'pending', outcome = null, completed_at = null where kind = ${GROUP_TURN_JOB} and dedupe_key = ${input!.id}`;
    const job = await jobFor(db, GROUP_TURN_JOB, input!.id);
    const waited: number[] = [];
    const handler = createGroupTurnHandler(() => ({ batchSeconds: 5, conversation: im.receiptDeps().conversation, sleep: async (ms) => void waited.push(ms) }));
    expect(await runJob(db, job!.id, handler)).toBe("completed");
    expect(waited).toEqual([]);
    expect(sentTo(sent!.session_id!)).toEqual([input!.message]);
  });
});
