import { randomBytes, randomUUID } from "node:crypto";
import type { ClaimedKakaotalkIdentity } from "../contracts/imessage";
import { localDate } from "../contracts/timezone";
import { linkLike, ROOM_LINES, roomName, roomText } from "./channel-texts";
import { type Database, database, type Queryable, type Transaction } from "./database";
import {
  createGroupMeetingForHost,
  type GroupRow,
  type GroupTerms,
  groupTermsProblem,
  groupTermsSchema,
  groupUrl,
  hashGroupToken,
  isGroupToken,
  openGroupToken,
  readGroup,
} from "./group-meetings";
import { readHostStanding } from "./host-eligibility";
import { recordOutbound } from "./imessage-outbox";
import { type JobHandler, publishJob } from "./jobs";
import { GROUP_ROOM_LINE_PREFIX, groupContext } from "./kakaotalk-groups";
import { type AppOrigins, appOriginsFromEnvironment, crossSiteRefusal, requestAppOrigin, sameOriginNavigation, unknownHost } from "./same-origin";
import { type SupabaseAuthConfig, supabaseAuthConfigFromEnvironment, verifiedUserId } from "./supabase-auth";
import { openToken, sealToken, type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// A KakaoTalk room's start and its claim (group-chat-scheduling design 3 and
// 3a, D14). A start is a kakaotalk_room_meetings row with no meeting yet: the
// caller's user ID hash, their KakaoTalk name (sealed) and the terms. A caller
// the service recognizes as no host gets a claim link, /g/claim/<token>: 32
// random bytes, looked up by their SHA-256 and sealed only to post the link
// again, valid 24 hours or until the range has passed. Whoever completes
// Google sign-in from the link first, or taps once on it while signed in,
// becomes the start's host:
//   - the claim locks the start, checks that it is still unclaimed and
//     unexpired and that the account is active, records the account as its
//     host, and records the caller's user ID as the account's claimed identity
//     when no account holds it yet (replacing the account's earlier claimed
//     one); a spent claim never changes (app.keep_spent_claim);
//   - a host who can take requests gets the meeting at once, through
//     group-scheduling's creation, and the room gets one post naming the
//     claimer with the introduction; any other host's start waits, the room is
//     told who claimed it, and the meeting is created by the ready job once
//     setup confirmation makes the host ready (kakaotalk-room-ready.ts);
//   - the start becomes the meeting's room binding (design 1), keeping the
//     claim's hash and account so the claimer can still open the link.
// The lapse sweep deletes starts past their expiry and tells the room once:
// 24 hours or the range's end unclaimed, seven days after the claim or the
// range's end claimed. Starting from a room is the group conversation's
// (task 3.2); createClaimableStart is the one way in until then, used by no
// tool or route. Neither the token nor a user ID hash is ever logged.

export const CLAIM_LINK_HOURS = 24;
export const CLAIMED_START_DAYS = 7;
export const ROOM_LAPSE_JOB = "kakaotalk_room_lapse";
// The zone a start's date range is read in before it has a host: the rooms
// are KakaoTalk groups in Korea. A meeting then uses its host's own zone.
export const ROOM_TIMEZONE = "Asia/Seoul";
const LAPSE_BATCH = 100;

export type RoomMeetingDependencies = {
  readonly db: Database;
  // The canonical origin the links in room posts are built on.
  readonly origin: string;
  readonly tokenKey: TokenKey;
  readonly tokenKeys: readonly TokenKey[];
};

export function roomMeetingDependenciesFromEnvironment(): RoomMeetingDependencies {
  const tokenKey = tokenKeyFromEnvironment();
  return { db: database(), origin: appOriginsFromEnvironment().appOrigin, tokenKey, tokenKeys: [tokenKey] };
}

export function roomMeetingContext(id: string) {
  return `kakaotalk_room_meeting:${id}`;
}

// The claim token has the shared group link's form, so one check serves both.
export const isClaimToken = isGroupToken;

export function claimUrl(origin: string, token: string) {
  return `${origin.replace(/\/+$/, "")}/g/claim/${token}`;
}

type StartRow = {
  readonly id: string;
  readonly group_id: string;
  readonly organizer_hash: string | null;
  readonly organizer_name_ciphertext: string | null;
  readonly sealed_key_id: string | null;
  readonly purpose: string | null;
  readonly duration_minutes: number | null;
  readonly range_start: string | null;
  readonly range_end: string | null;
  readonly participant_limit: number | null;
  readonly host_account_id: string | null;
  readonly claim_hash: string | null;
  readonly claimed_at: Date | null;
  readonly group_meeting_id: string | null;
  readonly expired: boolean;
};

const START_COLUMNS = (q: Queryable) => q`
  id, group_id, organizer_hash, organizer_name_ciphertext, sealed_key_id, purpose, duration_minutes,
  to_char(range_start, 'YYYY-MM-DD') as range_start, to_char(range_end, 'YYYY-MM-DD') as range_end, participant_limit,
  host_account_id, claim_hash, claimed_at, group_meeting_id, coalesce(expires_at <= now(), false) as expired
`;

export type ClaimTerms = {
  readonly purpose: string;
  readonly durationMinutes: number;
  readonly rangeStart: string;
  readonly rangeEnd: string;
};

function termsOf(row: StartRow): ClaimTerms {
  return { durationMinutes: row.duration_minutes!, purpose: row.purpose!, rangeEnd: row.range_end!, rangeStart: row.range_start! };
}

function callerName(keys: readonly TokenKey[], row: StartRow) {
  if (!row.organizer_name_ciphertext || !row.sealed_key_id) return null;
  try {
    return openToken(keys, { ciphertext: row.organizer_name_ciphertext, keyId: row.sealed_key_id }, roomMeetingContext(row.id));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Posting to the room

// Records one fixed line for the group's room, once per key; nothing for a
// group the account left. The relay claims it as it claims a group reply.
async function postRoomLine(tx: Transaction, deps: Pick<RoomMeetingDependencies, "tokenKey" | "tokenKeys">, groupId: string, key: string, text: string) {
  const [group] = await tx<{ room_hash: string; room_ciphertext: string; sealed_key_id: string; left_at: Date | null }[]>`
    select room_hash, room_ciphertext, sealed_key_id, left_at from app.kakaotalk_groups where id = ${groupId}
  `;
  if (!group || group.left_at) return false;
  const roomId = openToken(deps.tokenKeys, { ciphertext: group.room_ciphertext, keyId: group.sealed_key_id }, groupContext(groupId));
  await recordOutbound(tx, {
    channel: "kakaotalk",
    dedupeKey: `${GROUP_ROOM_LINE_PREFIX}${key}`,
    kind: "notice",
    recipient: { address: roomId, spaceId: roomId },
    recipientHash: group.room_hash,
    text,
    tokenKey: deps.tokenKey,
  });
  return true;
}

// ---------------------------------------------------------------------------
// The start

export type ClaimableStart = {
  // The room's kakaotalk_groups row.
  readonly groupId: string;
  // The caller's user ID hash (kakaotalkUserHash) and KakaoTalk name.
  readonly organizerHash: string;
  readonly organizerName: string | null;
  readonly terms: GroupTerms;
};

export type ClaimableStartProblem = "invalid_terms" | "range_reversed" | "range_too_long" | "range_past" | "room_left" | "room_busy";

// Creates the room's start for a caller recognized as no host, with every
// term there, and returns its claim link; the lapse sweep is scheduled for its
// expiry. Nothing is posted: the caller posts the claim line (task 3.2). A
// room that already holds a start or a meeting that is not over gets nothing.
// The caller decides who may start (recognized hosts, the three-start limit,
// open chats and the active relay are the group conversation's checks).
export async function createClaimableStart(
  tx: Transaction,
  deps: Pick<RoomMeetingDependencies, "origin" | "tokenKey">,
  start: ClaimableStart,
): Promise<{ readonly startId: string; readonly claimUrl: string; readonly expiresAt: Date } | { readonly problem: ClaimableStartProblem }> {
  const parsed = groupTermsSchema.safeParse(start.terms);
  // The purpose is posted in the room in the account's voice: it is kept cleaned
  // (roomText), and one that reads as a link starts nothing.
  if (!parsed.success || linkLike(parsed.data.purpose) || !roomText(parsed.data.purpose)) return { problem: "invalid_terms" };
  const terms = { ...parsed.data, purpose: roomText(parsed.data.purpose) };
  const problem = groupTermsProblem(terms, localDate(new Date(), ROOM_TIMEZONE));
  if (problem) return { problem };
  const [group] = await tx`select 1 from app.kakaotalk_groups where id = ${start.groupId} and left_at is null`;
  if (!group) return { problem: "room_left" };

  const id = randomUUID();
  const token = randomBytes(32).toString("base64url");
  const context = roomMeetingContext(id);
  const name = start.organizerName?.trim() ? sealToken(deps.tokenKey, start.organizerName.trim().slice(0, 200), context) : null;
  const claim = sealToken(deps.tokenKey, token, context);
  const [row] = await tx<{ expires_at: Date }[]>`
    insert into app.kakaotalk_room_meetings
      (id, group_id, organizer_hash, organizer_name_ciphertext, sealed_key_id, purpose, duration_minutes, range_start, range_end,
       participant_limit, claim_hash, claim_ciphertext, expires_at)
    values
      (${id}, ${start.groupId}, ${start.organizerHash}, ${name?.ciphertext ?? null}, ${claim.keyId}, ${terms.purpose},
       ${terms.durationMinutes}, ${terms.rangeStart}, ${terms.rangeEnd}, ${terms.participants}, ${hashGroupToken(token)},
       ${claim.ciphertext},
       least(now() + make_interval(hours => ${CLAIM_LINK_HOURS}), (${terms.rangeEnd}::date + 1)::timestamp at time zone ${ROOM_TIMEZONE}))
    on conflict (group_id) where ended_at is null do nothing
    returning expires_at
  `;
  if (!row) return { problem: "room_busy" };
  await publishJob(tx, { dedupeKey: `start:${id}:open`, kind: ROOM_LAPSE_JOB, runAfter: row.expires_at });
  return { claimUrl: claimUrl(deps.origin, token), expiresAt: row.expires_at, startId: id };
}

// Whether a claim link may still be claimed: the sign-in route records its
// return only then.
export async function claimIsLive(db: Queryable, token: string) {
  if (!isClaimToken(token)) return false;
  const [row] = await db`
    select 1 from app.kakaotalk_room_meetings
    where claim_hash = ${hashGroupToken(token)} and claimed_at is null and host_account_id is null and group_meeting_id is null
      and expires_at > now()
  `;
  return row !== undefined;
}

// Whether a sign-in request was started from this token's own claim page: a
// same-origin navigation whose referrer is /g/claim/<token> on this origin. A
// same-origin link anywhere else, such as one shown on /app, starts a sign-in
// that claims nothing; the person sees the page and taps instead.
export function fromClaimPage(request: Request, origin: string, token: string) {
  if (!sameOriginNavigation(request, origin)) return false;
  const referrer = request.headers.get("referer");
  if (!referrer || !URL.canParse(referrer)) return false;
  const url = new URL(referrer);
  return url.origin === origin && url.pathname === `/g/claim/${token}`;
}

// ---------------------------------------------------------------------------
// The meeting

async function hostName(tx: Transaction, hostAccountId: string) {
  const [row] = await tx<{ name: string | null }[]>`
    select coalesce(s.settings ->> 'displayName', a.display_name) as name
    from app.host_accounts a left join app.host_settings s on s.host_account_id = a.id
    where a.id = ${hostAccountId}
  `;
  return row?.name?.trim() || "주최자";
}

// Creates a waiting start's meeting through group-scheduling's creation, which
// refuses a host who cannot take requests, and turns the start into the
// meeting's room binding; the introduction to post. The start is locked.
async function createRoomMeeting(tx: Transaction, deps: Pick<RoomMeetingDependencies, "origin" | "tokenKey">, start: StartRow) {
  const terms = termsOf(start);
  const created = await createGroupMeetingForHost(tx, {
    hostAccountId: start.host_account_id!,
    organizerHash: start.organizer_hash,
    terms: { ...terms, participants: start.participant_limit! },
    tokenKey: deps.tokenKey,
  });
  if ("problem" in created) return created;
  await tx`
    update app.kakaotalk_room_meetings
    set group_meeting_id = ${created.id}, bound_at = now(), expires_at = null, organizer_hash = null,
        organizer_name_ciphertext = null, claim_ciphertext = null, purpose = null, duration_minutes = null,
        range_start = null, range_end = null, participant_limit = null, updated_at = now()
    where id = ${start.id}
  `;
  const origin = deps.origin.replace(/\/+$/, "");
  const introduction = ROOM_LINES.introduction({
    ...terms,
    host: await hostName(tx, start.host_account_id!),
    link: groupUrl(origin, created.token),
    privacyUrl: `${origin}/privacy`,
  });
  return { groupMeetingId: created.id, introduction };
}

// ---------------------------------------------------------------------------
// The claim

export type ClaimOutcome = "claimed" | "mine" | "closed" | "refused";

// Records the caller's user ID as the claiming account's claimed identity when
// no account holds it: a link or an earlier claim of the same ID stays as it
// is (design 3a). An account whose own KakaoTalk user is linked records none:
// its user is known and is someone else, so the claimer is not the caller, and
// the caller gets no standing power over the account. An account holds one
// claimed identity, so its earlier one goes.
async function recordClaimedIdentity(tx: Transaction, userHash: string, hostAccountId: string) {
  const [held] = await tx`select 1 from app.kakaotalk_identities where user_hash = ${userHash}`;
  if (held) return;
  const [linked] = await tx`select 1 from app.kakaotalk_identities where host_account_id = ${hostAccountId} and kind = 'linked'`;
  if (linked) return;
  await tx`delete from app.kakaotalk_identities where host_account_id = ${hostAccountId} and kind = 'claimed'`;
  await tx`
    insert into app.kakaotalk_identities (user_hash, host_account_id, kind) values (${userHash}, ${hostAccountId}, 'claimed')
    on conflict (user_hash) do nothing
  `;
}

// The claim of one start by an account, under the start's row lock: the first
// claim wins, and every later one, a second at the same moment included, finds
// it spent. "mine" for the account that claimed it already, "refused" for an
// account that is not active.
export async function claimRoomStart(deps: RoomMeetingDependencies, token: string, hostAccountId: string): Promise<{ readonly outcome: ClaimOutcome; readonly created?: boolean }> {
  if (!isClaimToken(token)) return { outcome: "closed" };
  return (await deps.db.begin(async (tx) => {
    const [row] = await tx<StartRow[]>`
      select ${START_COLUMNS(tx)} from app.kakaotalk_room_meetings where claim_hash = ${hashGroupToken(token)} for update
    `;
    if (!row) return { outcome: "closed" as const };
    if (row.claimed_at) return { outcome: row.host_account_id === hostAccountId ? ("mine" as const) : ("closed" as const) };
    // A start that already waits for a host (a recognized caller's) has nothing to claim.
    if (row.group_meeting_id || row.host_account_id || row.expired) return { outcome: "closed" as const };

    const [account] = await tx<{ status: string; deleted_at: Date | null; display_name: string | null }[]>`
      select status, deleted_at, display_name from app.host_accounts where id = ${hostAccountId} for no key update
    `;
    if (account?.status !== "active" || account.deleted_at) return { outcome: "refused" as const };

    const [claimed] = await tx<{ expires_at: Date }[]>`
      update app.kakaotalk_room_meetings
      set host_account_id = ${hostAccountId}, claimed_at = now(), claim_ciphertext = null, updated_at = now(),
          expires_at = least(now() + make_interval(days => ${CLAIMED_START_DAYS}), (range_end + 1)::timestamp at time zone ${ROOM_TIMEZONE})
      where id = ${row.id}
      returning expires_at
    `;
    await recordClaimedIdentity(tx, row.organizer_hash!, hostAccountId);

    const caller = callerName(deps.tokenKeys, row);
    const meeting = await createRoomMeeting(tx, deps, { ...row, host_account_id: hostAccountId });
    if ("groupMeetingId" in meeting) {
      await postRoomLine(tx, deps, row.group_id, `${row.id}:claimed`, ROOM_LINES.claimedReady(account.display_name, caller, meeting.introduction));
      return { created: true, outcome: "claimed" as const };
    }
    await postRoomLine(tx, deps, row.group_id, `${row.id}:claimed`, ROOM_LINES.claimed(account.display_name, caller));
    await publishJob(tx, { dedupeKey: `start:${row.id}:claimed`, kind: ROOM_LAPSE_JOB, runAfter: claimed!.expires_at });
    return { created: false, outcome: "claimed" as const };
  })) as { readonly outcome: ClaimOutcome; readonly created?: boolean };
}

// The account's claimed identity as Connected apps shows it (task 2.6), or
// null: when the claim recorded it and, while a start that member called and
// this account claimed still waits, the KakaoTalk name its claim page showed,
// cleaned as there. A start's name is cleared when it becomes its meeting, so
// a claim whose meetings all exist names no one. A linked identity is the
// host's own and is not shown. Removing it is kakaotalk.claimed_identity.remove
// (imessage-links.ts).
export async function readClaimedIdentity(db: Queryable, keys: readonly TokenKey[], hostAccountId: string): Promise<ClaimedKakaotalkIdentity | null> {
  const [identity] = await db<{ user_hash: string; created_at: Date }[]>`
    select user_hash, created_at from app.kakaotalk_identities where host_account_id = ${hostAccountId} and kind = 'claimed'
  `;
  if (!identity) return null;
  const [start] = await db<StartRow[]>`
    select ${START_COLUMNS(db)} from app.kakaotalk_room_meetings
    where host_account_id = ${hostAccountId} and organizer_hash = ${identity.user_hash} and claimed_at is not null and expires_at > now()
    order by claimed_at desc, id desc
    limit 1
  `;
  return { memberName: start ? roomName(callerName(keys, start)) : null, recordedAt: identity.created_at.toISOString() };
}

// ---------------------------------------------------------------------------
// The claim page

export type ClaimViewer = { readonly hostAccountId: string; readonly active: boolean } | null;

export type ClaimView =
  // Unknown, expired or spent, for anyone but the claiming account: no name and no terms.
  | { readonly state: "closed" }
  | { readonly state: "open"; readonly terms: ClaimTerms; readonly callerName: string | null; readonly viewer: "signed_out" | "can_claim" | "cannot_claim" }
  // The claiming account's own views of where its meeting stands.
  | { readonly state: "waiting"; readonly terms: ClaimTerms }
  | { readonly state: "meeting"; readonly purpose: string; readonly meetingState: GroupRow["state"]; readonly link: string | null };

const CLOSED: ClaimView = { state: "closed" };

// What the claim page shows; reading it claims nothing.
export async function readClaimView(db: Queryable, deps: Pick<RoomMeetingDependencies, "origin" | "tokenKeys">, token: string, viewer: ClaimViewer): Promise<ClaimView> {
  if (!isClaimToken(token)) return CLOSED;
  const [row] = await db<StartRow[]>`select ${START_COLUMNS(db)} from app.kakaotalk_room_meetings where claim_hash = ${hashGroupToken(token)}`;
  if (!row) return CLOSED;
  if (row.claimed_at) {
    if (!viewer || viewer.hostAccountId !== row.host_account_id) return CLOSED;
    if (!row.group_meeting_id) return { state: "waiting", terms: termsOf(row) };
    const group = await readGroup(db, row.group_meeting_id);
    if (!group) return CLOSED;
    const link = group.state === "collecting" ? groupUrl(deps.origin, openGroupToken(deps.tokenKeys, group)) : null;
    return { link, meetingState: group.state, purpose: group.purpose, state: "meeting" };
  }
  if (row.group_meeting_id || row.host_account_id || row.expired) return CLOSED;
  return {
    callerName: callerName(deps.tokenKeys, row),
    state: "open",
    terms: termsOf(row),
    viewer: !viewer ? "signed_out" : viewer.active ? "can_claim" : "cannot_claim",
  };
}

export type ClaimRouteDependencies = AppOrigins & {
  readonly auth: SupabaseAuthConfig;
  readonly db: Database;
  readonly tokenKey: TokenKey;
  readonly tokenKeys: readonly TokenKey[];
};

export function claimRouteDependenciesFromEnvironment(): ClaimRouteDependencies {
  const tokenKey = tokenKeyFromEnvironment();
  return { ...appOriginsFromEnvironment(), auth: supabaseAuthConfigFromEnvironment(), db: database(), tokenKey, tokenKeys: [tokenKey] };
}

async function viewerOf(deps: ClaimRouteDependencies, request: Request): Promise<ClaimViewer> {
  const userId = await verifiedUserId(request, deps.auth);
  if (!userId) return null;
  const standing = await readHostStanding(deps.db, userId);
  return standing.hostAccountId ? { active: standing.eligible, hostAccountId: standing.hostAccountId } : null;
}

// The page's view for the browser whose cookies these are.
export async function readClaimPage(token: string, cookie: string, load: () => ClaimRouteDependencies = claimRouteDependenciesFromEnvironment) {
  const deps = load();
  const viewer = await viewerOf(deps, new Request(`${deps.appOrigin}/g/claim`, { headers: { cookie } }));
  return readClaimView(deps.db, { origin: deps.appOrigin, tokenKeys: deps.tokenKeys }, token, viewer);
}

// POST /g/claim/:token/confirm: the signed-in person's one tap on the page,
// from this origin only. It claims for the session's account and returns to
// the page, which shows the outcome.
export function createClaimConfirmHandler(load: () => ClaimRouteDependencies = claimRouteDependenciesFromEnvironment) {
  return async (request: Request, token: string) => {
    const deps = load();
    const origin = requestAppOrigin(request, deps);
    if (!origin) return unknownHost();
    const refused = crossSiteRefusal(request, deps, { json: false });
    if (refused) return refused;
    if (!isClaimToken(token)) return new Response(null, { headers: { "cache-control": "private, no-store" }, status: 404 });
    const viewer = await viewerOf(deps, request);
    if (viewer) await claimRoomStart({ db: deps.db, origin: deps.appOrigin, tokenKey: deps.tokenKey, tokenKeys: deps.tokenKeys }, token, viewer.hostAccountId);
    return new Response(null, { headers: { "cache-control": "private, no-store", location: `${origin}/g/claim/${token}` }, status: 303 });
  };
}

// ---------------------------------------------------------------------------
// Jobs

// kakaotalk_room_ready: the host's waiting starts become meetings, each with
// its introduction, when the host can take requests now; otherwise they wait.
export function createRoomReadyHandler(load: () => RoomMeetingDependencies = roomMeetingDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const hostAccountId = typeof job.payload.hostAccountId === "string" ? job.payload.hostAccountId : null;
    if (!hostAccountId) return { created: 0 };
    const deps = load();
    const starts = await tx<StartRow[]>`
      select ${START_COLUMNS(tx)} from app.kakaotalk_room_meetings
      where host_account_id = ${hostAccountId} and group_meeting_id is null and expires_at > now()
      order by created_at, id
      for update
    `;
    let created = 0;
    for (const start of starts) {
      const meeting = await createRoomMeeting(tx, deps, start);
      if (!("groupMeetingId" in meeting)) continue;
      await postRoomLine(tx, deps, start.group_id, `${start.id}:introduction`, meeting.introduction);
      created += 1;
    }
    return { created };
  };
}

// kakaotalk_room_lapse, scheduled at each start's expiry: every start past its
// expiry is deleted, and the room is told once when it had a claim link or a
// host. A start that became a meeting never lapses.
export function createRoomLapseHandler(load: () => RoomMeetingDependencies = roomMeetingDependenciesFromEnvironment): JobHandler {
  return async (tx) => {
    const deps = load();
    const due = await tx<StartRow[]>`
      select ${START_COLUMNS(tx)} from app.kakaotalk_room_meetings
      where group_meeting_id is null and expires_at <= now()
      order by expires_at, id
      limit ${LAPSE_BATCH}
      for update skip locked
    `;
    for (const start of due) {
      const line = !start.purpose
        ? null
        : start.host_account_id
          ? ROOM_LINES.lapsedWaiting(start.purpose)
          : start.claim_hash
            ? ROOM_LINES.lapsedUnclaimed(start.purpose)
            : null;
      if (line) await postRoomLine(tx, deps, start.group_id, `${start.id}:lapsed`, line);
      await tx`delete from app.kakaotalk_room_meetings where id = ${start.id}`;
    }
    return { lapsed: due.length };
  };
}
