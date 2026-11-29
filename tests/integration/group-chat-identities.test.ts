import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCommand } from "../../lib/server/commands";
import { imessageCommands, readImessageStatus } from "../../lib/server/imessage-links";
import { markGroupLeft } from "../../lib/server/kakaotalk-groups";
import { kakaotalkUserHash } from "../../lib/server/kakaotalk-identities";
import { channelHash, receiptSealContext } from "../../lib/server/photon-receiver";
import { openToken } from "../../lib/server/token-encryption";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { hostWithUser, imessageHarness } from "./support/imessage";
import { kakaotalkRelay, newKakaoTalkRoom, TEST_KAKAOTALK_ID } from "./support/kakaotalk-relay";
import { testTokenKey } from "./support/requests";

// The foundation of group-chat-scheduling (tasks 2.2 and 2.3) against the local
// stack, through the KakaoTalk webhook as each relay signs it. 2.2: a host's
// KakaoTalk user ID, from their bound 1:1 room on the Mac relay, is kept only
// as a keyed hash and becomes their linked identity, taking the ID over from
// another account's claim, and goes with the binding. 2.3: the Mac relay's
// group messages and membership changes keep the room's member count and
// open-chat flag on its group row, and events from a relay build that sends
// neither still work.

const db = testDatabase();
let photon: FakePhoton;
const im = imessageHarness(db, () => photon);
const phone = kakaotalkRelay(db);
const mac = kakaotalkRelay(db, { KAKAOTALK_ACTIVE_RELAY: "mac" });
const channels = { imessage: null, kakaotalk: TEST_KAKAOTALK_ID, telegram: null, whatsapp: null };

beforeAll(async () => {
  photon = await startFakePhoton();
});

afterAll(async () => {
  await photon.close();
  await db.end();
});

let lastLog = BigInt(Date.now()) * 1_000_000n;
let lastUser = 900_000_000_000 + Math.floor(Math.random() * 1_000_000) * 1000;

function newUserId() {
  lastUser += 1;
  return String(lastUser);
}

// A 1:1 message as the Mac relay reads it from the database (PROTOCOL.md, "Message event from the Mac").
function macMessage(roomId: string, text: string, senderUserId: string) {
  lastLog += 1n;
  return {
    eventId: `${roomId}:log:${lastLog}`,
    isGroup: false,
    logId: String(lastLog),
    postedAt: new Date().toISOString(),
    relay: "mac",
    roomId,
    senderName: "Test Host",
    senderUserId,
    text,
  };
}

// A member's group message from the Mac relay; options as a newer build adds them.
function groupMessage(roomId: string, text: string, options: { readonly activeMembersCount?: number; readonly isOpenChat?: boolean } = {}) {
  lastLog += 1n;
  return {
    eventId: `${roomId}:log:${lastLog}`,
    kind: "group_message",
    postedAt: new Date().toISOString(),
    relay: "mac",
    roomId,
    roomName: "테스트 그룹",
    senderName: "Kim",
    senderUserId: newUserId(),
    text,
    ...options,
  };
}

// A membership change from the Mac relay (the group's feed message).
function roomMembers(roomId: string, activeMembersCount: number) {
  lastLog += 1n;
  return { activeMembersCount, eventId: `${roomId}:members:${lastLog}`, kind: "room_members", memberUserIds: [newUserId(), newUserId()], relay: "mac", roomId };
}

async function groupRow(roomId: string) {
  const [row] = await db<{ member_count: number | null; counted: boolean; open_chat: boolean | null }[]>`
    select member_count, member_count_at is not null as counted, open_chat from app.kakaotalk_groups
    where room_hash = ${channelHash(testTokenKey, "kakaotalk", "space", roomId)}
  `;
  return row ?? null;
}

function command(hostAccountId: string, operation: string, input: unknown = {}) {
  const commands = imessageCommands({
    kakaotalkAccountId: TEST_KAKAOTALK_ID,
    lineNumber: "",
    origin: "http://localhost:3000",
    telegramUsername: "findmeatime_test_bot",
    tokenKey: testTokenKey,
    tokenKeys: [testTokenKey],
  });
  return runCommand({ authenticate: async () => ({ id: hostAccountId, kind: "host_account" }), db }, commands[operation]!, {
    input,
    resourceId: hostAccountId,
    retryKey: randomUUID(),
  });
}

async function receiptOf(eventId: string) {
  const [receipt] = await db<{ id: string; text_ciphertext: string | null; sealed_key_id: string | null }[]>`
    select id, text_ciphertext, sealed_key_id from app.imessage_receipts where message_id = ${`kakaotalk:${eventId}`}
  `;
  return receipt!;
}

// Posts an event through a relay and runs its receipt job; the receipt's outcome.
async function deliver(relay: typeof mac, event: { readonly eventId: string } & Record<string, unknown>) {
  expect((await relay.post(event)).status).toBe(200);
  const receipt = await receiptOf(event.eventId);
  await im.runReceipt(receipt.id);
  const [after] = await db<{ outcome: string }[]>`select outcome from app.imessage_receipts where id = ${receipt.id}`;
  return after!.outcome;
}

async function pendingCode(hostAccountId: string) {
  expect((await command(hostAccountId, "imessage.link.create", { channel: "kakaotalk" })).ok).toBe(true);
  const status = await readImessageStatus(db, [testTokenKey], hostAccountId, channels);
  if (status.state !== "pending") throw new Error(`Expected a pending code, got ${status.state}.`);
  return status.code;
}

async function activeBinding(hostAccountId: string) {
  const [binding] = await db<{ id: string }[]>`select id from app.imessage_bindings where host_account_id = ${hostAccountId} and state = 'active'`;
  return binding?.id ?? null;
}

async function identityOf(userId: string) {
  const [row] = await db<{ host_account_id: string; kind: string; binding_id: string | null }[]>`
    select host_account_id, kind, binding_id from app.kakaotalk_identities where user_hash = ${kakaotalkUserHash(testTokenKey, userId)}
  `;
  return row ?? null;
}

describe("linked KakaoTalk identities (task 2.2)", () => {
  it("links the user behind a code sent through the Mac relay, keeping only the ID's hash", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const code = await pendingCode(hostAccountId);
    const roomId = newKakaoTalkRoom();
    const userId = newUserId();
    const event = macMessage(roomId, code, userId);

    expect((await mac.post(event)).status).toBe(200);
    // The receipt seals the hash with the message, never the ID.
    const receipt = await receiptOf(event.eventId);
    const sealed = openToken([testTokenKey], { ciphertext: receipt.text_ciphertext!, keyId: receipt.sealed_key_id! }, receiptSealContext(receipt.id));
    expect(JSON.parse(sealed)).toMatchObject({ userHash: kakaotalkUserHash(testTokenKey, userId) });
    expect(sealed).not.toContain(userId);
    await im.runReceipt(receipt.id);

    expect(await identityOf(userId)).toEqual({ binding_id: await activeBinding(hostAccountId), host_account_id: hostAccountId, kind: "linked" });
    const stored = await db<{ user_hash: string }[]>`select user_hash from app.kakaotalk_identities where host_account_id = ${hostAccountId}`;
    expect(stored.map((row) => row.user_hash)).toEqual([kakaotalkUserHash(testTokenKey, userId)]);
  });

  it("learns a host bound on the phone from their next message through the Mac relay", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const code = await pendingCode(hostAccountId);
    const roomId = newKakaoTalkRoom();
    const userId = newUserId();

    expect(await deliver(phone, phone.message(roomId, code))).toBe("link_received");
    const bindingId = await activeBinding(hostAccountId);
    expect(bindingId).not.toBeNull();
    expect(await db`select 1 from app.kakaotalk_identities where host_account_id = ${hostAccountId}`).toHaveLength(0);

    // The relay changes to the Mac; the same room's chat ID, and the host writes.
    expect(await deliver(mac, macMessage(roomId, "다음 주 일정 알려줘", userId))).toBe("forwarded");
    expect(await identityOf(userId)).toEqual({ binding_id: bindingId, host_account_id: hostAccountId, kind: "linked" });
  });

  it("takes a user ID over from another account's claim when that user links by code", async () => {
    const claimer = await hostWithUser(db);
    const userId = newUserId();
    await db`
      insert into app.kakaotalk_identities (user_hash, host_account_id, kind)
      values (${kakaotalkUserHash(testTokenKey, userId)}, ${claimer.hostAccountId}, 'claimed')
    `;

    const { hostAccountId } = await hostWithUser(db);
    const code = await pendingCode(hostAccountId);
    expect(await deliver(mac, macMessage(newKakaoTalkRoom(), code, userId))).toBe("link_received");

    expect(await identityOf(userId)).toEqual({ binding_id: await activeBinding(hostAccountId), host_account_id: hostAccountId, kind: "linked" });
    expect(await db`select 1 from app.kakaotalk_identities where host_account_id = ${claimer.hostAccountId}`).toHaveLength(0);
  });

  it("records nothing for a Mac 1:1 message that names no user ID", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const code = await pendingCode(hostAccountId);
    const { senderUserId: _none, ...event } = macMessage(newKakaoTalkRoom(), code, newUserId());
    expect(await deliver(mac, event)).toBe("link_received");
    expect(await activeBinding(hostAccountId)).not.toBeNull();
    expect(await db`select 1 from app.kakaotalk_identities where host_account_id = ${hostAccountId}`).toHaveLength(0);
  });

  // A group message's sender, for the room's commands and a room meeting's
  // organizer (group-chat-scheduling task 3.1), is sealed only as its hash,
  // and makes no linked identity.
  it("seals a group message's sender only as its user ID hash, and links no identity", async () => {
    const event = groupMessage(newKakaoTalkRoom(), "다음 주 언제 돼?", { activeMembersCount: 4, isOpenChat: false });
    expect((await mac.post(event)).status).toBe(200);
    const receipt = await receiptOf(event.eventId);
    const sealed = openToken([testTokenKey], { ciphertext: receipt.text_ciphertext!, keyId: receipt.sealed_key_id! }, receiptSealContext(receipt.id));
    expect(JSON.parse(sealed)).toMatchObject({ userHash: kakaotalkUserHash(testTokenKey, event.senderUserId) });
    expect(sealed).not.toContain(event.senderUserId);
    await im.runReceipt(receipt.id);
    expect(await identityOf(event.senderUserId)).toBeNull();
    expect((await receiptOf(event.eventId)).text_ciphertext).toBeNull();
  });

  it("moves a linked identity to the account whose link the same user sends later", async () => {
    const first = await hostWithUser(db);
    const userId = newUserId();
    expect(await deliver(mac, macMessage(newKakaoTalkRoom(), await pendingCode(first.hostAccountId), userId))).toBe("link_received");
    expect(await identityOf(userId)).toMatchObject({ host_account_id: first.hostAccountId, kind: "linked" });

    const second = await hostWithUser(db);
    expect(await deliver(mac, macMessage(newKakaoTalkRoom(), await pendingCode(second.hostAccountId), userId))).toBe("link_received");
    expect(await identityOf(userId)).toEqual({ binding_id: await activeBinding(second.hostAccountId), host_account_id: second.hostAccountId, kind: "linked" });
    // The first account's binding stays; only the user ID moved.
    expect(await activeBinding(first.hostAccountId)).not.toBeNull();
    expect(await db`select 1 from app.kakaotalk_identities where host_account_id = ${first.hostAccountId}`).toHaveLength(0);
  });

  it("deletes the linked identity with the binding", async () => {
    const { hostAccountId } = await hostWithUser(db);
    const code = await pendingCode(hostAccountId);
    const userId = newUserId();
    expect(await deliver(mac, macMessage(newKakaoTalkRoom(), code, userId))).toBe("link_received");
    expect(await identityOf(userId)).not.toBeNull();

    expect((await command(hostAccountId, "imessage.unlink")).ok).toBe(true);
    expect(await activeBinding(hostAccountId)).toBeNull();
    expect(await identityOf(userId)).toBeNull();
  });
});

describe("room member counts and open chats (task 2.3)", () => {
  it("keeps the count a member's message carries before its receipt runs, and the latest one after", async () => {
    const roomId = newKakaoTalkRoom();
    const first = groupMessage(roomId, "다음 주에 모일까?", { activeMembersCount: 7, isOpenChat: false });
    expect((await mac.post(first)).status).toBe(200);
    expect(await groupRow(roomId)).toEqual({ counted: true, member_count: 7, open_chat: false });

    await im.runReceipt((await receiptOf(first.eventId)).id);
    expect(await deliver(mac, groupMessage(roomId, "좋아", { activeMembersCount: 6, isOpenChat: false }))).toBe("ignored");
    expect(await groupRow(roomId)).toEqual({ counted: true, member_count: 6, open_chat: false });
  });

  it("takes the count from a membership change for a group it knows, and for no other", async () => {
    const roomId = newKakaoTalkRoom();
    expect(await deliver(mac, groupMessage(roomId, "안녕", { activeMembersCount: 5, isOpenChat: false }))).toBe("ignored");
    expect((await mac.post(roomMembers(roomId, 9))).status).toBe(200);
    // A membership change says nothing about the open link, which stays as it was.
    expect(await groupRow(roomId)).toEqual({ counted: true, member_count: 9, open_chat: false });

    // No group is made for a room no member has written in yet.
    const unknown = newKakaoTalkRoom();
    expect((await mac.post(roomMembers(unknown, 4))).status).toBe(200);
    expect(await groupRow(unknown)).toBeNull();

    // Nothing is recorded for a group the account left.
    await markGroupLeft(db, testTokenKey, roomId);
    expect((await mac.post(roomMembers(roomId, 3))).status).toBe(200);
    expect(await groupRow(roomId)).toMatchObject({ member_count: 9 });
  });

  it("knows no count for a room whose events carry none, and keeps a known one through them", async () => {
    // A relay build from before this change: no count and no flag.
    const roomId = newKakaoTalkRoom();
    expect(await deliver(mac, groupMessage(roomId, "점심 뭐 먹지"))).toBe("ignored");
    expect(await groupRow(roomId)).toEqual({ counted: false, member_count: null, open_chat: null });

    expect((await mac.post(roomMembers(roomId, 4))).status).toBe(200);
    expect(await deliver(mac, groupMessage(roomId, "김밥"))).toBe("ignored");
    expect(await groupRow(roomId)).toEqual({ counted: true, member_count: 4, open_chat: null });
    // A newer build whose database gave no count still says whether the room is an open chat.
    expect(await deliver(mac, groupMessage(roomId, "떡볶이", { isOpenChat: false }))).toBe("ignored");
    expect(await groupRow(roomId)).toEqual({ counted: true, member_count: 4, open_chat: false });
  });

  it("flags an open chat as one", async () => {
    const roomId = newKakaoTalkRoom();
    expect(await deliver(mac, groupMessage(roomId, "반가워요", { activeMembersCount: 30, isOpenChat: true }))).toBe("ignored");
    expect(await groupRow(roomId)).toEqual({ counted: true, member_count: 30, open_chat: true });
  });

  it("records nothing from the Mac relay while the phone is the active relay", async () => {
    const roomId = newKakaoTalkRoom();
    expect((await phone.post(groupMessage(roomId, "안녕", { activeMembersCount: 5, isOpenChat: false }))).status).toBe(409);
    expect((await phone.post(roomMembers(roomId, 5))).status).toBe(409);
    expect(await groupRow(roomId)).toBeNull();
  });
});
