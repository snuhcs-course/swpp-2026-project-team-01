import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GOOGLE_CALENDAR_SCOPES } from "../../lib/contracts/google-scopes";
import { localDate } from "../../lib/contracts/timezone";
import { runCommand } from "../../lib/server/commands";
import { createGoogleCallbackHandler, createGoogleSignInHandler, type GoogleSignInDependencies } from "../../lib/server/google-sign-in";
import { createGrantedScopesFetcher } from "../../lib/server/google-token-info";
import { imessageCommands, readImessageStatus } from "../../lib/server/imessage-links";
import { outboxSealContext } from "../../lib/server/imessage-outbox";
import { groupOfRoom } from "../../lib/server/kakaotalk-groups";
import { kakaotalkUserHash } from "../../lib/server/kakaotalk-identities";
import { handleRoomMessage } from "../../lib/server/kakaotalk-room-commands";
import { receiveKakaoTalkClaim, receiveKakaoTalkHeartbeat } from "../../lib/server/kakaotalk-outbox";
import {
  claimRoomStart,
  createClaimableStart,
  createClaimConfirmHandler,
  createRoomLapseHandler,
  createRoomReadyHandler,
  readClaimPage,
  ROOM_LAPSE_JOB,
  type ClaimRouteDependencies,
  type RoomMeetingDependencies,
} from "../../lib/server/kakaotalk-room-meetings";
import { roomOrganizerName } from "../../lib/server/kakaotalk-room-posts";
import { ROOM_READY_JOB } from "../../lib/server/kakaotalk-room-ready";
import { ROOM_MEETINGS_FLAG } from "../../lib/server/kakaotalk-room-switch";
import { recordGoogleGrant } from "../../lib/server/provider-grants";
import { readSetupState } from "../../lib/server/setup";
import { confirmSettingsCommand } from "../../lib/server/setup-commands";
import type { SignUpLimits } from "../../lib/server/signup-limits";
import { openToken } from "../../lib/server/token-encryption";
import { completeGoogleLeg, cookieHeader, createGoogleUser, localAuthConfig, signInHost, UNBOUNDED_SIGN_UPS } from "./support/auth";
import { testDatabase } from "./support/database";
import { type FakeGoogle, startFakeGoogle } from "./support/fake-google";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { hostWithUser, imessageHarness } from "./support/imessage";
import { kakaotalkRelay, newKakaoTalkRoom, RELAY_OUTBOX_SECRET, TEST_KAKAOTALK_ID } from "./support/kakaotalk-relay";
import { holdLock, inOrder } from "./support/locks";
import { makeHostReady } from "./support/ready-host";
import { runJob, testTokenKey } from "./support/requests";
import { MONDAY } from "./support/scheduling";
import { hostCommandDeps, PRIMARY, prepareReviewableHost, type SeededHost, SETUP_ORIGIN, setupDependencies } from "./support/setup-host";

// Claiming a KakaoTalk room's start (group-chat-scheduling task 2.4, design
// 3a) against the local stack: the claim link a caller with no account gets,
// claimed by the first Google sign-in completed from it or by one tap of a
// signed-in host, under the start's row lock; the claimed identity; the
// meeting, created through group-scheduling's creation only once its host can
// take requests, at the claim or by the job after setup confirmation, with its
// introduction in the room; and the lapse sweep. A claim records no identity:
// the caller's own 'Thyme 맞아' in the room does (the security review's H1).
// Each test starts a room meeting with createClaimableStart, with room meetings
// switched on (KAKAOTALK_ROOM_MEETINGS).

const db = testDatabase();
const origin = "http://localhost:3000";
const roomDeps: RoomMeetingDependencies = { db, origin, tokenKey: testTokenKey, tokenKeys: [testTokenKey] };
const routeDeps = (): ClaimRouteDependencies => ({ appOrigin: origin, auth: localAuthConfig(), db, tokenKey: testTokenKey, tokenKeys: [testTokenKey] });
const confirm = createClaimConfirmHandler(routeDeps);
const TERMS = { durationMinutes: 120, participants: 5, purpose: "스터디 모임", rangeEnd: addDays(MONDAY, 4), rangeStart: MONDAY };
let google: FakeGoogle;
let photon: FakePhoton;
let setup: ReturnType<typeof setupDependencies>;
let signInDeps: GoogleSignInDependencies;
const im = imessageHarness(db, () => photon);
const switched = process.env[ROOM_MEETINGS_FLAG];

beforeAll(async () => {
  process.env[ROOM_MEETINGS_FLAG] = "1";
  google = await startFakeGoogle();
  photon = await startFakePhoton();
  setup = setupDependencies(db, google);
  signInDeps = {
    appOrigin: origin,
    auth: localAuthConfig(),
    db,
    // Nothing listens on the discard port, so sign-in records no Calendar grant.
    fetchGrantedScopes: createGrantedScopesFetcher("http://127.0.0.1:9/tokeninfo"),
    signUpLimits: UNBOUNDED_SIGN_UPS,
    tokenKey: testTokenKey,
  };
});

afterAll(async () => {
  if (switched === undefined) delete process.env[ROOM_MEETINGS_FLAG];
  else process.env[ROOM_MEETINGS_FLAG] = switched;
  await db`delete from app.kakaotalk_relay_heartbeats`;
  await google.close();
  await photon.close();
  await db.end();
});

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

let lastUser = 800_000_000_000 + Math.floor(Math.random() * 1_000_000) * 1000;

function newCaller() {
  lastUser += 1;
  return { hash: kakaotalkUserHash(testTokenKey, String(lastUser)), userId: String(lastUser) };
}

type Room = { readonly groupId: string; readonly roomHash: string; readonly roomId: string };
type Caller = ReturnType<typeof newCaller>;

async function newRoom(): Promise<Room> {
  const roomId = newKakaoTalkRoom();
  const group = await groupOfRoom(db, testTokenKey, roomId);
  return { groupId: group!.id, roomHash: group!.roomHash, roomId };
}

async function startIn(room: Room, caller: Caller, terms = TERMS, name: string | null = "김민수") {
  const created = await db.begin((tx) => createClaimableStart(tx, roomDeps, { groupId: room.groupId, organizerHash: caller.hash, organizerName: name, terms }));
  if ("problem" in created) throw new Error(`The start was refused: ${created.problem}`);
  const token = new URL(created.claimUrl).pathname.split("/").at(-1)!;
  return { ...created, token };
}

// The caller's 'Thyme 맞아' in a room the relay says is no open chat, the
// fixed command that alone records the claimed identity.
async function confirmInRoom(room: Room, caller: Caller) {
  await db`update app.kakaotalk_groups set open_chat = false where id = ${room.groupId}`;
  const deps = { ...roomDeps, activeRelay: "mac" as const, enabled: true, names: ["타임래빗"] };
  return db.begin((tx) => handleRoomMessage(tx, deps, { receiptId: randomUUID(), roomId: room.roomId, text: "타임래빗 맞아", userHash: caller.hash }));
}

async function startRow(startId: string) {
  const [row] = await db<
    { host_account_id: string | null; claimed_at: Date | null; group_meeting_id: string | null; expires_at: Date | null; claim_sealed: boolean }[]
  >`
    select host_account_id, claimed_at, group_meeting_id, expires_at, claim_ciphertext is not null as claim_sealed
    from app.kakaotalk_room_meetings where id = ${startId}
  `;
  return row ?? null;
}

async function identityOf(caller: Caller) {
  const [row] = await db<{ host_account_id: string; kind: string }[]>`
    select host_account_id, kind from app.kakaotalk_identities where user_hash = ${caller.hash}
  `;
  return row ?? null;
}

async function meetingsOf(hostAccountId: string) {
  return db<{ id: string; organizer_hash: string | null; state: string }[]>`
    select id, organizer_hash, state from app.group_meetings where host_account_id = ${hostAccountId}
  `;
}

// The fixed lines recorded for a room, oldest first, with their frozen text.
async function roomLines(room: Room) {
  const rows = await db<{ id: string; dedupe_key: string; kind: string; text_ciphertext: string; sealed_key_id: string }[]>`
    select id, dedupe_key, kind, text_ciphertext, sealed_key_id from app.imessage_outbox
    where channel = 'kakaotalk' and recipient_hash = ${room.roomHash} and dedupe_key like 'group-room:%'
    order by created_at, id
  `;
  return rows.map((row) => ({
    id: row.id,
    key: row.dedupe_key,
    kind: row.kind,
    text: openToken([testTokenKey], { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id }, outboxSealContext(row.id)),
  }));
}

async function lapseJob(startId: string, phase: "open" | "claimed") {
  const [job] = await db<{ id: string; run_after: Date }[]>`
    select id, run_after from app.jobs where kind = ${ROOM_LAPSE_JOB} and dedupe_key = ${`start:${startId}:${phase}`}
  `;
  return job ?? null;
}

// A Google user whose profile carries a name, as Google's would.
async function namedGoogleUser(name: string | null) {
  const user = await createGoogleUser(db, `host${randomUUID().replaceAll("-", "").slice(0, 12)}@example.test`);
  if (name) await db`update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || ${db.json({ full_name: name })} where id = ${user.userId}`;
  return user;
}

async function accountOf(userId: string) {
  const [row] = await db<{ host_account_id: string }[]>`select host_account_id from app.google_identities where auth_user_id = ${userId}`;
  return row?.host_account_id ?? null;
}

// Signs in through the real routes from the claim page's button: only Google's
// leg is simulated. The page's own link is a same-origin navigation whose
// referrer is the page.
async function signInFromClaim(
  token: string,
  userId: string,
  options: { readonly headers?: Record<string, string>; readonly limits?: SignUpLimits; readonly address?: string } = {},
) {
  const deps = () => ({ ...signInDeps, ...(options.limits ? { signUpLimits: options.limits } : {}) });
  const signIn = await createGoogleSignInHandler(deps)(
    new Request(`${origin}/auth/sign-in?return=claim&token=${token}`, { headers: options.headers ?? { referer: `${origin}/g/claim/${token}`, "sec-fetch-site": "same-origin" } }),
  );
  const authorize = new URL(signIn.headers.get("location")!);
  await fetch(authorize, { redirect: "manual" });
  const code = await completeGoogleLeg(db, authorize.searchParams.get("code_challenge")!, userId, { accessToken: `ya29.${randomUUID()}`, refreshToken: null });
  const callback = await createGoogleCallbackHandler(deps)(
    new Request(`${origin}/auth/callback?code=${code}`, {
      headers: { cookie: cookieHeader(signIn), ...(options.address ? { "x-forwarded-for": options.address } : {}) },
    }),
  );
  return { callback, cookie: cookieHeader(signIn, callback), location: callback.headers.get("location") };
}

// Links the host's KakaoTalk by code from their own 1:1 chat through the Mac
// relay, which records their user ID as a linked identity (task 2.2).
async function linkKakaoTalk(hostAccountId: string, userId: string) {
  const commands = imessageCommands({
    kakaotalkAccountId: TEST_KAKAOTALK_ID,
    lineNumber: "",
    origin,
    tokenKey: testTokenKey,
    tokenKeys: [testTokenKey],
  });
  const created = await runCommand({ authenticate: async () => ({ id: hostAccountId, kind: "host_account" }), db }, commands["imessage.link.create"]!, {
    input: { channel: "kakaotalk" },
    resourceId: hostAccountId,
    retryKey: randomUUID(),
  });
  expect(created.ok).toBe(true);
  const status = await readImessageStatus(db, [testTokenKey], hostAccountId, { imessage: null, kakaotalk: TEST_KAKAOTALK_ID, whatsapp: null });
  if (status.state !== "pending") throw new Error(`Expected a pending code, got ${status.state}.`);
  const roomId = newKakaoTalkRoom();
  const logId = String(BigInt(Date.now()) * 1_000_000n + BigInt(Math.floor(Math.random() * 1_000_000)));
  const event = { eventId: `${roomId}:log:${logId}`, isGroup: false, logId, postedAt: new Date().toISOString(), relay: "mac", roomId, senderName: "Test Host", senderUserId: userId, text: status.code };
  const mac = kakaotalkRelay(db, { KAKAOTALK_ACTIVE_RELAY: "mac" });
  expect((await mac.post(event)).status).toBe(200);
  const [receipt] = await db<{ id: string }[]>`select id from app.imessage_receipts where message_id = ${`kakaotalk:${event.eventId}`}`;
  await im.runReceipt(receipt!.id);
}

function tap(token: string, cookie: string, headers: Record<string, string> = { origin }) {
  return confirm(new Request(`${origin}/g/claim/${token}/confirm`, { headers: { cookie, ...headers }, method: "POST" }), token);
}

// Confirms setup the way a new host does, through the real confirmation.
async function confirmSetup(hostAccountId: string, email: string) {
  const refreshToken = `refresh-${randomUUID()}`;
  const calendars = [{ ...PRIMARY, id: email }];
  await recordGoogleGrant(db, setup.tokenKey, { grantedScopes: [...GOOGLE_CALENDAR_SCOPES], hostAccountId, refreshToken });
  google.setFixture(refreshToken, { calendars, events: {} });
  const live = await prepareReviewableHost(db, { calendars, hostAccountId, primaryId: email } as unknown as SeededHost);
  const state = await readSetupState(setup, hostAccountId);
  const outcome = await runCommand(hostCommandDeps(db, hostAccountId), confirmSettingsCommand(live, SETUP_ORIGIN), {
    expectedRevision: state!.draft.revision,
    input: { proposalHash: state!.proposalHash },
    resourceId: hostAccountId,
    retryKey: randomUUID(),
  });
  if (!outcome.ok) throw new Error(`Setup confirmation failed: ${JSON.stringify(outcome)}`);
}

describe("claiming a room start (task 2.4)", () => {
  it("lets a new Google identity claim by signing in, with nothing to answer until its setup is confirmed", async () => {
    const room = await newRoom();
    const caller = newCaller();
    const start = await startIn(room, caller);
    const user = await namedGoogleUser("김주최");

    const signedIn = await signInFromClaim(start.token, user.userId);
    expect(signedIn.location).toBe(`${origin}/g/claim/${start.token}`);
    // Sign-in created the account, and the claim made it the start's host.
    const hostAccountId = await accountOf(user.userId);
    expect(hostAccountId).not.toBeNull();
    expect(await startRow(start.startId)).toMatchObject({ claim_sealed: false, group_meeting_id: null, host_account_id: hostAccountId });
    // The claim alone records no identity.
    expect(await identityOf(caller)).toBeNull();
    // Nothing to answer yet: no meeting, and the room hears which Google account claimed it, with no link.
    expect(await meetingsOf(hostAccountId!)).toEqual([]);
    const [claimed, ...more] = await roomLines(room);
    expect(more).toEqual([]);
    expect(claimed!.text).toBe(
      "주최자가 정해졌어요(구글 계정 이름: 김주최). 준비가 끝나면 모두가 답할 링크를 올릴게요. 김민수님, 이 구글 계정이 본인 것이면 'Thyme 맞아'를, 아니면 'Thyme 취소'를 보내 주세요.",
    );
    expect(claimed!.text).not.toContain("/g/");
    // The claimer reopening the link sees that the meeting waits for its setup.
    expect(await readClaimPage(start.token, signedIn.cookie, routeDeps)).toEqual({ state: "waiting", terms: expect.objectContaining({ purpose: "스터디 모임" }) });

    await confirmSetup(hostAccountId!, user.email);
    const [ready] = await db<{ id: string }[]>`
      select id from app.jobs where kind = ${ROOM_READY_JOB} and payload ->> 'hostAccountId' = ${hostAccountId!} and state = 'pending'
    `;
    expect(ready).toBeDefined();
    expect(await runJob(db, ready!.id, createRoomReadyHandler(() => roomDeps))).toBe("completed");

    const [meeting] = await meetingsOf(hostAccountId!);
    expect(meeting).toMatchObject({ organizer_hash: caller.hash, state: "collecting" });
    expect(await startRow(start.startId)).toMatchObject({ expires_at: null, group_meeting_id: meeting!.id, host_account_id: hostAccountId });
    // The binding the ready job made keeps the caller's KakaoTalk name for the room's lines (design 27).
    expect(await roomOrganizerName(db, roomDeps, start.startId)).toBe("김민수");
    // The claimed line, then the introduction in its three messages (design 13).
    const lines = await roomLines(room);
    expect(lines).toHaveLength(4);
    expect(lines[1]!.text).toMatch(new RegExp(`^안녕하세요, Thyme이에요\\. 김주최님이 .+ 중 2시간, \\d+명 기준으로 '스터디 모임' 시간을 정하려고 해요\\.$`));
    const introduction = lines.slice(1).map((line) => line.text).join("\n");
    expect(lines[2]!.text).toContain(`\n${origin}/g/`);
    expect(introduction).not.toContain(start.token);
    const view = await readClaimPage(start.token, signedIn.cookie, routeDeps);
    expect(view).toMatchObject({ meetingState: "collecting", purpose: "스터디 모임", state: "meeting" });
    expect(introduction).toContain((view as { link: string }).link);
    // The caller's own 맞아 in the room records the claimed identity.
    expect(await confirmInRoom(room, caller)).toBe("command");
    expect(await identityOf(caller)).toEqual({ host_account_id: hostAccountId, kind: "claimed" });
  });

  it("gives a signed-in host who can take requests the meeting at once, in one post, for one tap", async () => {
    const room = await newRoom();
    const caller = newCaller();
    const start = await startIn(room, caller);
    const host = await signInHost(db);
    await db`update app.host_accounts set display_name = '박준비' where id = ${host.hostAccountId}`;
    await makeHostReady(db, host.hostAccountId, { displayName: "박준비" });

    // A post from another site claims nothing.
    expect((await tap(start.token, host.cookie, {})).status).toBe(403);
    expect((await tap(start.token, host.cookie, { origin: "https://evil.example" })).status).toBe(403);
    expect(await startRow(start.startId)).toMatchObject({ claimed_at: null, host_account_id: null });

    const response = await tap(start.token, host.cookie);
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${origin}/g/claim/${start.token}`);
    const [meeting] = await meetingsOf(host.hostAccountId);
    expect(meeting).toMatchObject({ organizer_hash: caller.hash, state: "collecting" });
    expect(await roomOrganizerName(db, roomDeps, start.startId)).toBe("김민수");
    // The claimed line, then the introduction's three messages, recorded in one go.
    const lines = await roomLines(room);
    expect(lines).toHaveLength(4);
    expect(lines[0]!.text).toBe("주최자가 정해졌어요(구글 계정 이름: 박준비). 김민수님, 이 구글 계정이 본인 것이면 'Thyme 맞아'를, 아니면 'Thyme 취소'를 보내 주세요.");
    expect(lines[1]!.text).toMatch(/^안녕하세요, Thyme이에요\. 박준비님이 /);
    expect(await identityOf(caller)).toBeNull();
    expect(lines[2]!.text).toContain(`\n${origin}/g/`);
    // No lapse is scheduled for a start that became its meeting.
    expect(await lapseJob(start.startId, "claimed")).toBeNull();
    expect(await readClaimPage(start.token, host.cookie, routeDeps)).toMatchObject({ state: "meeting" });
    // A second tap changes nothing.
    expect((await tap(start.token, host.cookie)).status).toBe(303);
    expect(await meetingsOf(host.hostAccountId)).toHaveLength(1);
    expect(await roomLines(room)).toHaveLength(4);
  });

  it("claims nothing when a signed-in person only opens the link", async () => {
    const room = await newRoom();
    const start = await startIn(room, newCaller());
    const host = await signInHost(db);

    const view = await readClaimPage(start.token, host.cookie, routeDeps);
    expect(view).toEqual({
      callerName: "김민수",
      state: "open",
      terms: { durationMinutes: 120, purpose: "스터디 모임", rangeEnd: TERMS.rangeEnd, rangeStart: TERMS.rangeStart },
      viewer: "can_claim",
    });
    expect(await readClaimPage(start.token, "", routeDeps)).toMatchObject({ state: "open", viewer: "signed_out" });
    expect(await startRow(start.startId)).toMatchObject({ claim_sealed: true, claimed_at: null, host_account_id: null });
    expect(await roomLines(room)).toEqual([]);
  });

  it("claims only from a sign-in this token's claim page started", async () => {
    const room = await newRoom();
    const start = await startIn(room, newCaller());
    const other = await startIn(await newRoom(), newCaller());

    // A link on another site, or one with no fetch metadata and another site's referrer, signs in and claims
    // nothing; so does a same-origin navigation from anywhere but this token's claim page, such as a link shown
    // on /app or another start's claim page.
    const refused: Record<string, string>[] = [
      { "sec-fetch-site": "cross-site" },
      { referer: "https://evil.example/claim" },
      {},
      { referer: `${origin}/app`, "sec-fetch-site": "same-origin" },
      { "sec-fetch-site": "same-origin" },
      { referer: `${origin}/g/claim/${other.token}`, "sec-fetch-site": "same-origin" },
      { referer: `${origin}/g/claim/${start.token}`, "sec-fetch-site": "cross-site" },
    ];
    for (const headers of refused) {
      const user = await namedGoogleUser(null);
      const signedIn = await signInFromClaim(start.token, user.userId, { headers });
      expect(signedIn.location).toBe(`${origin}/app`);
      expect(await startRow(start.startId)).toMatchObject({ claimed_at: null, host_account_id: null });
    }

    // A browser that sends no fetch metadata but this origin's referrer, as the page's link does.
    const user = await namedGoogleUser(null);
    const signedIn = await signInFromClaim(start.token, user.userId, { headers: { referer: `${origin}/g/claim/${start.token}` } });
    expect(signedIn.location).toBe(`${origin}/g/claim/${start.token}`);
    expect(await startRow(start.startId)).toMatchObject({ host_account_id: await accountOf(user.userId) });
    expect((await roomLines(room))[0]!.text).toMatch(/^주최자가 정해졌어요\(이름이 없는 구글 계정\)\. /);
  });

  it("lets one of two claims at once win", async () => {
    const room = await newRoom();
    const caller = newCaller();
    const start = await startIn(room, caller);
    const first = await signInHost(db);
    const second = await signInHost(db);

    const held = await holdLock(db, (tx) => tx`select 1 from app.kakaotalk_room_meetings where id = ${start.startId} for update`);
    const [a, b] = await inOrder(
      db,
      held,
      () => claimRoomStart(roomDeps, start.token, first.hostAccountId),
      () => claimRoomStart(roomDeps, start.token, second.hostAccountId),
    );
    expect(a).toEqual({ created: false, outcome: "claimed" });
    expect(b).toEqual({ outcome: "closed" });
    expect(await startRow(start.startId)).toMatchObject({ host_account_id: first.hostAccountId });
    expect(await identityOf(caller)).toBeNull();
    expect(await roomLines(room)).toHaveLength(1);
    // The loser is told the link is no longer open, and names no one.
    expect(await readClaimPage(start.token, second.cookie, routeDeps)).toEqual({ state: "closed" });
  });

  it("names no one for a spent, an expired or an unknown link, except to the account that claimed it", async () => {
    const spent = await startIn(await newRoom(), newCaller());
    const claimer = await signInHost(db);
    const other = await signInHost(db);
    expect(await claimRoomStart(roomDeps, spent.token, claimer.hostAccountId)).toMatchObject({ outcome: "claimed" });
    expect(await readClaimPage(spent.token, other.cookie, routeDeps)).toEqual({ state: "closed" });
    expect(await readClaimPage(spent.token, "", routeDeps)).toEqual({ state: "closed" });
    expect(await claimRoomStart(roomDeps, spent.token, other.hostAccountId)).toEqual({ outcome: "closed" });
    // The claiming account reopening its link sees where its meeting stands.
    expect(await readClaimPage(spent.token, claimer.cookie, routeDeps)).toMatchObject({ state: "waiting", terms: { purpose: "스터디 모임" } });
    expect(await claimRoomStart(roomDeps, spent.token, claimer.hostAccountId)).toEqual({ outcome: "mine" });

    const expired = await startIn(await newRoom(), newCaller());
    await db`update app.kakaotalk_room_meetings set expires_at = now() - interval '1 minute' where id = ${expired.startId}`;
    expect(await readClaimPage(expired.token, other.cookie, routeDeps)).toEqual({ state: "closed" });
    expect(await claimRoomStart(roomDeps, expired.token, other.hostAccountId)).toEqual({ outcome: "closed" });
    // Nor does the sign-in route record a return for it.
    const user = await namedGoogleUser(null);
    expect((await signInFromClaim(expired.token, user.userId)).location).toBe(`${origin}/app`);
    expect(await startRow(expired.startId)).toMatchObject({ claimed_at: null, host_account_id: null });

    for (const unknown of ["A".repeat(43), "not-a-token", ""]) {
      expect(await readClaimPage(unknown, other.cookie, routeDeps)).toEqual({ state: "closed" });
      expect(await claimRoomStart(roomDeps, unknown, other.hostAccountId)).toEqual({ outcome: "closed" });
    }
  });

  it("claims nothing past a sign-up bound or for a suspended account", async () => {
    const room = await newRoom();
    const start = await startIn(room, newCaller());

    const bounded = await namedGoogleUser("한도초과");
    const address = `198.51.100.${Math.floor(Math.random() * 250) + 1}, 10.${Math.floor(Math.random() * 250)}.1.${Math.floor(Math.random() * 250)}`;
    const limited = await signInFromClaim(start.token, bounded.userId, { address, limits: { perSource: 0, service: Number.POSITIVE_INFINITY } });
    expect(limited.location).toBe(`${origin}/app?sign_in=limited`);
    expect(await accountOf(bounded.userId)).toBeNull();
    expect(await startRow(start.startId)).toMatchObject({ claimed_at: null, host_account_id: null });

    const suspended = await createGoogleUser(db);
    const [account] = await db<{ id: string }[]>`insert into app.host_accounts (status) values ('suspended') returning id`;
    await db`
      insert into app.google_identities (google_subject, host_account_id, auth_user_id, email)
      values (${suspended.googleSubject}, ${account!.id}, ${suspended.userId}, ${suspended.email})
    `;
    const signedIn = await signInFromClaim(start.token, suspended.userId);
    expect(signedIn.location).toBe(`${origin}/g/claim/${start.token}`);
    expect(await startRow(start.startId)).toMatchObject({ claimed_at: null, host_account_id: null });
    expect(await readClaimPage(start.token, signedIn.cookie, routeDeps)).toMatchObject({ state: "open", viewer: "cannot_claim" });
    expect((await tap(start.token, signedIn.cookie)).status).toBe(303);
    expect(await claimRoomStart(roomDeps, start.token, account!.id)).toEqual({ outcome: "refused" });
    expect(await startRow(start.startId)).toMatchObject({ claimed_at: null, host_account_id: null });
    expect(await roomLines(room)).toEqual([]);
  });

  it("keeps a caller's user ID with the account first confirmed in the room, and replaces an account's earlier claimed one", async () => {
    const caller = newCaller();
    const [firstRoom, secondRoom] = [await newRoom(), await newRoom()];
    const firstStart = await startIn(firstRoom, caller);
    const secondStart = await startIn(secondRoom, caller);
    const first = await signInHost(db);
    const second = await signInHost(db);
    // The second account already holds another caller's claimed identity, confirmed in its room.
    const earlier = newCaller();
    const earlierRoom = await newRoom();
    expect(await claimRoomStart(roomDeps, (await startIn(earlierRoom, earlier)).token, second.hostAccountId)).toMatchObject({ outcome: "claimed" });
    expect(await identityOf(earlier)).toBeNull();
    expect(await confirmInRoom(earlierRoom, earlier)).toBe("command");
    expect(await identityOf(earlier)).toEqual({ host_account_id: second.hostAccountId, kind: "claimed" });

    expect(await claimRoomStart(roomDeps, firstStart.token, first.hostAccountId)).toMatchObject({ outcome: "claimed" });
    expect(await claimRoomStart(roomDeps, secondStart.token, second.hostAccountId)).toMatchObject({ outcome: "claimed" });
    expect(await confirmInRoom(firstRoom, caller)).toBe("command");
    expect(await confirmInRoom(secondRoom, caller)).toBe("command");
    // The second claim still makes its claimer the host, but the mapping stays with the first confirmed.
    expect(await startRow(secondStart.startId)).toMatchObject({ host_account_id: second.hostAccountId });
    expect(await identityOf(caller)).toEqual({ host_account_id: first.hostAccountId, kind: "claimed" });
    expect(await identityOf(earlier)).toEqual({ host_account_id: second.hostAccountId, kind: "claimed" });
    expect((await roomLines(secondRoom)).at(-1)!.text).toBe("확인했어요.");

    // Confirming a claim of an unmapped caller replaces the account's earlier claimed identity.
    const next = newCaller();
    const nextRoom = await newRoom();
    expect(await claimRoomStart(roomDeps, (await startIn(nextRoom, next)).token, second.hostAccountId)).toMatchObject({ outcome: "claimed" });
    expect(await identityOf(earlier)).toEqual({ host_account_id: second.hostAccountId, kind: "claimed" });
    expect(await confirmInRoom(nextRoom, next)).toBe("command");
    expect(await identityOf(next)).toEqual({ host_account_id: second.hostAccountId, kind: "claimed" });
    expect(await identityOf(earlier)).toBeNull();
    expect((await roomLines(nextRoom)).at(-1)!.text).toBe("확인했어요. 다음부터 이 방이나 다른 방에서 부르면 링크 없이 이 주최자 계정으로 모임을 열어요.");
  });
});

describe("claim fixes from the security review", () => {
  it("starts nothing for a purpose that reads as a link, and keeps a purpose cleaned", async () => {
    const room = await newRoom();
    for (const purpose of ["공지 https://evil.example/login", "www.evil.com 확인", "evil.com 이벤트"]) {
      const created = await db.begin((tx) =>
        createClaimableStart(tx, roomDeps, { groupId: room.groupId, organizerHash: newCaller().hash, organizerName: "김민수", terms: { ...TERMS, purpose } }),
      );
      expect(created, purpose).toEqual({ problem: "invalid_terms" });
    }
    expect(await db`select 1 from app.kakaotalk_room_meetings where group_id = ${room.groupId}`).toHaveLength(0);

    const start = await startIn(room, newCaller(), { ...TERMS, purpose: "스터디\u202E\u2028모임" });
    const [stored] = await db<{ purpose: string }[]>`select purpose from app.kakaotalk_room_meetings where id = ${start.startId}`;
    expect(stored!.purpose).toBe("스터디 모임");
  });

  it("records no claimed identity for an account whose own KakaoTalk is linked, and still claims the start", async () => {
    const room = await newRoom();
    const caller = newCaller();
    const start = await startIn(room, caller);
    const host = await hostWithUser(db);
    const own = newCaller();
    await linkKakaoTalk(host.hostAccountId, own.userId);
    expect(await identityOf(own)).toMatchObject({ host_account_id: host.hostAccountId, kind: "linked" });

    expect(await claimRoomStart(roomDeps, start.token, host.hostAccountId)).toEqual({ created: false, outcome: "claimed" });
    expect(await startRow(start.startId)).toMatchObject({ host_account_id: host.hostAccountId });
    expect(await confirmInRoom(room, caller)).toBe("command");
    expect(await identityOf(caller)).toBeNull();
    expect(await identityOf(own)).toMatchObject({ host_account_id: host.hostAccountId, kind: "linked" });
  });

  it("treats a start that already has a host but no claim as closed", async () => {
    const room = await newRoom();
    const start = await startIn(room, newCaller());
    const waitingFor = await signInHost(db);
    const claimer = await signInHost(db);
    // A recognized caller's start waits for their host and has no claim; the row may still carry a claim hash.
    await db`update app.kakaotalk_room_meetings set host_account_id = ${waitingFor.hostAccountId} where id = ${start.startId}`;

    expect(await claimRoomStart(roomDeps, start.token, claimer.hostAccountId)).toEqual({ outcome: "closed" });
    expect(await startRow(start.startId)).toMatchObject({ claimed_at: null, host_account_id: waitingFor.hostAccountId });
    expect(await readClaimPage(start.token, claimer.cookie, routeDeps)).toEqual({ state: "closed" });
    const user = await namedGoogleUser(null);
    expect((await signInFromClaim(start.token, user.userId)).location).toBe(`${origin}/app`);
    expect(await startRow(start.startId)).toMatchObject({ claimed_at: null, host_account_id: waitingFor.hostAccountId });
    expect(await roomLines(room)).toEqual([]);
  });
});

describe("the lapse sweep (task 2.4)", () => {
  it("lapses an unclaimed start when its link expires, tells the room once, and frees the room", async () => {
    const room = await newRoom();
    const start = await startIn(room, newCaller());
    const live = await startIn(await newRoom(), newCaller());
    // 24 hours, as the range ends later.
    expect(Math.abs(start.expiresAt.getTime() - (Date.now() + 24 * 3_600_000))).toBeLessThan(60_000);
    const job = await lapseJob(start.startId, "open");
    expect(job?.run_after.getTime()).toBe(start.expiresAt.getTime());

    // 24 hours pass.
    await db`update app.kakaotalk_room_meetings set expires_at = now() - interval '1 second' where id = ${start.startId}`;
    expect(await runJob(db, job!.id, createRoomLapseHandler(() => roomDeps))).toBe("completed");
    expect(await startRow(start.startId)).toBeNull();
    expect(await startRow(live.startId)).not.toBeNull();
    const lines = await roomLines(room);
    expect(lines.map((line) => line.text)).toEqual(["'스터디 모임' 모임은 주최자가 정해지지 않아 닫혔어요. 다시 잡으려면 Thyme을 불러 주세요."]);
    // The link names no one now, and the room can start again.
    expect(await readClaimPage(start.token, "", routeDeps)).toEqual({ state: "closed" });
    await startIn(room, newCaller());
    // Running the sweep again posts nothing more.
    const again = await lapseJob(live.startId, "open");
    await db`update app.jobs set state = 'pending' where id = ${again!.id}`;
    expect(await runJob(db, again!.id, createRoomLapseHandler(() => roomDeps))).toBe("completed");
    expect(await roomLines(room)).toHaveLength(1);
  });

  it("closes a link at the end of a range that ends sooner than 24 hours", async () => {
    const today = localDate(new Date(), "Asia/Seoul");
    const start = await startIn(await newRoom(), newCaller(), { ...TERMS, rangeEnd: today, rangeStart: today });
    expect(start.expiresAt.toISOString()).toBe(new Date(`${addDays(today, 1)}T00:00:00+09:00`).toISOString());
  });

  it("lapses a claimed start whose host never becomes ready seven days after the claim, and tells the room once", async () => {
    const room = await newRoom();
    const caller = newCaller();
    const start = await startIn(room, caller);
    const host = await signInHost(db);
    expect(await claimRoomStart(roomDeps, start.token, host.hostAccountId)).toEqual({ created: false, outcome: "claimed" });
    const claimed = await startRow(start.startId);
    expect(claimed!.expires_at!.getTime() - claimed!.claimed_at!.getTime()).toBe(7 * 86_400_000);
    const job = await lapseJob(start.startId, "claimed");
    expect(job?.run_after.getTime()).toBe(claimed!.expires_at!.getTime());

    // Seven days pass with setup unfinished.
    await db`update app.kakaotalk_room_meetings set expires_at = now() - interval '1 second' where id = ${start.startId}`;
    expect(await runJob(db, job!.id, createRoomLapseHandler(() => roomDeps))).toBe("completed");
    expect(await startRow(start.startId)).toBeNull();
    expect(await meetingsOf(host.hostAccountId)).toEqual([]);
    expect((await roomLines(room)).map((line) => line.text)).toEqual([
      expect.stringContaining("주최자가 정해졌어요"),
      "'스터디 모임' 모임은 주최자 준비가 끝나지 않아 닫혔어요. 다시 잡으려면 Thyme을 불러 주세요.",
    ]);
    expect(await readClaimPage(start.token, host.cookie, routeDeps)).toEqual({ state: "closed" });
    // The caller never confirmed it in the room, so nothing was kept.
    expect(await identityOf(caller)).toBeNull();
  });
});

describe("room lines through the relay (task 2.4)", () => {
  it("waits while the phone is active, then goes through the Mac relay to the group's room only", async () => {
    const room = await newRoom();
    const start = await startIn(room, newCaller());
    const host = await signInHost(db);
    expect(await claimRoomStart(roomDeps, start.token, host.hostAccountId)).toMatchObject({ outcome: "claimed" });
    const [line] = await roomLines(room);
    await im.send(line!.id);

    const phone = kakaotalkRelay(db);
    expect((await phone.heartbeat()).status).toBe(200);
    // A locked phone never nudges, and would still reply through a posted notification; the line waits even
    // when the phone names the room as a group room.
    const fromPhone = JSON.stringify({ groupRooms: [room.roomId], locked: true, postedRooms: [room.roomId], replyableRooms: [room.roomId] });
    expect((await receiveKakaoTalkClaim(phone.signed("/kakaotalk/outbox/claim", fromPhone, RELAY_OUTBOX_SECRET), phone.deps)).status).toBe(204);
    const [waiting] = await db<{ state: string }[]>`select state from app.imessage_outbox where id = ${line!.id}`;
    expect(waiting!.state).toBe("queued");

    const mac = kakaotalkRelay(db, { KAKAOTALK_ACTIVE_RELAY: "mac" });
    const beat = JSON.stringify({ accessibilityEnabled: true, listenerEnabled: true, locked: false, relay: "mac" });
    expect((await receiveKakaoTalkHeartbeat(mac.signed("/kakaotalk/heartbeat", beat, RELAY_OUTBOX_SECRET), mac.deps)).status).toBe(200);
    const claim = (rooms: Record<string, string[]>) =>
      receiveKakaoTalkClaim(
        mac.signed("/kakaotalk/outbox/claim", JSON.stringify({ locked: false, memberRooms: [], postedRooms: [], relay: "mac", replyableRooms: [], ...rooms }), RELAY_OUTBOX_SECRET),
        mac.deps,
      );
    // As a 1:1 room it is not sent; as the group room the relay may post in, it is.
    expect((await claim({ replyableRooms: [room.roomId] })).status).toBe(204);
    const answer = await claim({ groupRooms: [room.roomId], memberRooms: [room.roomId] });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toMatchObject({ id: line!.id, mode: "reply", roomId: room.roomId, text: line!.text });
  });
});
