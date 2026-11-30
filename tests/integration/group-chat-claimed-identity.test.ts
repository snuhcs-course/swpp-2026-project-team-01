import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CLAIMED_IDENTITY_REMOVE_OPERATION, type ClaimedIdentityStatus } from "../../lib/contracts/imessage";
import { runCommand } from "../../lib/server/commands";
import { imessageCommands, readImessageStatus } from "../../lib/server/imessage-links";
import { createClaimedIdentityStatusHandler, createImessageCommandHandler, type ImessageRouteDependencies } from "../../lib/server/imessage-routes";
import { groupOfRoom } from "../../lib/server/kakaotalk-groups";
import { kakaotalkUserHash } from "../../lib/server/kakaotalk-identities";
import { handleRoomMessage } from "../../lib/server/kakaotalk-room-commands";
import { claimRoomStart, createClaimableStart, type RoomMeetingDependencies } from "../../lib/server/kakaotalk-room-meetings";
import { ROOM_MEETINGS_FLAG } from "../../lib/server/kakaotalk-room-switch";
import { localAuthConfig, signInHost } from "./support/auth";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { imessageHarness } from "./support/imessage";
import { kakaotalkRelay, newKakaoTalkRoom, TEST_KAKAOTALK_ID } from "./support/kakaotalk-relay";
import { makeHostReady } from "./support/ready-host";
import { testTokenKey } from "./support/requests";
import { MONDAY } from "./support/scheduling";

// The claimed KakaoTalk identity in Connected apps (group-chat-scheduling task
// 2.6, design 3a, "What a claim records") against the local stack, through the
// routes the browser calls: the host sees that a KakaoTalk member is tied to
// their account by a claim the member confirmed in the room with 'Thyme
// 맞아', with when it was recorded and the member's name only while the claimed
// start still waits, and removes it with the same
// command route, authorization, retry key and audit row as Unlink. Removing it
// never touches a linked identity, another account's identity, a start or a
// meeting, and the same member can be claimed again afterwards.

const db = testDatabase();
const origin = "http://localhost:3000";
const roomDeps: RoomMeetingDependencies = { db, origin, tokenKey: testTokenKey, tokenKeys: [testTokenKey] };
const routeDeps = (): ImessageRouteDependencies => ({
  appOrigin: origin,
  auth: localAuthConfig(),
  db,
  kakaotalkAccountId: TEST_KAKAOTALK_ID,
  lineDayLimit: 10,
  lineNumber: "",
  telegramUsername: "",
  tokenKey: testTokenKey,
  tokenKeys: [testTokenKey],
  whatsappNumber: "",
});
const readHandler = createClaimedIdentityStatusHandler(routeDeps);
const commandHandler = createImessageCommandHandler(routeDeps);
const TERMS = { durationMinutes: 60, participants: 4, purpose: "스터디", rangeEnd: addDays(MONDAY, 4), rangeStart: MONDAY };
const JSON_FROM_APP = { "content-type": "application/json", origin };
let photon: FakePhoton;
const im = imessageHarness(db, () => photon);
const switched = process.env[ROOM_MEETINGS_FLAG];

beforeAll(async () => {
  process.env[ROOM_MEETINGS_FLAG] = "1";
  photon = await startFakePhoton();
});

// The lapse sweep takes every due start in the database and opens its room with
// the running suite's key, so this suite leaves none behind that another
// suite's sweep could not open: the starts it makes are deleted at the end.
const starts: string[] = [];

afterAll(async () => {
  if (switched === undefined) delete process.env[ROOM_MEETINGS_FLAG];
  else process.env[ROOM_MEETINGS_FLAG] = switched;
  if (starts.length) await db`delete from app.kakaotalk_room_meetings where id in ${db(starts)} and group_meeting_id is null`;
  await photon.close();
  await db.end();
});

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

let lastUser = 600_000_000_000 + Math.floor(Math.random() * 1_000_000) * 1000;

function newCaller() {
  lastUser += 1;
  return { hash: kakaotalkUserHash(testTokenKey, String(lastUser)), userId: String(lastUser) };
}

type Caller = ReturnType<typeof newCaller>;

// A start in a new room for the caller, claimed by the account, and the
// caller's 'Thyme 맞아' in that room, which alone records the identity.
async function claimFor(hostAccountId: string, caller: Caller, name: string | null = "김민수", confirm = true) {
  const roomId = newKakaoTalkRoom();
  const group = await groupOfRoom(db, testTokenKey, roomId);
  const created = await db.begin((tx) => createClaimableStart(tx, roomDeps, { groupId: group!.id, organizerHash: caller.hash, organizerName: name, terms: TERMS }));
  if ("problem" in created) throw new Error(`The start was refused: ${created.problem}`);
  starts.push(created.startId);
  const token = new URL(created.claimUrl).pathname.split("/").at(-1)!;
  expect(await claimRoomStart(roomDeps, token, hostAccountId)).toMatchObject({ outcome: "claimed" });
  if (confirm) {
    await db`update app.kakaotalk_groups set open_chat = false where id = ${group!.id}`;
    const deps = { ...roomDeps, activeRelay: "mac" as const, enabled: true, names: ["타임래빗"] };
    expect(await db.begin((tx) => handleRoomMessage(tx, deps, { receiptId: randomUUID(), roomId, text: "타임래빗 맞아", userHash: caller.hash }))).toBe("command");
  }
  return { groupId: group!.id, startId: created.startId };
}

async function identityOf(caller: Caller) {
  const [row] = await db<{ host_account_id: string; kind: string }[]>`
    select host_account_id, kind from app.kakaotalk_identities where user_hash = ${caller.hash}
  `;
  return row ?? null;
}

async function identitiesOf(hostAccountId: string) {
  return db<{ kind: string; user_hash: string }[]>`
    select kind, user_hash from app.kakaotalk_identities where host_account_id = ${hostAccountId} order by kind
  `;
}

// Links the host's own KakaoTalk by code from their 1:1 chat through the Mac
// relay, which records their user ID as a linked identity (task 2.2).
async function linkKakaoTalk(hostAccountId: string, own: Caller) {
  const commands = imessageCommands({ kakaotalkAccountId: TEST_KAKAOTALK_ID, lineNumber: "", origin, telegramUsername: "", tokenKey: testTokenKey, tokenKeys: [testTokenKey] });
  const created = await runCommand({ authenticate: async () => ({ id: hostAccountId, kind: "host_account" }), db }, commands["imessage.link.create"]!, {
    input: { channel: "kakaotalk" },
    resourceId: hostAccountId,
    retryKey: randomUUID(),
  });
  expect(created.ok).toBe(true);
  const status = await readImessageStatus(db, [testTokenKey], hostAccountId, { imessage: null, kakaotalk: TEST_KAKAOTALK_ID, telegram: null, whatsapp: null });
  if (status.state !== "pending") throw new Error(`Expected a pending code, got ${status.state}.`);
  const roomId = newKakaoTalkRoom();
  const logId = String(BigInt(Date.now()) * 1_000_000n + BigInt(Math.floor(Math.random() * 1_000_000)));
  const event = { eventId: `${roomId}:log:${logId}`, isGroup: false, logId, postedAt: new Date().toISOString(), relay: "mac", roomId, senderName: "Test Host", senderUserId: own.userId, text: status.code };
  expect((await kakaotalkRelay(db, { KAKAOTALK_ACTIVE_RELAY: "mac" }).post(event)).status).toBe(200);
  const [receipt] = await db<{ id: string }[]>`select id from app.imessage_receipts where message_id = ${`kakaotalk:${event.eventId}`}`;
  await im.runReceipt(receipt!.id);
  expect(await identityOf(own)).toMatchObject({ host_account_id: hostAccountId, kind: "linked" });
}

async function read(cookie: string) {
  const response = await readHandler(new Request(`${origin}/api/host/imessage/claimed-identity`, { headers: { cookie } }));
  const text = await response.text();
  return { body: (response.ok ? JSON.parse(text) : null) as ClaimedIdentityStatus | null, status: response.status, text };
}

async function remove(cookie: string, retryKey = randomUUID(), headers: Record<string, string> = JSON_FROM_APP) {
  const response = await commandHandler(
    new Request(`${origin}/api/host/imessage/commands`, {
      body: JSON.stringify({ input: {}, operation: CLAIMED_IDENTITY_REMOVE_OPERATION, retryKey }),
      headers: { cookie, ...headers },
      method: "POST",
    }),
  );
  const body = (await response.json()) as { result?: { removed: boolean } };
  return { removed: body.result?.removed, status: response.status };
}

describe("reading the claimed identity (task 2.6)", () => {
  it("shows none for an account with no identity, and never another account's", async () => {
    const host = await signInHost(db);
    const other = await signInHost(db);
    // A claim the member never confirmed in the room records nothing to show.
    await claimFor(host.hostAccountId, newCaller(), "김민수", false);
    await claimFor(other.hostAccountId, newCaller());

    expect((await read(host.cookie)).body).toEqual({ claimed: null });
    expect((await read(other.cookie)).body).toMatchObject({ claimed: { recordedAt: expect.any(String) } });
  });

  it("says when the member's confirmation recorded it, and names the member only while the claimed start waits", async () => {
    const host = await signInHost(db);
    const caller = newCaller();
    // The name is shown cleaned, as the claim page shows it.
    const { startId } = await claimFor(host.hostAccountId, caller, "김‮민수 ");
    const [recorded] = await db<{ created_at: Date }[]>`select created_at from app.kakaotalk_identities where user_hash = ${caller.hash}`;

    const shown = await read(host.cookie);
    expect(shown.body).toEqual({ claimed: { memberName: "김민수", recordedAt: recorded!.created_at.toISOString() } });
    // Never the user ID or its hash.
    expect(shown.text).not.toContain(caller.hash);
    expect(shown.text).not.toContain(caller.userId);

    // A later claim of another member, whom another account already holds, keeps the identity and its name.
    const held = newCaller();
    await claimFor((await signInHost(db)).hostAccountId, held, "다른계정");
    await claimFor(host.hostAccountId, held, "이영희");
    expect((await read(host.cookie)).body).toEqual({ claimed: { memberName: "김민수", recordedAt: recorded!.created_at.toISOString() } });

    // A start past its expiry no longer names anyone. It is deleted at once, so no other suite's sweep meets it.
    await db`update app.kakaotalk_room_meetings set expires_at = now() - interval '1 second' where id = ${startId}`;
    try {
      expect((await read(host.cookie)).body).toEqual({ claimed: { memberName: null, recordedAt: recorded!.created_at.toISOString() } });

      // Nor does a start of the same member the account never claimed on its page.
      const group = await groupOfRoom(db, testTokenKey, newKakaoTalkRoom());
      const unclaimed = await db.begin((tx) => createClaimableStart(tx, roomDeps, { groupId: group!.id, organizerHash: caller.hash, organizerName: "다른이름", terms: TERMS }));
      if ("problem" in unclaimed) throw new Error(unclaimed.problem);
      starts.push(unclaimed.startId);
      await db`update app.kakaotalk_room_meetings set host_account_id = ${host.hostAccountId} where id = ${unclaimed.startId}`;
      expect((await read(host.cookie)).body).toMatchObject({ claimed: { memberName: null } });
    } finally {
      await db`delete from app.kakaotalk_room_meetings where id = ${startId}`;
    }
  });

  it("shows none for an account whose only identity is linked", async () => {
    const host = await signInHost(db);
    await linkKakaoTalk(host.hostAccountId, newCaller());
    expect((await read(host.cookie)).body).toEqual({ claimed: null });
  });

  it("shows only the claimed identity of an account that holds both, and removing it keeps the linked one", async () => {
    const host = await signInHost(db);
    const caller = newCaller();
    const own = newCaller();
    // Claimed first; a link of the account's own KakaoTalk afterwards leaves the claim in place.
    await claimFor(host.hostAccountId, caller);
    await linkKakaoTalk(host.hostAccountId, own);

    const shown = await read(host.cookie);
    expect(shown.body).toMatchObject({ claimed: { memberName: "김민수" } });
    expect(shown.text).not.toContain(own.hash);

    expect(await remove(host.cookie)).toEqual({ removed: true, status: 201 });
    expect(await identityOf(caller)).toBeNull();
    expect(await identityOf(own)).toMatchObject({ host_account_id: host.hostAccountId, kind: "linked" });
    expect((await read(host.cookie)).body).toEqual({ claimed: null });
  });
});

describe("removing the claimed identity (task 2.6)", () => {
  it("removes it and changes no start or meeting, with the audit row Unlink leaves", async () => {
    const host = await signInHost(db);
    const caller = newCaller();
    // A start waiting for the account's setup, then a meeting once it is ready.
    const waiting = await claimFor(host.hostAccountId, caller);
    await makeHostReady(db, host.hostAccountId, { displayName: "박준비" });
    const bound = await claimFor(host.hostAccountId, caller);
    const starts = () =>
      db<{ id: string; host_account_id: string | null; claimed_at: Date | null; expires_at: Date | null; group_meeting_id: string | null; ended_at: Date | null }[]>`
        select id, host_account_id, claimed_at, expires_at, group_meeting_id, ended_at from app.kakaotalk_room_meetings
        where id in ${db([waiting.startId, bound.startId])} order by id
      `;
    const meetings = () => db<{ id: string; state: string }[]>`select id, state from app.group_meetings where host_account_id = ${host.hostAccountId}`;
    const before = { meetings: await meetings(), starts: await starts() };
    expect(before.meetings).toEqual([{ id: expect.any(String), state: "collecting" }]);

    const retryKey = randomUUID();
    expect(await remove(host.cookie, retryKey)).toEqual({ removed: true, status: 201 });
    expect(await identityOf(caller)).toBeNull();
    expect({ meetings: await meetings(), starts: await starts() }).toEqual(before);
    const [audit] = await db<{ actor: string; operation: string; resource_id: string; result: unknown }[]>`
      select actor, operation, resource_id, result from app.command_outcomes where retry_key = ${retryKey}
    `;
    expect(audit).toEqual({ actor: `host_account:${host.hostAccountId}`, operation: CLAIMED_IDENTITY_REMOVE_OPERATION, resource_id: host.hostAccountId, result: { removed: true } });
  });

  it("never removes a linked identity", async () => {
    const host = await signInHost(db);
    const own = newCaller();
    await linkKakaoTalk(host.hostAccountId, own);

    expect(await remove(host.cookie)).toEqual({ removed: false, status: 201 });
    expect(await identityOf(own)).toMatchObject({ host_account_id: host.hostAccountId, kind: "linked" });
  });

  it("replays a retried removal and removes nothing more", async () => {
    const host = await signInHost(db);
    const caller = newCaller();
    await claimFor(host.hostAccountId, caller);
    const retryKey = randomUUID();

    expect(await remove(host.cookie, retryKey)).toEqual({ removed: true, status: 201 });
    // The same retry key answers again what it answered, without running again.
    expect(await remove(host.cookie, retryKey)).toEqual({ removed: true, status: 200 });
    expect(await db`select 1 from app.command_outcomes where retry_key = ${retryKey}`).toHaveLength(1);
    // A new removal finds nothing to remove.
    expect(await remove(host.cookie)).toEqual({ removed: false, status: 201 });
    expect(await identityOf(caller)).toBeNull();
  });

  it("leaves another account's identity alone", async () => {
    const host = await signInHost(db);
    const other = await signInHost(db);
    const mine = newCaller();
    const theirs = newCaller();
    await claimFor(host.hostAccountId, mine);
    await claimFor(other.hostAccountId, theirs);

    // The command acts only on the signed-in account, whatever resource it is pointed at.
    const commands = imessageCommands({ lineNumber: "", origin, tokenKey: testTokenKey, tokenKeys: [testTokenKey] });
    const pointed = await runCommand({ authenticate: async () => ({ id: host.hostAccountId, kind: "host_account" }), db }, commands[CLAIMED_IDENTITY_REMOVE_OPERATION]!, {
      input: {},
      resourceId: other.hostAccountId,
      retryKey: randomUUID(),
    });
    expect(pointed).toMatchObject({ error: { category: "forbidden" }, ok: false });
    expect(await identityOf(theirs)).toEqual({ host_account_id: other.hostAccountId, kind: "claimed" });

    expect(await remove(host.cookie)).toEqual({ removed: true, status: 201 });
    expect(await identityOf(mine)).toBeNull();
    expect(await identityOf(theirs)).toEqual({ host_account_id: other.hostAccountId, kind: "claimed" });
  });

  it("refuses a cross-site or signed-out request", async () => {
    const host = await signInHost(db);
    const caller = newCaller();
    await claimFor(host.hostAccountId, caller);

    expect((await remove(host.cookie, randomUUID(), { "content-type": "application/json", origin: "https://evil.example" })).status).toBe(403);
    expect((await remove(host.cookie, randomUUID(), { "content-type": "application/json" })).status).toBe(403);
    expect((await remove(host.cookie, randomUUID(), { "content-type": "text/plain", origin })).status).toBe(415);
    expect((await remove("", randomUUID())).status).toBe(401);
    expect((await read("")).status).toBe(401);
    expect(await identityOf(caller)).toEqual({ host_account_id: host.hostAccountId, kind: "claimed" });
  });

  it("stays open to a suspended host, as Unlink does", async () => {
    const host = await signInHost(db);
    const caller = newCaller();
    await claimFor(host.hostAccountId, caller);
    await db`update app.host_accounts set status = 'suspended' where id = ${host.hostAccountId}`;

    // Reading is refused as the messaging card's status is; removing is not.
    expect((await read(host.cookie)).status).toBe(403);
    expect(await remove(host.cookie)).toEqual({ removed: true, status: 201 });
    expect(await identityOf(caller)).toBeNull();
  });

  it("lets the same member's next start be claimed again, by any account", async () => {
    const host = await signInHost(db);
    const other = await signInHost(db);
    const caller = newCaller();
    await claimFor(host.hostAccountId, caller);
    // While the account holds the member, another account's claim records nothing for it (design 3a).
    await claimFor(other.hostAccountId, caller);
    expect(await identityOf(caller)).toEqual({ host_account_id: host.hostAccountId, kind: "claimed" });

    expect(await remove(host.cookie)).toEqual({ removed: true, status: 201 });
    await claimFor(other.hostAccountId, caller);
    expect(await identityOf(caller)).toEqual({ host_account_id: other.hostAccountId, kind: "claimed" });
    expect(await identitiesOf(host.hostAccountId)).toEqual([]);
  });
});
