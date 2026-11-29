import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCommand } from "../../lib/server/commands";
import { imessageCommands, readImessageStatus } from "../../lib/server/imessage-links";
import { kakaotalkUserHash } from "../../lib/server/kakaotalk-identities";
import { receiptSealContext } from "../../lib/server/photon-receiver";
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
// another account's claim, and goes with the binding.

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
