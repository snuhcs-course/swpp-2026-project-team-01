import { randomBytes, randomUUID } from "node:crypto";
import type { ClaimedKakaotalkIdentity } from "../contracts/imessage";
import { addDays, localDate } from "../contracts/timezone";
import { hostConversationLanguage } from "./channel-language";
import { cleanPlace, cleanPurpose, ROOM_HOST_NOTICES, ROOM_LINES, type RoomIntroduction, roomName } from "./channel-texts";
import { type Database, database, type Queryable, type Transaction } from "./database";
import { CHOICE_IN_FLIGHT_MS, optionLine, postRoomOptions, showMoreOptions } from "./group-close";
import {
  closeGroup,
  createGroupMeetingForHost,
  createGroupMeetingWithNoHost,
  doneCount,
  type GroupRow,
  type GroupTerms,
  groupTermsProblem,
  groupTermsSchema,
  groupTimezone,
  groupUrl,
  hashGroupToken,
  HOSTLESS_TIMEZONE,
  isGroupToken,
  MAX_GROUP_PARTICIPANTS,
  openGroupToken,
  readGroup,
} from "./group-meetings";
import { OPTIONS_SHOWN } from "./group-options";
import { readHostStanding } from "./host-eligibility";
import { hostAcceptsRequests } from "./request-guard";
import { type JobHandler, publishJob } from "./jobs";
import { queueKakaoTalkLeave } from "./kakaotalk-outbox";
import { callKept, dropGroupContext, withdrawPendingCalls } from "./kakaotalk-groups";
import {
  answeredAlready,
  answeredLogId,
  lockRoom,
  noticeRoomHost,
  postRoomLine,
  roomBudgetLeft,
  roomIdOf,
  roomMeetingContext,
  roomOrganizerName,
} from "./kakaotalk-room-posts";
import type { CallTerms } from "./kakaotalk-room-terms";
import { closeRequest } from "./request-lifecycle";
import { requestRef } from "./request-ref";
import { type AppOrigins, appOriginsFromEnvironment, crossSiteRefusal, requestAppOrigin, sameOriginNavigation, unknownHost } from "./same-origin";
import { type SupabaseAuthConfig, supabaseAuthConfigFromEnvironment, verifiedUserId } from "./supabase-auth";
import { openToken, sealToken, type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";
import { captureServerEvent } from "./product-analytics";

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
//     claim's hash and account so the claimer can still open the link, and
//     the caller's sealed name for the room's lines (design 27).
// The lapse sweep deletes starts past their expiry and tells the room once:
// 24 hours or the range's end unclaimed, seven days after the claim or the
// range's end claimed. Since the owner's decision of 2026-11-30 (design 12) a
// call never makes a start: it opens the meeting at once, on a recognized
// host's account or with no host (startFromCall). The starts and claim links
// here are the ones posted before then, which work until they lapse or a new
// call replaces them; createClaimableStart makes one directly, for tests. The room's fixed commands
// act on its start or binding here too (task 3.1). Neither the token nor a
// user ID hash is ever logged.

export const CLAIM_LINK_HOURS = 24;
export const CLAIMED_START_DAYS = 7;
export const ROOM_LAPSE_JOB = "kakaotalk_room_lapse";
// The zone a start's date range is read in
// before it has a host: the rooms are KakaoTalk groups in Korea. A meeting
// with a host then uses its host's own zone, one with no host this one.
export const ROOM_TIMEZONE = HOSTLESS_TIMEZONE;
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

export { roomMeetingContext };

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
  readonly detached: boolean;
};

const START_COLUMNS = (q: Queryable) => q`
  id, group_id, organizer_hash, organizer_name_ciphertext, sealed_key_id, purpose, duration_minutes,
  to_char(range_start, 'YYYY-MM-DD') as range_start, to_char(range_end, 'YYYY-MM-DD') as range_end, participant_limit,
  host_account_id, claim_hash, claimed_at, group_meeting_id, coalesce(expires_at <= now(), false) as expired,
  detached_at is not null as detached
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
  // The purpose is posted in the room in the account's voice: it is kept
  // cleaned (cleanPurpose), and one that reads as a link or holds a long run of
  // digits starts nothing.
  const purpose = parsed.success ? cleanPurpose(parsed.data.purpose) : null;
  if (!parsed.success || !purpose) return { problem: "invalid_terms" };
  const terms = { ...parsed.data, purpose };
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

async function hostName(tx: Queryable, hostAccountId: string) {
  const [row] = await tx<{ name: string | null }[]>`
    select coalesce(s.settings ->> 'displayName', a.display_name) as name
    from app.host_accounts a left join app.host_settings s on s.host_account_id = a.id
    where a.id = ${hostAccountId}
  `;
  return row?.name?.trim() || "주최자";
}

// Creates a waiting start's meeting through group-scheduling's creation, which
// refuses a host who cannot take requests, and turns the start into the
// meeting's room binding; the introduction to post. The start is locked. The
// binding keeps the caller's sealed KakaoTalk name, which the room's lines
// name the organizer by (design 27).
async function createRoomMeeting(tx: Transaction, deps: Pick<RoomMeetingDependencies, "origin" | "tokenKey" | "tokenKeys">, start: StartRow) {
  const terms = termsOf(start);
  const caller = callerName(deps.tokenKeys, start);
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
        claim_ciphertext = null, purpose = null, duration_minutes = null,
        range_start = null, range_end = null, participant_limit = null, updated_at = now()
    where id = ${start.id}
  `;
  const origin = deps.origin.replace(/\/+$/, "");
  const link = groupUrl(origin, created.token);
  const introduction = ROOM_LINES.introduction({
    ...terms,
    caller,
    host: await hostName(tx, start.host_account_id!),
    link,
    participants: start.participant_limit!,
  });
  // The host is told once, at creation, in their linked conversation, where
  // group-scheduling's tools then work as for any group meeting.
  const language = await hostConversationLanguage(tx, start.host_account_id!);
  await noticeRoomHost(tx, deps, start.host_account_id!, `${start.id}:created`, ROOM_HOST_NOTICES[language].created(terms.purpose, requestRef(created.id), link));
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
// claimed identity, so its earlier one goes. Only the caller's own
// confirmation in the room records it (confirmClaimFromRoom): a claim alone
// makes its account the host of that one start and records nothing. Whether
// it was recorded.
async function recordClaimedIdentity(tx: Transaction, userHash: string, hostAccountId: string) {
  const [held] = await tx`select 1 from app.kakaotalk_identities where user_hash = ${userHash}`;
  if (held) return false;
  const [linked] = await tx`select 1 from app.kakaotalk_identities where host_account_id = ${hostAccountId} and kind = 'linked'`;
  if (linked) return false;
  await tx`delete from app.kakaotalk_identities where host_account_id = ${hostAccountId} and kind = 'claimed'`;
  const inserted = await tx`
    insert into app.kakaotalk_identities (user_hash, host_account_id, kind) values (${userHash}, ${hostAccountId}, 'claimed')
    on conflict (user_hash) do nothing
  `;
  return inserted.count > 0;
}

// The claim of one start by an account, under the start's row lock: the first
// claim wins, and every later one, a second at the same moment included, finds
// it spent. "mine" for the account that claimed it already, "refused" for an
// account that is not active.
export async function claimRoomStart(deps: RoomMeetingDependencies, token: string, hostAccountId: string): Promise<{ readonly outcome: ClaimOutcome; readonly created?: boolean }> {
  const result = await claimStart(deps, token, hostAccountId);
  // Once the claim has committed: its outcome, attributed to the claiming host.
  captureServerEvent({ event: "room_claim_confirmed", properties: { outcome: result.outcome }, subject: { hostAccountId, kind: "host" } });
  return result;
}

async function claimStart(deps: RoomMeetingDependencies, token: string, hostAccountId: string): Promise<{ readonly outcome: ClaimOutcome; readonly created?: boolean }> {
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
    // A claim records no claimed identity: the caller confirms in the room
    // ('Thyme 맞아') that the claiming account is theirs (confirmClaimFromRoom).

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
// null: when the caller's confirmation in the room recorded it and, while a start that member called and
// this account claimed still waits, the KakaoTalk name its claim page showed,
// cleaned as there. A start's user ID hash is cleared when it becomes its
// meeting (its name stays on the binding only for the room's lines, design
// 27), so a claim whose meetings all exist names no one. A linked identity is the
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
    for (const start of due) await lapseStart(tx, deps, start);
    return { lapsed: due.length };
  };
}

// Deletes a start past its expiry and tells the room once when it had a claim
// link or a host; a start that still missed terms lapses silently.
async function lapseStart(tx: Transaction, deps: Pick<RoomMeetingDependencies, "tokenKey" | "tokenKeys">, start: StartRow) {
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

// ---------------------------------------------------------------------------
// Starting from a call (task 3.2; design 3 and 12)
//
// The group conversation's start_group_meeting (kakaotalk-room-tools.ts) calls
// startFromCall with the call's sender from the relay event and the terms read
// again from the calling message alone. The service, not the model, decides
// what happens, under the caller's lock and then the room's, and posts exactly
// one fixed line for the call's input, which replaces the model's reply. Since
// the owner's decision of 2026-11-30 (design 12) a call that asks always
// starts the meeting at once, with no question back and no claim link:
//   - a room that already holds a meeting gets its state again (the link of a
//     bound one, its options, or that it is being booked) and nothing new; the
//     organizer's call re-attaches a detached meeting, and the organizer's
//     call with other terms replaces a bound meeting nobody has answered;
//   - a start from before (a claim link, a waiting start, a start missing
//     terms) is replaced by the call, and a host it waited for is told;
//   - a caller may organize any number of live meetings (the owner's decision
//     of 2026-12-04, design 16); only the starts in 24 hours are bounded;
//   - every term the call leaves out takes its default, and the introduction
//     says which terms it used;
//   - a caller recognized as a host who can take requests gets the meeting on
//     their account; a suspended one gets a neutral line; anyone else gets a
//     meeting with no host.

// The most meetings one organizer starts in 24 hours, cancelled and replaced
// ones included (design 13), so calls cannot churn out new links.
export const ORGANIZER_DAILY_STARTS = 5;
// The furthest a room meeting may start, in days from today (design 12).
export const ROOM_HORIZON_DAYS = 60;
// How long a meeting with no host nobody has answered holds its room against
// another member's call (design 12).
export const TAKEOVER_HOURS = 24;
// The job that ends a meeting with no host whose range passed unbooked.
export const ROOM_HOSTLESS_END_JOB = "kakaotalk_room_hostless_end";
// The defaults of a term the call leaves out (design 12).
// The dates have none (design 15): a call that gives no dates is asked for them.
export const DEFAULT_DURATION_MINUTES = 60;
export const DEFAULT_PURPOSE = "모임";

export type RoomCall = {
  readonly groupId: string;
  // The caller's user ID hash (kakaotalkUserHash of the relay event's
  // senderUserId) and their KakaoTalk name.
  readonly organizerHash: string;
  readonly organizerName: string | null;
  // The call's conversation input, whose reply the line posted for it
  // replaces; null for a call that starts a meeting before the model (design
  // 13), which has no turn.
  readonly inputId: string | null;
  // The receipt of the calling message, which every line posted for it answers.
  readonly receiptId: string;
  // Whether the calling message itself asks to schedule; one that only gives
  // terms can change its organizer's own open meeting (kakaotalk-room-terms.ts).
  // A call that starts before the model always asks.
  readonly asks: boolean;
  // The terms the calling message itself states: the only ones that can change
  // or replace a meeting (design 13).
  readonly stated: CallTerms;
  // The terms a new meeting takes: the stated ones, and for a call that starts
  // before the model those read from the room's kept context for the terms it
  // left out (design 13). The defaults fill the rest, the dates excepted.
  readonly terms: CallTerms;
  // The calling message could not be read (design 15): with no dates, the
  // room is told that nothing started, not asked for dates it may have given.
  readonly unread?: boolean;
};

export type StartOutcome =
  | "created"
  | "replaced"
  | "terms_locked"
  | "bound"
  | "detached"
  | "reattached"
  | "too_far"
  | "cannot_start"
  | "invalid_terms"
  | "open_chat"
  | "room_left"
  | "answered"
  | "not_asked"
  | "withdrawn"
  | "starts_today"
  // A new meeting whose call gives no dates that can be searched: the room is
  // asked for them, and nothing starts (design 15).
  | "no_dates"
  // The same for a calling message that could not be read: the room is told
  // that nothing started.
  | "unread";

const atBounds = (count: number) => Math.min(MAX_GROUP_PARTICIPANTS, Math.max(1, count));

// The number of people by default (design 12): the room's last known count
// less the account, and less the organizer too when the meeting has a host,
// whose own calendars count; held to a meeting's bounds, and the most a
// meeting takes when no count is known.
export function defaultParticipants(memberCount: number | null, hosted: boolean) {
  return memberCount === null ? MAX_GROUP_PARTICIPANTS : atBounds(memberCount - (hosted ? 2 : 1));
}

// A number the call gives counts the people besides the writer
// (kakaotalk-room-terms.ts): a meeting with no host takes the writer too.
export function givenParticipants(others: number, hosted: boolean) {
  return atBounds(hosted ? others : others + 1);
}

// The meetings an organizer started in the last 24 hours, whatever became of them.
async function startsToday(q: Queryable, organizerHash: string) {
  const [row] = await q<{ count: number }[]>`
    select count(*)::int as count from app.group_meetings where organizer_hash = ${organizerHash} and created_at > now() - interval '24 hours'
  `;
  return row?.count ?? 0;
}

// Whether the account is leaving the room: a leave asked by /kickout is still open.
async function leavingRoom(q: Queryable, roomHash: string) {
  const [row] = await q`
    select 1 from app.imessage_outbox where recipient_hash = ${roomHash} and kind = 'leave_room' and state in ('waiting', 'queued', 'dispatching') limit 1
  `;
  return row !== undefined;
}

async function lockOrganizer(tx: Transaction, organizerHash: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`app.kakaotalk_room_organizer:${organizerHash}`}, 0))`;
}

// The room's start or binding that is not over.
export async function roomRowOf(q: Queryable, groupId: string) {
  const [row] = await q<StartRow[]>`
    select ${START_COLUMNS(q)} from app.kakaotalk_room_meetings where group_id = ${groupId} and ended_at is null
  `;
  return row ?? null;
}

// The same, locked.
export async function lockRoomRow(tx: Transaction, groupId: string) {
  const [row] = await tx<StartRow[]>`
    select ${START_COLUMNS(tx)} from app.kakaotalk_room_meetings where group_id = ${groupId} and ended_at is null for update
  `;
  return row ?? null;
}

// The organizer of a start or a binding: a binding's moved to its meeting.
export async function organizerOf(q: Queryable, row: Pick<StartRow, "organizer_hash" | "group_meeting_id">) {
  if (!row.group_meeting_id) return row.organizer_hash;
  const [meeting] = await q<{ organizer_hash: string | null }[]>`select organizer_hash from app.group_meetings where id = ${row.group_meeting_id}`;
  return meeting?.organizer_hash ?? null;
}

// The room's link line for a collecting meeting: naming its host, or none.
async function meetingLinkLine(tx: Queryable, deps: Pick<RoomMeetingDependencies, "origin" | "tokenKeys">, group: GroupRow) {
  const link = groupUrl(deps.origin, openGroupToken(deps.tokenKeys, group));
  return group.host_account_id === null
    ? ROOM_LINES.meetingLinkNoHost(group.purpose, link)
    : ROOM_LINES.meetingLink(await hostName(tx, group.host_account_id), group.purpose, link);
}

// What a bound meeting tells a call again: its link while it collects, the
// options shown so far once it closed, or that a choice is being booked. A
// repost carries no new result, so it counts toward the room's limited lines.
async function postMeetingState(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string, inputId: string | null, answers: string | null = null) {
  const group = row.group_meeting_id ? await readGroup(tx, row.group_meeting_id) : null;
  if (!group) return false;
  if (group.state === "collecting") {
    return postRoomLine(tx, deps, row.group_id, key, await meetingLinkLine(tx, deps, group), { answers, inputId, limited: true });
  }
  if (group.state === "closed") {
    return postRoomOptions(tx, deps, group, 1, Math.max(group.notice_shown, OPTIONS_SHOWN), { answers, inputId, key, limited: true });
  }
  return postRoomLine(tx, deps, row.group_id, key, ROOM_LINES.bookingPending(), { answers, inputId, limited: true });
}

// The organizer re-attaches a detached meeting: the room is bound again and
// gets its link, or the options that came in meanwhile (design 8). answers is
// the receipt of the organizer's message, when no call's input names it.
// Nothing re-attaches in a room the account is leaving (design 13): the binding
// would outlive the room (issue #706). A room already left takes no call at all,
// and its leave detached the binding. Whether it re-attached.
export async function reattachRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string, inputId: string | null, answers: string | null = null) {
  const [room] = await tx<{ room_hash: string }[]>`select room_hash from app.kakaotalk_groups where id = ${row.group_id}`;
  if (!room || (await leavingRoom(tx, room.room_hash))) return false;
  await tx`update app.kakaotalk_room_meetings set detached_at = null, updated_at = now() where id = ${row.id}`;
  await postMeetingState(tx, deps, row, `${row.id}:reattached:${key}`, inputId, answers);
  return true;
}

// Whether a binding's meeting's range has passed while it was not booked or
// being booked: such a binding holds its room no longer.
async function bindingIsStale(q: Queryable, row: StartRow) {
  if (!row.group_meeting_id) return false;
  const group = await readGroup(q, row.group_meeting_id);
  if (!group || (group.state !== "collecting" && group.state !== "closed")) return false;
  return group.range_end < localDate(new Date(), groupTimezone(group.timezone));
}

// A stale binding ends, so a later call in the room, one re-invited after
// /kickout included, is not blocked by it for good. The meeting itself is
// left as it is.
async function endStaleBinding(tx: Transaction, row: StartRow) {
  if (!(await bindingIsStale(tx, row))) return false;
  await tx`update app.kakaotalk_room_meetings set ended_at = now(), organizer_name_ciphertext = null, updated_at = now() where id = ${row.id}`;
  return true;
}

// Whether the room's row holds a live meeting, bound or detached (design 13):
// not when there is no row, when it is a start from before meetings with no
// host, which a call replaces, or when its binding is stale. A call in a room
// with no live meeting starts one before the model.
export async function holdsLiveMeeting(q: Queryable, row: StartRow | null) {
  return row !== null && row.group_meeting_id !== null && !(await bindingIsStale(q, row));
}

// A start from before meetings with no host (design 12) gives way to a call
// that asks: it is deleted, so its claim link, if any, shows that it is no
// longer open, and a host it waited for (a claimer setting up, or a
// recognized host who was not ready) is told it will not start.
async function replaceStart(tx: Transaction, deps: RoomMeetingDependencies, start: StartRow) {
  await tx`delete from app.kakaotalk_room_meetings where id = ${start.id}`;
  if (!start.host_account_id) return;
  const language = await hostConversationLanguage(tx, start.host_account_id);
  await noticeRoomHost(tx, deps, start.host_account_id, `${start.id}:replaced`, ROOM_HOST_NOTICES[language].startReplaced(start.purpose ?? DEFAULT_PURPOSE));
}

type MeetingTerms = {
  readonly purpose: string;
  readonly durationMinutes: number;
  readonly rangeStart: string;
  readonly rangeEnd: string;
  readonly participants: number;
  // Where the members will meet, when a call named it (design 24).
  readonly place: string | null;
};

// A purpose the call states: cleaned, and none when it is only a word for a
// meeting, which the extraction may give for "모임 시간 잡아줘".
const GENERIC_PURPOSES = new Set(["모임", "일정", "시간", "약속", "미팅", "만남", "meeting", "meetup"]);
const purposeKey = (purpose: string) => purpose.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function statedPurpose(purpose: string | null) {
  const cleaned = purpose ? cleanPurpose(purpose) : null;
  return cleaned && !GENERIC_PURPOSES.has(purposeKey(cleaned)) ? cleaned : null;
}

// Whether two purposes are the same one, reworded: one key holds the other
// ("스터디" and "스터디 모임"), so the extraction's wording alone replaces
// nothing.
export function samePurpose(a: string, b: string) {
  const left = purposeKey(a);
  const right = purposeKey(b);
  return left === right || (left.length > 0 && right.length > 0 && (left.includes(right) || right.includes(left)));
}

// The terms of a call: what it gives over the base (the defaults, or the
// meeting it replaces). A range that cannot be searched is not used: the
// base's is, and the introduction says which. "invalid" for a purpose that
// reads as a link or holds a phone or account number, and "too_far" for
// dates that start more than ROOM_HORIZON_DAYS ahead, which start nothing.
function callTerms(given: CallTerms, base: MeetingTerms, hosted: boolean): MeetingTerms | "invalid" | "too_far" {
  if (given.purpose && !cleanPurpose(given.purpose)) return "invalid";
  const range = given.rangeStart && given.rangeEnd ? { rangeEnd: given.rangeEnd, rangeStart: given.rangeStart } : null;
  const today = localDate(new Date(), ROOM_TIMEZONE);
  if (range && range.rangeStart > addDays(today, ROOM_HORIZON_DAYS)) return "too_far";
  const usable = range && !groupTermsProblem(range, today) ? range : null;
  return {
    durationMinutes: given.durationMinutes ?? base.durationMinutes,
    participants: given.participants === null ? base.participants : givenParticipants(given.participants, hosted),
    // A place that reads as a link or a number is dropped, not refused, and
    // a hosted meeting keeps none: its host's places decide (design 24).
    place: hosted ? null : (cleanPlace(given.place) ?? base.place),
    purpose: statedPurpose(given.purpose) ?? base.purpose,
    rangeEnd: usable?.rangeEnd ?? base.rangeEnd,
    rangeStart: usable?.rangeStart ?? base.rangeStart,
  };
}

// The terms of a new meeting (design 15): the dates are the call's own, or
// those read from the room for it, and have no default. "no_dates" for a call
// that gives none, or only dates that cannot be searched; the rest is
// callTerms over the defaults.
function freshTerms(given: CallTerms, defaults: Omit<MeetingTerms, "rangeStart" | "rangeEnd" | "place">, hosted: boolean): MeetingTerms | "invalid" | "too_far" | "no_dates" {
  if (given.purpose && !cleanPurpose(given.purpose)) return "invalid";
  if (!given.rangeStart || !given.rangeEnd) return "no_dates";
  const range = { rangeEnd: given.rangeEnd, rangeStart: given.rangeStart };
  const today = localDate(new Date(), ROOM_TIMEZONE);
  if (range.rangeStart > addDays(today, ROOM_HORIZON_DAYS)) return "too_far";
  if (groupTermsProblem(range, today)) return "no_dates";
  return callTerms(given, { ...defaults, ...range, place: null }, hosted);
}

const sameTerms = (a: MeetingTerms, b: MeetingTerms) =>
  samePurpose(a.purpose, b.purpose) &&
  a.durationMinutes === b.durationMinutes &&
  a.rangeStart === b.rangeStart &&
  a.rangeEnd === b.rangeEnd &&
  a.participants === b.participants &&
  a.place === b.place;

// The number of people of a meeting replaced by one whose host question came
// out the other way: a host does not answer on the link, a meeting with no
// host's organizer does.
const convertedParticipants = (participants: number, from: boolean, to: boolean) => (from === to ? participants : atBounds(participants + (to ? -1 : 1)));

// The account the caller's meeting is created on: a recognized host who can
// take requests, or null for a meeting with no host; "suspended" for a
// recognized host whose account is not active, who starts nothing.
async function hostForCaller(tx: Transaction, organizerHash: string): Promise<string | null | "suspended"> {
  const [identity] = await tx<{ host_account_id: string; active: boolean }[]>`
    select i.host_account_id, (a.status = 'active' and a.deleted_at is null) as active
    from app.kakaotalk_identities i join app.host_accounts a on a.id = i.host_account_id
    where i.user_hash = ${organizerHash}
  `;
  if (!identity) return null;
  if (!identity.active) return "suspended";
  return (await hostAcceptsRequests(tx, identity.host_account_id)) ? identity.host_account_id : null;
}

// Whether group-scheduling's creation would take these terms for the host:
// a range not yet past in the host's own zone. A host whose creation would
// refuse them gets a meeting with no host instead.
async function hostTakesTerms(tx: Transaction, hostAccountId: string, terms: MeetingTerms) {
  const [settings] = await tx<{ timezone: string | null }[]>`
    select settings ->> 'timezone' as timezone from app.host_settings where host_account_id = ${hostAccountId}
  `;
  return groupTermsProblem(terms, localDate(new Date(), groupTimezone(settings?.timezone))) === null;
}

// The first local midnight after a range's last day in the rooms' zone: when
// a meeting with no host that was not booked ends (ROOM_HOSTLESS_END_JOB).
async function rangeEndsAt(tx: Transaction, rangeEnd: string) {
  const [row] = await tx<{ at: Date }[]>`select ((${rangeEnd}::date + 1)::timestamp at time zone ${ROOM_TIMEZONE}) as at`;
  return row!.at;
}

// A call's meeting, created at once and bound to the room (design 12): on the
// host's account through group-scheduling's creation, or with no host. Its
// introduction, and the host's notice; a meeting with no host also gets the
// job that ends it when its range has passed unbooked.
async function openRoomMeeting(
  tx: Transaction,
  deps: RoomMeetingDependencies,
  call: Pick<RoomCall, "groupId" | "organizerHash" | "organizerName">,
  host: string | null,
  terms: MeetingTerms,
) {
  const created = host
    ? await createGroupMeetingForHost(tx, { hostAccountId: host, organizerHash: call.organizerHash, place: terms.place, terms, tokenKey: deps.tokenKey })
    : await createGroupMeetingWithNoHost(tx, { organizerHash: call.organizerHash, place: terms.place, terms, tokenKey: deps.tokenKey });
  // Every refusal was checked before anything was ended: a refusal here is a bug, and rolls the call back.
  if ("problem" in created) throw new Error(`room meeting creation refused: ${created.problem}`);
  // The binding holds the caller's KakaoTalk name, sealed to it, which the
  // room's lines name the organizer by (design 27): a takeover's new binding
  // names its own caller.
  const id = randomUUID();
  const name = call.organizerName?.trim() ? sealToken(deps.tokenKey, call.organizerName.trim().slice(0, 200), roomMeetingContext(id)) : null;
  const [binding] = await tx<{ id: string }[]>`
    insert into app.kakaotalk_room_meetings (id, group_id, group_meeting_id, bound_at, host_account_id, organizer_name_ciphertext, sealed_key_id)
    values (${id}, ${call.groupId}, ${created.id}, now(), ${host}, ${name?.ciphertext ?? null}, ${name?.keyId ?? null})
    returning id
  `;
  const origin = deps.origin.replace(/\/+$/, "");
  const link = groupUrl(origin, created.token);
  // The introduction's terms: posted as the introduction, or as a replacement's.
  const introduction: RoomIntroduction = { ...terms, caller: call.organizerName, host: host ? await hostName(tx, host) : null, link };
  if (host) {
    const language = await hostConversationLanguage(tx, host);
    await noticeRoomHost(tx, deps, host, `${binding!.id}:created`, ROOM_HOST_NOTICES[language].created(terms.purpose, requestRef(created.id), link));
  } else {
    await publishJob(tx, { dedupeKey: `meeting:${created.id}`, kind: ROOM_HOSTLESS_END_JOB, payload: { groupMeetingId: created.id }, runAfter: await rangeEndsAt(tx, terms.rangeEnd) });
  }
  return { bindingId: binding!.id, groupMeetingId: created.id, introduction };
}

// Ends a bound meeting nobody has answered, for the call that replaces it
// (design 12): it is cancelled as the organizer's 취소 cancels one, with no
// line and no claimed identity removed, and a host it had is told. The caller
// holds the room row and the meeting.
async function endForReplacement(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, group: GroupRow) {
  await closeMeetingRows(tx, row, group);
  if (group.host_account_id === null) return;
  const language = await hostConversationLanguage(tx, group.host_account_id);
  await noticeRoomHost(tx, deps, group.host_account_id, `${row.id}:replaced`, ROOM_HOST_NOTICES[language].replaced(group.purpose, requestRef(group.id)));
}

// What a call does to the room's bound or detached meeting, decided before
// anything is written.
type Plan =
  | { readonly kind: "fresh"; readonly oldStart: StartRow | null }
  // The organizer's own unanswered meeting with other terms, or (takeover)
  // anyone's call to a meeting with no host nobody answered in a day.
  | { readonly kind: "replace"; readonly row: StartRow; readonly group: GroupRow; readonly takeover: boolean };

// A call's start (design 12 and 13), in its own transaction or, for a call
// that starts before the model, in its job's (within), so the start and the
// call's consumed facts commit together.
export async function startFromCall(
  deps: RoomMeetingDependencies,
  call: RoomCall,
  within?: Transaction,
): Promise<{ readonly outcome: StartOutcome; readonly groupMeetingId?: string }> {
  // A call's lines are keyed by its input, or by its receipt when it has none.
  const key = call.inputId ?? call.receiptId;
  const answering = { answers: call.receiptId, inputId: call.inputId };
  const run = async (tx: Transaction) => {
    // A line that answers the call and carries no new result: limited.
    const refuse = (kind: string, text: string) => postRoomLine(tx, deps, call.groupId, `${kind}:${key}`, text, { ...answering, limited: true });
    const hint = async (outcome: "not_asked" | "invalid_terms") => {
      await refuse("hint", ROOM_LINES.startHint());
      return { outcome };
    };
    // The caller first, then the room's group row, then its start or binding,
    // then its meeting: a caller's starts in 24 hours hold across rooms, one
    // meeting per room across callers, and one fixed line per call.
    await lockOrganizer(tx, call.organizerHash);
    const room = await lockRoom(tx, call.groupId);
    if (!room) return { outcome: "room_left" as const };
    // Nothing starts in an open chat, or in a room the relay has not said is not one (design 10).
    if (room.open_chat !== false) return { outcome: "open_chat" as const };
    // A stop, a /kickout or the caller's 취소 since the call withdrew it, and
    // nothing starts in a room the account is leaving (design 13).
    if (!(await callKept(tx, call.receiptId))) return { outcome: "withdrawn" as const };
    if (await leavingRoom(tx, room.room_hash)) return { outcome: "room_left" as const };
    if (call.inputId && (await answeredAlready(tx, call.groupId, call.inputId))) return { outcome: "answered" as const };

    let existing: StartRow | null = await lockRoomRow(tx, call.groupId);
    if (existing && (await endStaleBinding(tx, existing))) existing = null;

    // Phase 1: what the call would do, with nothing written but its refusals.
    let plan: Plan;
    if (existing?.group_meeting_id) {
      const mine = (await organizerOf(tx, existing)) === call.organizerHash;
      const group = await readGroup(tx, existing.group_meeting_id, { lock: true });
      if (!group) return hint("not_asked");
      const unanswered = group.state === "collecting" && (await doneCount(tx, group.id)) === 0;
      // A meeting with no host nobody has answered in a day holds its room no
      // longer: anyone's call that asks replaces it (design 12).
      const takeover =
        !mine && call.asks && unanswered && group.host_account_id === null && Date.now() - group.created_at.getTime() >= TAKEOVER_HOURS * 3_600_000;
      if (takeover) {
        plan = { group, kind: "replace", row: existing, takeover: true };
      } else {
        // A message that only gives terms acts only on its organizer's own bound meeting.
        if (!call.asks && !(mine && !existing.detached)) return hint("not_asked");
        if (existing.detached) {
          if (!mine) {
            await refuse(`${existing.id}:detached`, ROOM_LINES.detachedMeeting(group.purpose, await roomOrganizerName(tx, deps, existing.id)));
            return { outcome: "detached" as const };
          }
          if (!(await reattachRoom(tx, deps, existing, key, call.inputId, call.receiptId))) return { outcome: "room_left" as const };
          return { groupMeetingId: group.id, outcome: "reattached" as const };
        }
        const current: MeetingTerms = {
          durationMinutes: group.duration_minutes,
          participants: group.participant_limit,
          place: group.place,
          purpose: group.purpose,
          rangeEnd: group.range_end,
          rangeStart: group.range_start,
        };
        // Only the terms the calling message states can change it (design 13).
        const asked = mine && group.state === "collecting" ? callTerms(call.stated, current, group.host_account_id !== null) : null;
        if (asked === "invalid") return hint("invalid_terms");
        if (asked === "too_far") {
          await refuse("far", ROOM_LINES.tooFarAhead(ROOM_HORIZON_DAYS));
          return { outcome: "too_far" as const };
        }
        const changes = asked !== null && !sameTerms(asked, current);
        // The organizer changes the terms only before anyone answers.
        if (changes && !unanswered) {
          await refuse(`${existing.id}:locked`, ROOM_LINES.termsLocked(group.purpose));
          return { groupMeetingId: group.id, outcome: "terms_locked" as const };
        }
        if (!changes) {
          if (!call.asks) return hint("not_asked");
          await postMeetingState(tx, deps, existing, `${existing.id}:bound:${key}`, call.inputId, call.receiptId);
          return { groupMeetingId: group.id, outcome: "bound" as const };
        }
        plan = { group, kind: "replace", row: existing, takeover: false };
      }
    } else {
      if (!call.asks) return hint("not_asked");
      plan = { kind: "fresh", oldStart: existing };
    }

    // A replacement's line counts toward the room's limited lines: with none
    // left, nothing is replaced, and the line that says so is suppressed too.
    if (plan.kind === "replace" && !(await roomBudgetLeft(tx, call.groupId))) {
      await postMeetingState(tx, deps, plan.row, `${plan.row.id}:bound:${key}`, call.inputId, call.receiptId);
      return { groupMeetingId: plan.group.id, outcome: "bound" as const };
    }

    if ((await startsToday(tx, call.organizerHash)) >= ORGANIZER_DAILY_STARTS) {
      await refuse("starts", ROOM_LINES.startsToday(call.organizerName));
      return { outcome: "starts_today" as const };
    }
    const recognized = await hostForCaller(tx, call.organizerHash);
    // A suspended host starts nothing, and the room is not told why.
    if (recognized === "suspended") {
      await refuse("cannot", ROOM_LINES.cannotStart());
      return { outcome: "cannot_start" as const };
    }

    // The host question first, then the terms that depend on it: the number
    // of people counts the organizer only when there is no host.
    const termsFor = (hosted: boolean) => {
      if (plan.kind === "replace" && !plan.takeover) {
        const { group } = plan;
        const base: MeetingTerms = {
          durationMinutes: group.duration_minutes,
          participants: convertedParticipants(group.participant_limit, group.host_account_id !== null, hosted),
          place: group.place,
          purpose: group.purpose,
          rangeEnd: group.range_end,
          rangeStart: group.range_start,
        };
        return callTerms(call.stated, base, hosted);
      }
      return freshTerms(call.terms, { durationMinutes: DEFAULT_DURATION_MINUTES, participants: defaultParticipants(room.member_count, hosted), purpose: DEFAULT_PURPOSE }, hosted);
    };
    let host = recognized;
    let terms = termsFor(host !== null);
    if (host && typeof terms === "object" && !(await hostTakesTerms(tx, host, terms))) {
      host = null;
      terms = termsFor(false);
    }
    if (terms === "invalid") return hint("invalid_terms");
    if (terms === "too_far") {
      await refuse("far", ROOM_LINES.tooFarAhead(ROOM_HORIZON_DAYS));
      return { outcome: "too_far" as const };
    }
    // No dates to search: the room is asked for them, and whatever the call
    // would have replaced stays as it is.
    if (terms === "no_dates") {
      if (call.unread) {
        await refuse("failed", ROOM_LINES.startFailed());
        return { outcome: "unread" as const };
      }
      await refuse("dates", ROOM_LINES.askDates());
      return { outcome: "no_dates" as const };
    }
    if (!host && groupTermsProblem(terms, localDate(new Date(), ROOM_TIMEZONE))) return hint("invalid_terms");

    // Phase 2: every refusal is behind us; end what the call replaces, then open its meeting.
    if (plan.kind === "fresh" && plan.oldStart) await replaceStart(tx, deps, plan.oldStart);
    if (plan.kind === "replace") await endForReplacement(tx, deps, plan.row, plan.group);
    const meeting = await openRoomMeeting(tx, deps, call, host, terms);
    if (plan.kind === "replace") {
      await postRoomLine(tx, deps, call.groupId, `${meeting.bindingId}:introduction`, ROOM_LINES.replaced(meeting.introduction), { ...answering, limited: true });
      return { groupMeetingId: meeting.groupMeetingId, outcome: "replaced" as const };
    }
    await postRoomLine(tx, deps, call.groupId, `${meeting.bindingId}:introduction`, ROOM_LINES.introduction(meeting.introduction), answering);
    return { groupMeetingId: meeting.groupMeetingId, outcome: "created" as const };
  };
  return (await (within ? run(within) : deps.db.begin(run))) as { readonly outcome: StartOutcome; readonly groupMeetingId?: string };
}

// kakaotalk_room_hostless_end, at the first midnight after a meeting with no
// host's range (design 12): one that was never booked ends. Its requests close
// as expired, which revokes their grants, its binding ends, and a live room is
// told once. Its row and answers then go with retention, 30 days later.
export function createRoomHostlessEndHandler(load: () => RoomMeetingDependencies = roomMeetingDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const groupMeetingId = typeof job.payload.groupMeetingId === "string" ? job.payload.groupMeetingId : null;
    if (!groupMeetingId) return { ended: false };
    // The room's row before the meeting's, the order the room's commands take.
    const [row] = await tx<StartRow[]>`
      select ${START_COLUMNS(tx)} from app.kakaotalk_room_meetings where group_meeting_id = ${groupMeetingId} and ended_at is null for update
    `;
    const group = await readGroup(tx, groupMeetingId, { lock: true });
    if (!group || group.host_account_id !== null || (group.state !== "collecting" && group.state !== "closed")) return { ended: false };
    if (group.range_end >= localDate(new Date(), groupTimezone(group.timezone))) return { ended: false };
    await cancelGroupRows(tx, group);
    if (row) {
      await tx`update app.kakaotalk_room_meetings set ended_at = now(), organizer_name_ciphertext = null, updated_at = now() where id = ${row.id}`;
      await dropGroupContext(tx, row.group_id);
      if (!row.detached) await postRoomLine(tx, load(), row.group_id, `${row.id}:ended`, ROOM_LINES.meetingEnded(group.purpose));
    }
    return { ended: true };
  };
}

// ---------------------------------------------------------------------------
// The room's fixed commands (task 3.1; design 6, 8 and 9), each on the room's
// row locked by the caller and checked against the organizer by the caller.

// The job that books the organizer's confirmation, or settles a stuck one
// before the organizer's cancel (kakaotalk-room-commands.ts).
export const ROOM_CHOICE_JOB = "kakaotalk_room_choice";

// A claimed identity of the organizer for this host goes with a cancel, so a
// wrong claim does not outlive its meeting; a linked one never does (design 8).
async function dropClaimedIdentity(tx: Transaction, organizerHash: string | null, hostAccountId: string | null) {
  if (!organizerHash || !hostAccountId) return;
  await tx`delete from app.kakaotalk_identities where user_hash = ${organizerHash} and host_account_id = ${hostAccountId} and kind = 'claimed'`;
}

export type RoomCommandOutcome = "closed" | "nobody_done" | "cancelled" | "booking" | "booking_stuck" | "detached" | "more" | "no_more" | "confirmed";

// The organizer's 마감: a collecting meeting closes as the host's early close
// does; null when the room's meeting is not collecting.
export async function closeFromRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string, inputId: string | null = null): Promise<RoomCommandOutcome | null> {
  if (!row.group_meeting_id) return null;
  const group = await readGroup(tx, row.group_meeting_id, { lock: true });
  if (group?.state !== "collecting") return null;
  if ((await doneCount(tx, group.id)) === 0) {
    await postRoomLine(tx, deps, row.group_id, `${row.id}:nobody:${key}`, ROOM_LINES.nobodyDone(), { answers: key, inputId, limited: true });
    return "nobody_done";
  }
  await closeGroup(tx, group.id);
  await postRoomLine(tx, deps, row.group_id, `${row.id}:closing`, ROOM_LINES.closing(), { answers: key, inputId });
  return "closed";
}

// A collecting or closed room meeting ends at its organizer's cancel: its link
// closes, its drafts expire and its participant requests close as the close
// does, the binding ends, a claimed identity for its host goes, and the room
// and the host are told. The caller holds the room row and the meeting.
// answers is the receipt of the organizer's 취소.
export async function cancelMeeting(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, group: GroupRow, answers: string | null = null, inputId: string | null = null) {
  const organizer = await organizerOf(tx, row);
  await closeMeetingRows(tx, row, group);
  await dropClaimedIdentity(tx, organizer, group.host_account_id);
  await postRoomLine(tx, deps, row.group_id, `${row.id}:cancelled`, ROOM_LINES.cancelledMeeting(group.purpose), { answers, inputId });
  if (group.host_account_id === null) return;
  const language = await hostConversationLanguage(tx, group.host_account_id);
  await noticeRoomHost(tx, deps, group.host_account_id, `${row.id}:cancelled`, ROOM_HOST_NOTICES[language].cancelled(group.purpose, requestRef(group.id)));
}

// A cancelled room meeting's rows: the meeting is cancelled, its drafts
// expire and its participant requests close as the close does, and its
// binding ends. The caller holds the room row and the meeting.
async function closeMeetingRows(tx: Transaction, row: StartRow, group: GroupRow) {
  await cancelGroupRows(tx, group);
  await tx`update app.kakaotalk_room_meetings set ended_at = now(), organizer_name_ciphertext = null, updated_at = now() where id = ${row.id}`;
  await dropGroupContext(tx, row.group_id);
}

// The meeting cancelled, its drafts expired and its participant requests
// closed as expired, which revokes their grants. The caller holds the meeting.
async function cancelGroupRows(tx: Transaction, group: GroupRow) {
  await tx`
    update app.group_meetings set state = 'cancelled', closed_at = coalesce(closed_at, now()), updated_at = now() where id = ${group.id}
  `;
  // closeGroup's order: the group (locked), then its participants' requests.
  await tx`
    update app.requests set expires_at = least(expires_at, now())
    where id in (
      select r.id from app.requests r
      where r.group_meeting_id = ${group.id} and r.closed_at is null and r.state = 'draft'
      for update of r skip locked
    )
  `;
  const open = await tx<{ id: string }[]>`
    select r.id from app.requests r where r.group_meeting_id = ${group.id} and r.closed_at is null and r.state <> 'draft' for update of r
  `;
  for (const request of open) await closeRequest(tx, request.id, "expired");
}

// The organizer's 취소 (design 8): the room's start, or its meeting that is not
// booked, ends. A meeting being booked is cancelled only once its write can no
// longer be in flight, and then only after the calendar says whether the event
// exists ("booking_stuck": the caller queues the job that settles it first).
export async function cancelFromRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string, inputId: string | null = null): Promise<RoomCommandOutcome | null> {
  if (!row.group_meeting_id) {
    await dropClaimedIdentity(tx, row.organizer_hash, row.host_account_id);
    await tx`delete from app.kakaotalk_room_meetings where id = ${row.id}`;
    await postRoomLine(tx, deps, row.group_id, `${row.id}:cancelled`, ROOM_LINES.cancelledStart(row.purpose ?? "모임"), { answers: key, inputId });
    return "cancelled";
  }
  const group = await readGroup(tx, row.group_meeting_id, { lock: true });
  if (!group) return null;
  if (group.state === "booking") {
    const age = Date.now() - (group.choice_started_at?.getTime() ?? Date.now());
    if (age >= CHOICE_IN_FLIGHT_MS) return "booking_stuck";
    await postRoomLine(tx, deps, row.group_id, `${row.id}:booking:${key}`, ROOM_LINES.bookingPending(), { answers: key, inputId, limited: true });
    return "booking";
  }
  if (group.state !== "collecting" && group.state !== "closed") return null;
  await cancelMeeting(tx, deps, row, group, key, inputId);
  return "cancelled";
}

// The host hears of a stop at most once an hour for one binding.
export const DETACH_NOTICE_MINUTES = 60;

// stop or 그만 from anyone (design 8), or /kickout (design 9): a live binding
// is detached, the meeting stays open on its link, and the host is told (of a
// stop at most once an hour for the binding).
export async function detachRoom(
  tx: Transaction,
  deps: RoomMeetingDependencies,
  row: StartRow,
  key: string,
  reason: "stop" | "kickout",
  now: () => number = Date.now,
  inputId: string | null = null,
): Promise<RoomCommandOutcome | null> {
  if (!row.group_meeting_id || row.detached) return null;
  await tx`update app.kakaotalk_room_meetings set detached_at = now(), updated_at = now() where id = ${row.id}`;
  if (reason === "stop") await postRoomLine(tx, deps, row.group_id, `${row.id}:stopped:${key}`, ROOM_LINES.stopped(), { answers: key, inputId, limited: true, now });
  const group = await readGroup(tx, row.group_meeting_id);
  // A meeting with no host has nobody to tell.
  if (!group || group.host_account_id === null) return "detached";
  const [recent] =
    reason === "stop"
      ? await tx`
          select 1 from app.imessage_outbox
          where host_account_id = ${group.host_account_id} and kind = 'notice' and dedupe_key like ${`room-host:${row.id}:stop:%`}
            and created_at > ${new Date(now() - DETACH_NOTICE_MINUTES * 60_000)}
          limit 1
        `
      : [];
  if (!recent) {
    const language = await hostConversationLanguage(tx, group.host_account_id);
    const notice = reason === "stop" ? ROOM_HOST_NOTICES[language].detached : ROOM_HOST_NOTICES[language].left;
    await noticeRoomHost(tx, deps, group.host_account_id, `${row.id}:${reason}:${key}`, notice(group.purpose, requestRef(group.id)));
  }
  return "detached";
}

// /kickout (design 9), under the room's group row lock: a live binding is
// detached as for stop, a start with no meeting lapses (its waiting host, a
// claimer setting up, is told), the room gets the goodbye, and the Mac relay is
// asked to leave the room after it. While a leave for the room is still open,
// another /kickout does nothing, so no second goodbye and leave wait to fire
// when the account is invited back. Whether a leave was queued.
export async function kickoutRoom(tx: Transaction, deps: RoomMeetingDependencies, groupId: string, key: string) {
  const room = await lockRoom(tx, groupId);
  if (!room) return false;
  // A call whose start is queued or running starts nothing (design 13).
  await withdrawPendingCalls(tx, deps.tokenKeys, groupId);
  const [open] = await tx`
    select 1 from app.imessage_outbox
    where recipient_hash = ${room.room_hash} and kind = 'leave_room' and state in ('waiting', 'queued', 'dispatching')
    limit 1
  `;
  if (open) return false;
  const row = await lockRoomRow(tx, groupId);
  if (row?.group_meeting_id) {
    await detachRoom(tx, deps, row, key, "kickout");
  } else if (row) {
    await tx`delete from app.kakaotalk_room_meetings where id = ${row.id}`;
    if (row.host_account_id) {
      const language = await hostConversationLanguage(tx, row.host_account_id);
      await noticeRoomHost(tx, deps, row.host_account_id, `${row.id}:left`, ROOM_HOST_NOTICES[language].startLeft(row.purpose ?? "모임"));
    }
  }
  const posted = await postRoomLine(tx, deps, groupId, `kickout:${key}`, ROOM_LINES.goodbye(), { answers: key });
  const roomId = posted ? await roomIdOf(tx, deps, groupId) : null;
  if (!roomId) return false;
  // The leave goes after the goodbye in the room's queue, and names the
  // /kickout, the only message whose window the Mac relay leaves a room the
  // name rule cannot address from (design 10).
  const [goodbye] = await tx<{ id: string }[]>`
    select id from app.imessage_outbox where kind = 'notice' and dedupe_key = ${`group-room:kickout:${key}`}
  `;
  await queueKakaoTalkLeave(tx, deps.tokenKey, roomId, `leave:${key}`, { after: goodbye?.id ?? null, answersLogId: await answeredLogId(tx, roomId, { answers: key }) });
  return true;
}

// The organizer's 더 (design 6): the next options of a closed meeting, to the
// room and to the host, continuing the numbering.
export async function moreFromRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string, inputId: string | null = null): Promise<RoomCommandOutcome | null> {
  if (!row.group_meeting_id) return null;
  const group = await readGroup(tx, row.group_meeting_id, { lock: true });
  if (group?.state !== "closed") return null;
  const more = await showMoreOptions(tx, group, deps, { answers: key, inputId });
  if (more.options.length === 0) {
    await postRoomLine(tx, deps, row.group_id, `${row.id}:no-more:${key}`, ROOM_LINES.noMoreOptions(), { answers: key, inputId, limited: true });
    return "no_more";
  }
  if (group.host_account_id !== null) {
    const language = await hostConversationLanguage(tx, group.host_account_id);
    await noticeRoomHost(tx, deps, group.host_account_id, `${row.id}:more:${key}`, more.options.map((option) => optionLine(option, group.timezone, language)).join("\n"));
  }
  return "more";
}

// The organizer's 'Thyme 맞아' after a claim (design 3a, after the branch's
// security review): only the caller's own user ID can say the claiming
// account is theirs, so only this records the claimed identity that lets their
// later calls open meetings on that account. The existing rules still hold:
// nothing is recorded when another account holds the user ID or the claiming
// account has a linked identity of its own. Null for a room whose start or
// meeting came from no claim.
export async function confirmClaimFromRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string, inputId: string | null = null): Promise<RoomCommandOutcome | null> {
  if (!row.claimed_at || !row.host_account_id) return null;
  const organizer = await organizerOf(tx, row);
  if (!organizer) return null;
  const recorded = await recordClaimedIdentity(tx, organizer, row.host_account_id);
  await postRoomLine(tx, deps, row.group_id, `${row.id}:claim-confirmed:${key}`, recorded ? ROOM_LINES.claimConfirmed() : ROOM_LINES.claimNoted(), { answers: key, inputId });
  return "confirmed";
}
