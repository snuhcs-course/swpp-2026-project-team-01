import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MacRelay } from "../../apps/kakaotalk-mac-relay/src/relay";
import { FakeKakao, FakeMessenger, FakeUi, RECORDED } from "../../apps/kakaotalk-mac-relay/src/testing";
import { KAKAOTALK_PREFIX } from "../../lib/contracts/messaging-channel";
import { runCommand } from "../../lib/server/commands";
import { calendarConnectUrl, imessageCommands, LINK_TEXTS, readImessageStatus } from "../../lib/server/imessage-links";
import { IMESSAGE_SEND_JOB, recordOutbound } from "../../lib/server/imessage-outbox";
import { ROOM_CALL_JOB } from "../../lib/server/kakaotalk-groups";
import { queueKakaoTalkLeave, receiveKakaoTalkClaim, receiveKakaoTalkHeartbeat, receiveKakaoTalkResult } from "../../lib/server/kakaotalk-outbox";
import { receiveKakaoTalkWebhook } from "../../lib/server/kakaotalk-receiver";
import { channelHash } from "../../lib/server/photon-receiver";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { hostWithUser, imessageHarness } from "./support/imessage";
import { kakaotalkRelay, newKakaoTalkRoom, RELAY_INBOUND_SECRET, RELAY_OUTBOX_SECRET, relayRoutes, TEST_KAKAOTALK_ID } from "./support/kakaotalk-relay";
import { createTestRequest, testTokenKey } from "./support/requests";
import { makeHostReady } from "./support/ready-host";
import { REQUESTER_IMESSAGE_OPERATIONS } from "../../lib/contracts/requester-imessage";
import { type CommandDefinition } from "../../lib/server/commands";
import { createRequesterImessageLinkCommand, readRequesterImessageStatus } from "../../lib/server/requester-imessage-links";
import { REQUESTER_LINK_TEXTS } from "../../lib/server/requester-imessage-bindings";

// The Mac relay (host-kakaotalk-mac-relay task 3.4 and group 2) against the
// local stack: the daemon's own loop (apps/kakaotalk-mac-relay/src/relay.ts)
// signs with its own signer and calls the real routes, with a stand-in
// database (the rows recorded on the Mac mini) and a stand-in kakaocli. A host
// links by sending the code in a new 1:1 chat, the welcome and Thyme's reply
// land in that room, and a notice goes out with no nudge first. Around it: the
// standby relay's refusals, a switch of relays, a reply that lands in another
// room, a locked screen, and leaving a group.

const db = testDatabase();
let photon: FakePhoton;
const im = imessageHarness(db, () => photon);
const mac = kakaotalkRelay(db, { KAKAOTALK_ACTIVE_RELAY: "mac" });
const phone = kakaotalkRelay(db);
const channels = { imessage: null, kakaotalk: TEST_KAKAOTALK_ID, whatsapp: null };

beforeAll(async () => {
  photon = await startFakePhoton();
});

afterAll(async () => {
  await db`delete from app.kakaotalk_relay_heartbeats`;
  await photon.close();
  await db.end();
});

function macRelay(deps = mac.deps) {
  const kakao = new FakeKakao();
  const ui = new FakeUi(kakao);
  const messenger = new FakeMessenger(kakao);
  const relay = new MacRelay({
    config: { groupEvents: false, inboundSecret: RELAY_INBOUND_SECRET, outboxSecret: RELAY_OUTBOX_SECRET },
    db: kakao,
    landingMs: 50,
    landingStepMs: 10,
    messenger,
    now: Date.now,
    post: relayRoutes(deps),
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

function command(hostAccountId: string, operation: string, input: unknown = {}) {
  const commands = imessageCommands({
    kakaotalkAccountId: TEST_KAKAOTALK_ID,
    lineNumber: "",
    origin: "http://localhost:3000",
    tokenKey: testTokenKey,
    tokenKeys: [testTokenKey],
  });
  return runCommand({ authenticate: async () => ({ id: hostAccountId, kind: "host_account" }), db }, commands[operation]!, {
    input,
    resourceId: hostAccountId,
    retryKey: randomUUID(),
  });
}

// Runs the receipt jobs the watcher's events stored, oldest first; their outcomes.
async function receipts(roomId: string, deps?: ReturnType<typeof im.receiptDeps>) {
  const rows = await db<{ id: string }[]>`
    select id from app.imessage_receipts
    where message_id like ${`kakaotalk:${roomId}:log:%`} and outcome is null
    order by received_at, id
  `;
  const outcomes: string[] = [];
  for (const row of rows) {
    await im.runReceipt(row.id, deps);
    const [after] = await db<{ outcome: string }[]>`select outcome from app.imessage_receipts where id = ${row.id}`;
    outcomes.push(after!.outcome);
  }
  return outcomes;
}

// Runs the send jobs that freeze a room's rows for the relay.
async function prepare(roomId: string) {
  const rows = await db<{ id: string }[]>`
    select o.id from app.imessage_outbox o
    join app.jobs j on j.kind = ${IMESSAGE_SEND_JOB} and j.dedupe_key = 'outbox:' || o.id::text and j.state = 'pending'
    where o.recipient_hash = ${mac.hash(roomId)} and o.state in ('waiting', 'queued')
    order by o.created_at, o.id
  `;
  for (const row of rows) await im.send(row.id);
}

async function rowOf(id: string) {
  const [row] = await db<{ state: string; failure_category: string | null; kind: string }[]>`
    select state, failure_category, kind from app.imessage_outbox where id = ${id}
  `;
  return row!;
}

// A host who adds the account and sends the code from a new 1:1 chat on the Mac.
async function linkedHost(name: string) {
  const { hostAccountId } = await hostWithUser(db);
  expect((await command(hostAccountId, "imessage.link.create", { channel: "kakaotalk" })).ok).toBe(true);
  const pending = await readImessageStatus(db, [testTokenKey], hostAccountId, channels);
  if (pending.state !== "pending") throw new Error(`Expected a pending code, got ${pending.state}.`);
  const roomId = newKakaoTalkRoom();
  const userId = String(910_000_000 + Math.floor(Math.random() * 1_000_000));
  current.kakao.addRoom({ chatId: roomId, directMemberUserId: userId, memberNames: [name] });
  current.kakao.add(roomId, userId, pending.code);
  expect(await current.relay.watchOnce()).toBe(1);
  expect(await receipts(roomId)).toEqual(["link_received"]);
  await prepare(roomId);
  const [binding] = await db<{ id: string }[]>`select id from app.imessage_bindings where host_account_id = ${hostAccountId} and state = 'active'`;
  return { bindingId: binding!.id, hostAccountId, roomId, userId };
}

describe("a host on the Mac relay", () => {
  it("links by the code, and the welcome and Thyme's reply land in the host's own room", async () => {
    const host = await linkedHost("박도현");
    expect(await readImessageStatus(db, [testTokenKey], host.hostAccountId, channels)).toMatchObject({ channel: "kakaotalk", sender: "박도현", state: "linked" });

    const welcome = await current.relay.claimOnce();
    expect(welcome).toMatchObject({ outcome: { outcome: "accepted" }, status: "done" });
    expect(current.messenger.sent.at(-1)).toEqual({ chatId: host.roomId, name: "박도현", text: LINK_TEXTS.welcomeCalendar(calendarConnectUrl("http://localhost:3000")) });
    expect(await current.relay.claimOnce()).toEqual({ status: "idle" });

    // The host writes; the text reaches the model marked [KakaoTalk]; the reply lands in the same room.
    current.kakao.add(host.roomId, host.userId, "Hello Thyme");
    expect(await current.relay.watchOnce()).toBe(1);
    expect(await receipts(host.roomId)).toEqual(["forwarded"]);
    const [input] = (await im.inputsOf(host.hostAccountId)).slice(-1);
    expect(input!.message).toBe(`${KAKAOTALK_PREFIX}Hello Thyme`);
    await im.endTurn(input!.id, "Hi! Let's set up your meetings.");
    await prepare(host.roomId);
    expect(await current.relay.claimOnce()).toMatchObject({ outcome: { outcome: "accepted" } });
    expect(current.kakao.messages_.at(-1)).toMatchObject({ authorId: RECORDED.account, chatId: host.roomId, text: "Hi! Let's set up your meetings." });
    // The relay's own reply is not forwarded back.
    expect(await current.relay.watchOnce()).toBe(0);

    // A notice the service starts goes out as content, with no nudge first.
    const { id } = await db.begin((tx) =>
      recordOutbound(tx, {
        bindingId: host.bindingId,
        dedupeKey: `test:${randomUUID()}`,
        hostAccountId: host.hostAccountId,
        kind: "notice",
        recipient: { address: host.roomId, spaceId: host.roomId },
        recipientHash: mac.hash(host.roomId),
        text: "Request 6ADSRV from Eunwoo: Tuesday 3pm, Gangnam.",
        tokenKey: testTokenKey,
      }),
    );
    await prepare(host.roomId);
    expect(await current.relay.claimOnce()).toMatchObject({ id, outcome: { outcome: "accepted" } });
    expect(await rowOf(id)).toMatchObject({ state: "accepted" });
    const [nudges] = await db<{ count: number }[]>`select count(*)::int as count from app.imessage_outbox where kind = 'nudge' and recipient_hash = ${mac.hash(host.roomId)}`;
    expect(nudges!.count).toBe(0);
  });

  it("reports a reply that lands in another room as uncertain, never resends it, and lists it in the operator snapshot", async () => {
    const host = await linkedHost("Wrong Room Host");
    current.messenger.into = RECORDED.group;
    const result = await current.relay.claimOnce();
    expect(result).toMatchObject({ outcome: { outcome: "uncertain", reason: "wrong_room" }, status: "done" });
    const id = (result as { id: string }).id;
    expect(await rowOf(id)).toMatchObject({ failure_category: "relay_wrong_room", state: "uncertain" });
    expect(await current.relay.claimOnce()).toEqual({ status: "idle" });
    const [snapshot] = await db<{ value: { categories: { name: string; count: number }[] } }[]>`select app.operator_diagnostics_snapshot(5) as value`;
    expect(snapshot!.value.categories.find((category) => category.name === "kakaotalk_wrong_room")!.count).toBeGreaterThan(0);
    expect(host.roomId).not.toBe(RECORDED.group);
  });

  it("keeps a message queued, with no nudge, while the host's name is not unique and the helper cannot read a chat window", async () => {
    const host = await linkedHost("Kim");
    current.kakao.addRoom({ chatId: newKakaoTalkRoom(), directMemberUserId: "77", memberNames: ["Kim Jisoo"], memberWrote: true });
    current.ui.probed = { ...current.ui.probed, roomCheck: false };
    expect(await current.relay.claimOnce()).toEqual({ status: "idle" });
    expect(current.messenger.sent).toEqual([]);
    const [open] = await db<{ kind: string; state: string }[]>`select kind, state from app.imessage_outbox where recipient_hash = ${mac.hash(host.roomId)} order by created_at`;
    expect(open).toMatchObject({ kind: "linked", state: "queued" });
  });

  it("sends to a host whose name an untitled group's label also lists, through the one row under exactly that name", async () => {
    const host = await linkedHost("Lee");
    // An untitled group of the host and another friend: its label lists "Lee", so kakaocli could pick it.
    current.kakao.users_.set(host.userId, ["Lee"]);
    current.kakao.users_.set("78", ["Choi"]);
    const group = newKakaoTalkRoom();
    current.kakao.addRoom({ activeMembersCount: 3, chatId: group, kind: "group", memberNames: ["Lee", "Choi"], memberUserIds: [host.userId, "78"] });
    expect(await current.relay.claimOnce()).toMatchObject({ outcome: { detail: "landed", outcome: "accepted" }, status: "done" });
    expect(current.ui.roomPosts).toEqual([{ chatId: host.roomId, text: expect.any(String) }]);
    expect(current.messenger.sent).toEqual([]);
    // Once another room is listed under exactly "Lee", the room is not reached at all, and the next notice waits.
    current.kakao.addRoom({ chatId: newKakaoTalkRoom(), directMemberUserId: "79", memberNames: ["lee"], memberWrote: true });
    await db.begin((tx) =>
      recordOutbound(tx, {
        bindingId: host.bindingId,
        dedupeKey: `test:${randomUUID()}`,
        hostAccountId: host.hostAccountId,
        kind: "notice",
        recipient: { address: host.roomId, spaceId: host.roomId },
        recipientHash: mac.hash(host.roomId),
        text: "A notice that waits.",
        tokenKey: testTokenKey,
      }),
    );
    await prepare(host.roomId);
    expect(await current.relay.claimOnce()).toEqual({ status: "idle" });
    expect(current.ui.roomPosts).toHaveLength(1);
    expect(current.kakao.messages_.filter((message) => message.chatId === group && message.authorId === RECORDED.account)).toEqual([]);
  });

  it("claims nothing while the screen is locked, and the service hands out nothing to a locked Mac", async () => {
    await linkedHost("Locked Host");
    current.ui.probed = { ...current.ui.probed, locked: true };
    expect((await current.relay.beatOnce()).status).toBe(200);
    expect(await current.relay.claimOnce()).toEqual({ status: "locked" });
    // A claim that says unlocked still gets nothing while the last heartbeat said locked.
    const body = JSON.stringify({ locked: false, memberRooms: [], postedRooms: [], relay: "mac", replyableRooms: [] });
    const answer = await relayRoutes(mac.deps)("/kakaotalk/outbox/claim", body, RELAY_OUTBOX_SECRET);
    expect(answer.status).toBe(204);
    current.ui.probed = { ...current.ui.probed, locked: false };
    await current.relay.beatOnce();
    expect(await current.relay.claimOnce()).toMatchObject({ outcome: { outcome: "accepted" } });
  });
});

// A guest who starts in KakaoTalk on a host's page (guest-kakaotalk-start, 2026-12-11):
// the code goes in a 1:1 chat with Thyme, then the name, email, Calendar and the
// meeting purpose run in that chat, and STOP ends it.
describe("a guest starting in KakaoTalk on the Mac relay", () => {
  const guestCreate = createRequesterImessageLinkCommand({
    kakaotalkAccountId: TEST_KAKAOTALK_ID,
    lineNumber: "",
    tokenKey: testTokenKey,
    tokenKeys: [testTokenKey],
  }) as unknown as CommandDefinition<unknown, unknown>;

  function asGuest(requestId: string, input: unknown) {
    return runCommand({ authenticate: async () => ({ id: requestId, kind: "requester_request" }), db }, guestCreate, { input, resourceId: requestId, retryKey: randomUUID() });
  }

  function guestStatus(requestId: string) {
    return readRequesterImessageStatus(db, [testTokenKey], requestId, "", "", "", TEST_KAKAOTALK_ID);
  }

  async function bindingOf(requestId: string) {
    const [row] = await db<{ channel: string; state: string }[]>`
      select channel, state from app.requester_imessage_bindings where request_id = ${requestId} order by created_at desc limit 1
    `;
    return row ?? null;
  }

  it("links a draft by the bare code, runs the intake in the chat, forwards the purpose, and stops on stop", async () => {
    const request = await createTestRequest(db);
    await makeHostReady(db, request.hostAccountId, { displayName: "Ada Lovelace" });
    await db`update app.requests set state = 'draft', requester_name = null, contact_email = null, details = details || '{"language":"ko"}'::jsonb where id = ${request.requestId}`;
    expect(await guestStatus(request.requestId)).toMatchObject({ kakaotalkId: TEST_KAKAOTALK_ID, state: "none" });
    expect((await asGuest(request.requestId, { channel: "kakaotalk" })).ok).toBe(true);
    const pending = await guestStatus(request.requestId);
    if (pending.state !== "pending") throw new Error(`Expected a pending code, got ${pending.state}.`);
    expect(pending).toMatchObject({ channel: "kakaotalk", lineNumber: TEST_KAKAOTALK_ID, message: pending.code });

    const roomId = newKakaoTalkRoom();
    const userId = String(920_000_000 + Math.floor(Math.random() * 1_000_000));
    const say = async (text: string) => {
      current.kakao.add(roomId, userId, text);
      expect(await current.relay.watchOnce()).toBe(1);
      return receipts(roomId);
    };
    current.kakao.addRoom({ chatId: roomId, directMemberUserId: userId, memberNames: ["그레이스"] });
    expect(await say(pending.code)).toEqual(["link_received"]);
    expect(await bindingOf(request.requestId)).toEqual({ channel: "kakaotalk", state: "active" });
    expect(await guestStatus(request.requestId)).toMatchObject({ channel: "kakaotalk", sender: "그레이스", state: "linked" });
    // A guest is never recorded as a host's KakaoTalk identity.
    expect(await db`select 1 from app.kakaotalk_identities where host_account_id = ${request.hostAccountId}`).toHaveLength(0);

    // The opening asks for the name, in the guest's own room.
    await prepare(roomId);
    expect(await current.relay.claimOnce()).toMatchObject({ outcome: { outcome: "accepted" } });
    expect(current.messenger.sent.at(-1)).toEqual({ chatId: roomId, name: "그레이스", text: REQUESTER_LINK_TEXTS.askName("Ada Lovelace", "ko") });

    expect(await say("Grace Hopper")).toEqual(["replied"]);
    expect(await say(request.contactEmail)).toEqual(["replied"]);
    expect(await say("건너뛰기")).toEqual(["replied"]);
    const [identity] = await db<{ state: string; requester_name: string; contact_email: string; settled: boolean }[]>`
      select state, requester_name, contact_email, calendar_settled_at is not null as settled from app.requests where id = ${request.requestId}
    `;
    expect(identity).toEqual({ contact_email: request.contactEmail, requester_name: "Grace Hopper", settled: true, state: "gathering" });
    expect(await say("다음 주에 컴파일러 얘기해요")).toEqual(["forwarded"]);
    const inputs = await db<{ message: string }[]>`
      select i.message from app.conversation_inputs i join app.discussions d on d.id = i.discussion_id
      where d.principal_type = 'requester_request' and d.principal_id = ${request.requestId}
    `;
    expect(inputs.map((input) => input.message)).toEqual([`${KAKAOTALK_PREFIX}다음 주에 컴파일러 얘기해요`]);

    // Every fixed reply lands in the same room.
    await prepare(roomId);
    for (let i = 0; i < 3; i += 1) expect(await current.relay.claimOnce()).toMatchObject({ outcome: { outcome: "accepted" } });
    expect(current.messenger.sent.slice(-3).every((sent) => sent.chatId === roomId)).toBe(true);

    expect(await say("stop")).toEqual(["command"]);
    expect(await bindingOf(request.requestId)).toEqual({ channel: "kakaotalk", state: "unlinked" });
  });

  it("refuses a KakaoTalk code once the request is past its draft", async () => {
    const request = await createTestRequest(db);
    expect(await asGuest(request.requestId, { channel: "kakaotalk" })).toMatchObject({ error: { category: "invalid_input" }, ok: false });
    expect(REQUESTER_IMESSAGE_OPERATIONS.create).toBe("request.imessage_link.create");
  });
});

describe("one active relay", () => {
  it("refuses the standby phone's events, claims and heartbeats with 409", async () => {
    const roomId = newKakaoTalkRoom();
    const event = phone.message(roomId, "hello");
    const standby = await receiveKakaoTalkWebhook(phone.signed("/kakaotalk/webhook", JSON.stringify(event), RELAY_INBOUND_SECRET), mac.deps);
    expect(standby.status).toBe(409);
    expect(await standby.json()).toEqual({ status: "standby" });
    const [receipt] = await db`select 1 from app.imessage_receipts where message_id = ${`kakaotalk:${event.eventId}`}`;
    expect(receipt).toBeUndefined();
    const claim = await receiveKakaoTalkClaim(phone.signed("/kakaotalk/outbox/claim", '{"postedRooms":[],"locked":false}', RELAY_OUTBOX_SECRET), mac.deps);
    expect(claim.status).toBe(409);
    const beat = await receiveKakaoTalkHeartbeat(
      phone.signed("/kakaotalk/heartbeat", '{"listenerEnabled":true,"accessibilityEnabled":true,"locked":false}', RELAY_OUTBOX_SECRET),
      mac.deps,
    );
    expect(beat.status).toBe(409);
    const [row] = await db<{ relay_kind: string }[]>`select relay_kind from app.kakaotalk_relay_heartbeats`;
    expect(row!.relay_kind).toBe("mac");
  });

  it("refuses the Mac relay while the phone is active, and the log-form ID from the phone", async () => {
    const standby = macRelay(phone.deps);
    await standby.relay.start();
    expect((await standby.relay.beatOnce()).status).toBe(409);
    expect(await standby.relay.claimOnce()).toEqual({ status: "standby" });
    const forged = { eventId: "486083133936417:log:3982372862361772034", isGroup: false, postedAt: new Date().toISOString(), roomId: "486083133936417", senderName: "X", text: "x" };
    expect((await phone.post(forged)).status).toBe(400);
  });

  it("hands out nothing after a switch until the new relay beats, and takes the old relay's report by its token", async () => {
    const host = await linkedHost("Switch Host");
    // The phone is active and holds the welcome's lease.
    await phone.heartbeat();
    phone.posted.add(host.roomId);
    const leased = await phone.claim();
    expect(leased).toMatchObject({ mode: "reply", roomId: host.roomId });
    // The deployment switches to the Mac: nothing goes out before its first heartbeat.
    expect(await current.relay.claimOnce()).toEqual({ status: "idle" });
    const report = await receiveKakaoTalkResult(
      phone.signed(`/kakaotalk/outbox/${leased!.id}/result`, JSON.stringify({ leaseToken: leased!.leaseToken, outcome: "accepted" }), RELAY_OUTBOX_SECRET),
      leased!.id,
      mac.deps,
    );
    expect(report.status).toBe(200);
    await current.relay.beatOnce();
    current.kakao.add(host.roomId, host.userId, "after the switch");
    await current.relay.watchOnce();
    expect(await receipts(host.roomId)).toEqual(["forwarded"]);
  });

  it("accepts the Mac's membership event and stores no receipt for it", async () => {
    const event = { activeMembersCount: 5, eventId: `${RECORDED.group}:members:3982014812382740481`, kind: "room_members", memberUserIds: ["900000003"], relay: "mac", roomId: RECORDED.group };
    const answer = await relayRoutes(mac.deps)("/kakaotalk/webhook", JSON.stringify(event), RELAY_INBOUND_SECRET);
    expect(answer.status).toBe(200);
    const [receipt] = await db`select 1 from app.imessage_receipts where message_id = ${`kakaotalk:${event.eventId}`}`;
    expect(receipt).toBeUndefined();
  });
});

describe("leaving a group", () => {
  it("leaves through the Mac relay, and suppresses a request for a room it no longer lists", async () => {
    const id = await queueKakaoTalkLeave(db, testTokenKey, RECORDED.group, `leave:${randomUUID()}`);
    expect(await current.relay.claimOnce()).toMatchObject({ id, outcome: { outcome: "accepted" } });
    expect(current.ui.left).toEqual(["테스트 그룹"]);
    expect(await rowOf(id!)).toMatchObject({ kind: "leave_room", state: "accepted" });

    const again = await queueKakaoTalkLeave(db, testTokenKey, RECORDED.group, `leave:${randomUUID()}`);
    expect(await current.relay.claimOnce()).toEqual({ status: "idle" });
    expect(await rowOf(again!)).toMatchObject({ failure_category: "not_member", state: "suppressed" });
  });

  it("records one request per dedupe key, and suppresses it while the phone is active", async () => {
    const key = `leave:${randomUUID()}`;
    const id = await queueKakaoTalkLeave(db, testTokenKey, RECORDED.group, key);
    expect(await queueKakaoTalkLeave(db, testTokenKey, RECORDED.group, key)).toBeNull();
    await phone.heartbeat();
    expect(await phone.claim()).toBeNull();
    expect(await rowOf(id!)).toMatchObject({ failure_category: "unsupported", state: "suppressed" });
  });
});

// KakaoTalk group chats (kakaotalk-group-conversations): every member's text
// reaches the service; a message that does not call the assistant is kept as
// context, one that calls it becomes a turn of the group's own conversation,
// and the reply goes to the group through the Mac relay.
describe("a group chat on the Mac relay", () => {
  const groupHash = channelHash(testTokenKey, "kakaotalk", "space", RECORDED.group);

  async function groupRows() {
    return db<{ id: string; kind: string; state: string; failure_category: string | null }[]>`
      select id, kind, state, failure_category from app.imessage_outbox where recipient_hash = ${groupHash} and kind = 'turn' order by created_at
    `;
  }

  async function prepareGroup() {
    const rows = await db<{ id: string }[]>`
      select o.id from app.imessage_outbox o
      join app.jobs j on j.kind = ${IMESSAGE_SEND_JOB} and j.dedupe_key = 'outbox:' || o.id::text and j.state = 'pending'
      where o.recipient_hash = ${groupHash} and o.state in ('waiting', 'queued')
    `;
    for (const row of rows) await im.send(row.id);
  }

  async function groupInputs() {
    return db<{ id: string; message: string }[]>`
      select i.id, i.message from app.conversation_inputs i
      join app.discussions d on d.id = i.discussion_id
      join app.kakaotalk_groups g on g.id = d.principal_id
      where d.principal_type = 'kakaotalk_group' and d.audience = 'group_chat' and g.room_hash = ${groupHash}
      order by i.accepted_at
    `;
  }

  beforeEach(async () => {
    await db`delete from app.kakaotalk_groups where room_hash = ${groupHash}`;
    await db`delete from app.imessage_receipts where message_id like ${`kakaotalk:${RECORDED.group}:log:%`}`;
    // Each test starts the day's count of group replies again. Room-meeting
    // starts count toward it too, and other suites leave theirs behind; after
    // a few runs in a day they alone pass the limit across groups.
    await db`delete from app.imessage_outbox where channel = 'kakaotalk' and kind = 'turn' and binding_id is null and host_account_id is null`;
    await db`delete from app.jobs where kind = ${ROOM_CALL_JOB}`;
  });

  it("keeps members' messages as context, answers a call in the group, and sends the reply there", async () => {
    current.kakao.add(RECORDED.group, "900000003", "다음 주에 다같이 밥 먹을까?");
    current.kakao.add(RECORDED.group, "900000004", "좋아 화요일 어때");
    expect(await current.relay.watchOnce()).toBe(2);
    expect(await receipts(RECORDED.group)).toEqual(["ignored", "ignored"]);
    expect(await groupInputs()).toEqual([]);

    current.kakao.add(RECORDED.group, RECORDED.host, "타임래빗, 화요일 저녁 괜찮을까?");
    expect(await current.relay.watchOnce()).toBe(1);
    expect(await receipts(RECORDED.group)).toEqual(["forwarded"]);
    const [input] = await groupInputs();
    expect(input!.message).toBe(
      "[KakaoTalk group] 테스트 그룹\nEarlier messages:\nMember Three: 다음 주에 다같이 밥 먹을까?\nMember Four: 좋아 화요일 어때\n\nMessage to you:\nTest Host: 타임래빗, 화요일 저녁 괜찮을까?",
    );
    const [kept] = await db<{ count: number }[]>`
      select count(*)::int as count from app.kakaotalk_group_messages m join app.kakaotalk_groups g on g.id = m.group_id where g.room_hash = ${groupHash}
    `;
    expect(kept!.count).toBe(0);

    await im.endTurn(input!.id, "화요일 저녁 7시는 어떠세요?");
    await prepareGroup();
    expect(await current.relay.claimOnce()).toMatchObject({ outcome: { outcome: "accepted" }, status: "done" });
    // A titled group goes through the room check while the helper can do it, never kakaocli.
    expect(current.ui.roomPosts.at(-1)).toEqual({ chatId: RECORDED.group, text: "화요일 저녁 7시는 어떠세요?" });
    expect(current.messenger.sent).toEqual([]);
    expect((await groupRows()).map((row) => [row.kind, row.state])).toEqual([["turn", "accepted"]]);
    // The relay's own reply in the group is not forwarded back.
    expect(await current.relay.watchOnce()).toBe(0);
  });

  it("does not mistake a word that contains a name for a call", async () => {
    current.kakao.add(RECORDED.group, "900000003", "every evening works for me");
    await current.relay.watchOnce();
    expect(await receipts(RECORDED.group)).toEqual(["ignored"]);
    expect(await groupInputs()).toEqual([]);
  });

  it("answers at most the daily number of calls in a group, and keeps the rest as context", async () => {
    process.env.KAKAOTALK_GROUP_DAILY_REPLIES = "1";
    try {
      current.kakao.add(RECORDED.group, "900000003", "@TimeRabbit 안녕");
      current.kakao.add(RECORDED.group, "900000004", "@TimeRabbit 나도 안녕");
      await current.relay.watchOnce();
      expect(await receipts(RECORDED.group)).toEqual(["forwarded", "ignored"]);
    } finally {
      delete process.env.KAKAOTALK_GROUP_DAILY_REPLIES;
    }
  });

  it("keeps the context when a call is deferred by admission, and records no input", async () => {
    current.kakao.add(RECORDED.group, "900000003", "다음 주에 다같이 밥 먹을까?");
    await current.relay.watchOnce();
    await receipts(RECORDED.group);
    current.kakao.add(RECORDED.group, "900000004", "타임래빗아 화요일 어때?");
    await current.relay.watchOnce();
    const limited = im.receiptDeps();
    const deferred = { ...limited, conversation: { ...limited.conversation, admission: { ...limited.conversation.admission, limits: { scopeMinute: 0 } } } };
    await receipts(RECORDED.group, deferred);
    expect(await groupInputs()).toEqual([]);
    const [kept] = await db<{ count: number }[]>`
      select count(*)::int as count from app.kakaotalk_group_messages m join app.kakaotalk_groups g on g.id = m.group_id where g.room_hash = ${groupHash}
    `;
    expect(kept!.count).toBe(1);
  });

  it("starts the group's next session after a failed one, so the group is answered again", async () => {
    current.kakao.add(RECORDED.group, "900000003", "@TimeRabbit 안녕");
    await current.relay.watchOnce();
    await receipts(RECORDED.group);
    await db`
      update app.agent_sessions s set state = 'failed' from app.discussions d join app.kakaotalk_groups g on g.id = d.principal_id
      where s.discussion_id = d.id and d.principal_type = 'kakaotalk_group' and g.room_hash = ${groupHash}
    `;
    current.kakao.add(RECORDED.group, "900000004", "타임래빗 다시 안녕");
    await current.relay.watchOnce();
    expect(await receipts(RECORDED.group)).toEqual(["forwarded"]);
    const sessions = await db<{ generation: number; state: string }[]>`
      select s.generation, s.state from app.agent_sessions s join app.discussions d on d.id = s.discussion_id
      join app.kakaotalk_groups g on g.id = d.principal_id where g.room_hash = ${groupHash} order by s.generation
    `;
    expect(sessions.map((session) => [session.generation, session.state])).toEqual([[1, "failed"], [2, "active"]]);
    // The unfinished first call goes on in the new generation, and the second waits its turn.
    const states = await db<{ state: string; generation: number | null }[]>`
      select i.state, s.generation from app.conversation_inputs i left join app.agent_sessions s on s.session_id = i.session_id
      where i.id = any(${(await groupInputs()).map((row) => row.id)}::uuid[]) order by i.accepted_at
    `;
    expect(states.map((row) => [row.state, row.generation])).toEqual([["sent", 2], ["accepted", null]]);
  });

  it("keeps an untitled group's call as context while room meetings are off, since its reply could not be sent", async () => {
    const untitled = newKakaoTalkRoom();
    current.kakao.addRoom({ chatId: untitled, kind: "group", memberUserIds: ["900000003"] });
    current.kakao.add(untitled, "900000003", "@TimeRabbit 안녕");
    await current.relay.watchOnce();
    expect(await receipts(untitled)).toEqual(["ignored"]);
  });

  it("forwards a group code only as its hash, and stores no text for it", async () => {
    const coded = current.kakao.add(RECORDED.group, "900000003", "FMAT-7K3Q9M2XWA");
    await current.relay.watchOnce();
    const [receipt] = await db`select 1 from app.imessage_receipts where message_id = ${`kakaotalk:${RECORDED.group}:log:${coded.logId}`}`;
    expect(receipt).toBeUndefined();
  });

  it("never hands a group's reply to the phone, and records nothing more once the account left", async () => {
    current.kakao.add(RECORDED.group, "900000003", "@TimeRabbit 안녕");
    await current.relay.watchOnce();
    expect(await receipts(RECORDED.group)).toEqual(["forwarded"]);
    const [input] = await groupInputs();
    await im.endTurn(input!.id, "안녕하세요!");
    await prepareGroup();
    await phone.heartbeat();
    expect(await phone.claim({ rooms: [RECORDED.group] })).toBeNull();
    expect((await groupRows()).map((row) => [row.state, row.failure_category])).toEqual([["suppressed", "unsupported"]]);

    await db`update app.kakaotalk_groups set left_at = now() where room_hash = ${groupHash}`;
    await current.relay.beatOnce();
    current.kakao.add(RECORDED.group, "900000004", "@TimeRabbit 아직 있어?");
    await current.relay.watchOnce();
    expect((await receipts(RECORDED.group)).at(-1)).toBe("ignored");
    expect(await groupInputs()).toHaveLength(1);
  });
});
