import { randomBytes, randomUUID } from "node:crypto";
import type { ClaimedKakaotalkIdentity } from "../contracts/imessage";
import { localDate } from "../contracts/timezone";
import { hostConversationLanguage } from "./channel-language";
import { cleanPurpose, ROOM_HOST_NOTICES, ROOM_LINES, type RoomMissingTerm, roomName } from "./channel-texts";
import { type Database, database, type Queryable, type Transaction } from "./database";
import { CHOICE_IN_FLIGHT_MS, optionLine, postRoomOptions, showMoreOptions } from "./group-close";
import {
  closeGroup,
  createGroupMeetingForHost,
  doneCount,
  type GroupRow,
  type GroupTerms,
  groupTermsProblem,
  groupTermsSchema,
  groupTimezone,
  groupUrl,
  hashGroupToken,
  isGroupToken,
  MAX_GROUP_PARTICIPANTS,
  openGroupToken,
  readGroup,
} from "./group-meetings";
import { OPTIONS_SHOWN } from "./group-options";
import { readHostStanding } from "./host-eligibility";
import { type JobHandler, publishJob } from "./jobs";
import { queueKakaoTalkLeave } from "./kakaotalk-outbox";
import { answeredAlready, answeredLogId, lockRoom, noticeRoomHost, postRoomLine, roomIdOf } from "./kakaotalk-room-posts";
import type { CallTerms } from "./kakaotalk-room-terms";
import { closeRequest } from "./request-lifecycle";
import { requestRef } from "./request-ref";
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
// range's end claimed. A start comes from a call in the room (startFromCall,
// the group conversation's start_group_meeting, task 3.2); createClaimableStart
// makes one with a claim link directly, for tests. The room's fixed commands
// act on its start or binding here too (task 3.1). Neither the token nor a
// user ID hash is ever logged.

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
async function createRoomMeeting(tx: Transaction, deps: Pick<RoomMeetingDependencies, "origin" | "tokenKey" | "tokenKeys">, start: StartRow) {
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
  const link = groupUrl(origin, created.token);
  const introduction = ROOM_LINES.introduction({
    ...terms,
    host: await hostName(tx, start.host_account_id!),
    link,
    privacyUrl: `${origin}/privacy`,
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
    // ('타임래빗 맞아') that the claiming account is theirs (confirmClaimFromRoom).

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
// Starting from a call (task 3.2; design 3)
//
// The group conversation's start_group_meeting (kakaotalk-room-tools.ts) calls
// startFromCall with the call's sender from the relay event and the terms read
// again from the calling message alone. The service, not the model, decides
// what happens, under the caller's lock and then the room's, and posts exactly
// one fixed line for the call's input, which replaces the model's reply:
//   - a room that already holds a start or a meeting gets its state again
//     (the claim link for its own caller, the waiting line for anyone else, the
//     link of a bound meeting) and nothing new; the organizer's call re-attaches
//     a detached meeting;
//   - a caller who organizes three live starts and meetings gets nothing more;
//   - terms still missing keep a start with the terms so far, for an hour, and
//     ask once; only the same caller's next call fills it;
//   - with every term, a caller recognized as a host who can take requests gets
//     the meeting at once, a recognized host who cannot yet gets a start that
//     waits as a claimed one does (no claim link), a suspended one gets a
//     neutral line, and anyone else gets a claim link addressed to them.

export const PENDING_START_MINUTES = 60;
export const ORGANIZER_LIMIT = 3;

export type RoomCall = {
  readonly groupId: string;
  // The caller's user ID hash (kakaotalkUserHash of the relay event's
  // senderUserId) and their KakaoTalk name.
  readonly organizerHash: string;
  readonly organizerName: string | null;
  // The room's title from the relay event: the purpose's default.
  readonly roomName: string | null;
  // The call's conversation input; the line posted for it replaces the reply.
  readonly inputId: string;
  // Whether the calling message itself asks to schedule; one that only gives
  // terms can fill its caller's own pending start (kakaotalk-room-terms.ts).
  readonly asks: boolean;
  // The terms the calling message alone gives.
  readonly terms: CallTerms;
};

export type StartOutcome =
  | "created"
  | "waiting_host"
  | "claim_link"
  | "missing_terms"
  | "reposted"
  | "waiting_claim"
  | "pending_other"
  | "bound"
  | "detached"
  | "reattached"
  | "limit"
  | "cannot_start"
  | "invalid_terms"
  | "open_chat"
  | "room_left"
  | "answered"
  | "not_asked";

// The number of people by default: the room's last known count less the
// account and the organizer, who becomes the host. None with no count, or a
// count that leaves no one or more people than a meeting takes (design 3).
export function defaultParticipants(memberCount: number | null) {
  if (memberCount === null) return null;
  const others = memberCount - 2;
  return others >= 1 && others <= MAX_GROUP_PARTICIPANTS ? others : null;
}

async function lockOrganizer(tx: Transaction, organizerHash: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`app.kakaotalk_room_organizer:${organizerHash}`}, 0))`;
}

// The live starts and meetings a caller organizes: starts that have not
// lapsed and meetings that are not booked or cancelled, bound or detached.
export async function organizerLoad(q: Queryable, organizerHash: string) {
  const [row] = await q<{ count: number }[]>`
    select (select count(*) from app.kakaotalk_room_meetings
            where organizer_hash = ${organizerHash} and group_meeting_id is null and expires_at > now())::int
         + (select count(*) from app.group_meetings
            where organizer_hash = ${organizerHash} and state in ('collecting', 'closed', 'booking'))::int as count
  `;
  return row?.count ?? 0;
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

function claimLinkOf(deps: Pick<RoomMeetingDependencies, "origin" | "tokenKeys">, row: StartRow & { readonly claim_ciphertext?: string | null }) {
  if (!row.claim_ciphertext || !row.sealed_key_id) return null;
  try {
    return claimUrl(deps.origin, openToken(deps.tokenKeys, { ciphertext: row.claim_ciphertext, keyId: row.sealed_key_id }, roomMeetingContext(row.id)));
  } catch {
    return null;
  }
}

// What a bound meeting tells a call again: its link while it collects, the
// options shown so far once it closed, or that a choice is being booked. A
// repost carries no new result, so it counts toward the room's limited lines.
async function postMeetingState(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string, inputId: string | null, answers: string | null = null) {
  const group = row.group_meeting_id ? await readGroup(tx, row.group_meeting_id) : null;
  if (!group) return false;
  if (group.state === "collecting") {
    const text = ROOM_LINES.meetingLink(await hostName(tx, group.host_account_id), group.purpose, groupUrl(deps.origin, openGroupToken(deps.tokenKeys, group)));
    return postRoomLine(tx, deps, row.group_id, key, text, { answers, inputId, limited: true });
  }
  if (group.state === "closed") {
    return postRoomOptions(tx, deps, group, 1, Math.max(group.notice_shown, OPTIONS_SHOWN), { answers, inputId, key, limited: true });
  }
  return postRoomLine(tx, deps, row.group_id, key, ROOM_LINES.bookingPending(), { answers, inputId, limited: true });
}

// The organizer re-attaches a detached meeting: the room is bound again and
// gets its link, or the options that came in meanwhile (design 8). answers is
// the receipt of the organizer's message, when no call's input names it.
export async function reattachRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string, inputId: string | null, answers: string | null = null) {
  await tx`update app.kakaotalk_room_meetings set detached_at = null, updated_at = now() where id = ${row.id}`;
  await postMeetingState(tx, deps, row, `${row.id}:reattached:${key}`, inputId, answers);
}

// A binding whose meeting's range has passed while it was not booked or being
// booked holds its room no longer: it ends, so a later call in the room, one
// re-invited after /kickout included, is not blocked by it for good. The
// meeting itself is left as it is.
async function endStaleBinding(tx: Transaction, row: StartRow) {
  if (!row.group_meeting_id) return false;
  const group = await readGroup(tx, row.group_meeting_id);
  if (!group || (group.state !== "collecting" && group.state !== "closed")) return false;
  if (group.range_end >= localDate(new Date(), groupTimezone(group.timezone))) return false;
  await tx`update app.kakaotalk_room_meetings set ended_at = now(), updated_at = now() where id = ${row.id}`;
  return true;
}

const sealedName = (deps: Pick<RoomMeetingDependencies, "tokenKey">, id: string, name: string | null) =>
  name?.trim() ? sealToken(deps.tokenKey, name.trim().slice(0, 200), roomMeetingContext(id)) : null;

const missingOf = (terms: { readonly durationMinutes: number | null; readonly rangeStart: string | null; readonly participants: number | null }): RoomMissingTerm[] => [
  ...(terms.durationMinutes === null ? (["length"] as const) : []),
  ...(terms.rangeStart === null ? (["dates"] as const) : []),
  ...(terms.participants === null ? (["people"] as const) : []),
];

export async function startFromCall(deps: RoomMeetingDependencies, call: RoomCall): Promise<{ readonly outcome: StartOutcome; readonly startId?: string; readonly groupMeetingId?: string }> {
  return (await deps.db.begin(async (tx) => {
    // A line that answers the call; one that carries no result is limited.
    const line = (startId: string, kind: string, text: string, limited = true) =>
      postRoomLine(tx, deps, call.groupId, `${startId}:${kind}:${call.inputId}`, text, { inputId: call.inputId, limited });
    const refuse = (kind: string, text: string) => postRoomLine(tx, deps, call.groupId, `${kind}:${call.inputId}`, text, { inputId: call.inputId, limited: true });
    // The caller first, then the room's group row, then its start or binding:
    // three live starts per caller hold across rooms, one per room across
    // callers, and one fixed line per call.
    await lockOrganizer(tx, call.organizerHash);
    const room = await lockRoom(tx, call.groupId);
    if (!room) return { outcome: "room_left" as const };
    // Nothing starts in an open chat, or in a room the relay has not said is not one (design 10).
    if (room.open_chat !== false) return { outcome: "open_chat" as const };
    if (await answeredAlready(tx, call.groupId, call.inputId)) return { outcome: "answered" as const };

    let existing: StartRow | null = await lockRoomRow(tx, call.groupId);
    if (existing && !existing.group_meeting_id && existing.expired) {
      await lapseStart(tx, deps, existing);
      existing = null;
    }
    if (existing && (await endStaleBinding(tx, existing))) existing = null;

    // A message that only gives terms fills its caller's own pending start in
    // this room and starts nothing else.
    const ownPending = existing !== null && !existing.group_meeting_id && !existing.host_account_id && !existing.claim_hash && existing.organizer_hash === call.organizerHash;
    if (!call.asks && !ownPending) {
      await refuse("hint", ROOM_LINES.startHint());
      return { outcome: "not_asked" as const };
    }

    if (existing?.group_meeting_id) {
      const organizer = await organizerOf(tx, existing);
      if (existing.detached) {
        if (organizer !== call.organizerHash) {
          const group = await readGroup(tx, existing.group_meeting_id);
          await line(existing.id, "detached", ROOM_LINES.detachedMeeting(group?.purpose ?? "모임"));
          return { outcome: "detached" as const };
        }
        await reattachRoom(tx, deps, existing, call.inputId, call.inputId);
        return { groupMeetingId: existing.group_meeting_id, outcome: "reattached" as const };
      }
      await postMeetingState(tx, deps, existing, `${existing.id}:bound:${call.inputId}`, call.inputId);
      return { groupMeetingId: existing.group_meeting_id, outcome: "bound" as const };
    }

    if (existing) {
      const mine = existing.organizer_hash === call.organizerHash;
      const caller = callerName(deps.tokenKeys, existing);
      const purpose = existing.purpose ?? "모임";
      if (existing.host_account_id) {
        await line(existing.id, "waiting", ROOM_LINES.waitingForHost(purpose));
        return { outcome: "waiting_host" as const, startId: existing.id };
      }
      if (existing.claim_hash) {
        if (!mine) {
          await line(existing.id, "waiting", ROOM_LINES.waitingForClaim(caller, purpose));
          return { outcome: "waiting_claim" as const, startId: existing.id };
        }
        const [sealed] = await tx<{ claim_ciphertext: string | null }[]>`select claim_ciphertext from app.kakaotalk_room_meetings where id = ${existing.id}`;
        const link = claimLinkOf(deps, { ...existing, claim_ciphertext: sealed?.claim_ciphertext ?? null });
        // The claim link to its own caller carries a result: never limited.
        if (link) await line(existing.id, "claim", ROOM_LINES.claimLink(caller, purpose, link), false);
        return { outcome: "reposted" as const, startId: existing.id };
      }
      if (!mine) {
        await line(existing.id, "pending", ROOM_LINES.pendingForCaller(caller, purpose));
        return { outcome: "pending_other" as const, startId: existing.id };
      }
    } else if ((await organizerLoad(tx, call.organizerHash)) >= ORGANIZER_LIMIT) {
      await refuse("limit", ROOM_LINES.limitReached(call.organizerName));
      return { outcome: "limit" as const };
    }

    // The terms: what this call gives, then what the caller's start kept, then
    // the defaults. A purpose that reads as a link, or holds a phone or account
    // number, starts nothing; one kept is cleaned and cut (cleanPurpose).
    const given = call.terms.purpose ? cleanPurpose(call.terms.purpose) : null;
    if (call.terms.purpose && !given) {
      await refuse("hint", ROOM_LINES.startHint());
      return { outcome: "invalid_terms" as const };
    }
    const purpose = given ?? existing?.purpose ?? cleanPurpose(call.roomName) ?? "모임";
    const durationMinutes = call.terms.durationMinutes ?? existing?.duration_minutes ?? null;
    const givenRange = call.terms.rangeStart && call.terms.rangeEnd ? { rangeEnd: call.terms.rangeEnd, rangeStart: call.terms.rangeStart } : null;
    const kept = existing?.range_start && existing.range_end ? { rangeEnd: existing.range_end, rangeStart: existing.range_start } : null;
    const candidate = givenRange ?? kept;
    // A range that cannot be searched is asked for again.
    const range = candidate && !groupTermsProblem(candidate, localDate(new Date(), ROOM_TIMEZONE)) ? candidate : null;
    const participants = call.terms.participants ?? existing?.participant_limit ?? defaultParticipants(room.member_count);
    const terms = { durationMinutes, participants, purpose, rangeEnd: range?.rangeEnd ?? null, rangeStart: range?.rangeStart ?? null };
    const missing = missingOf(terms);
    const id = existing?.id ?? randomUUID();

    if (missing.length > 0) {
      if (existing) {
        await tx`
          update app.kakaotalk_room_meetings
          set purpose = ${terms.purpose}, duration_minutes = ${terms.durationMinutes}, range_start = ${terms.rangeStart}, range_end = ${terms.rangeEnd},
              participant_limit = ${terms.participants}, updated_at = now()
          where id = ${id}
        `;
      } else {
        const name = sealedName(deps, id, call.organizerName);
        const [row] = await tx<{ expires_at: Date }[]>`
          insert into app.kakaotalk_room_meetings
            (id, group_id, organizer_hash, organizer_name_ciphertext, sealed_key_id, purpose, duration_minutes, range_start, range_end,
             participant_limit, expires_at)
          values
            (${id}, ${call.groupId}, ${call.organizerHash}, ${name?.ciphertext ?? null}, ${name?.keyId ?? null}, ${terms.purpose},
             ${terms.durationMinutes}, ${terms.rangeStart}, ${terms.rangeEnd}, ${terms.participants},
             now() + make_interval(mins => ${PENDING_START_MINUTES}))
          returning expires_at
        `;
        await publishJob(tx, { dedupeKey: `start:${id}:pending`, kind: ROOM_LAPSE_JOB, runAfter: row!.expires_at });
      }
      await line(id, "missing", ROOM_LINES.missingTerms(existing ? callerName(deps.tokenKeys, existing) : call.organizerName, terms.purpose, missing));
      return { outcome: "missing_terms" as const, startId: id };
    }

    const complete = groupTermsSchema.parse({ ...terms, durationMinutes: terms.durationMinutes!, participants: terms.participants!, rangeEnd: terms.rangeEnd!, rangeStart: terms.rangeStart! });
    const [identity] = await tx<{ host_account_id: string; active: boolean }[]>`
      select i.host_account_id, (a.status = 'active' and a.deleted_at is null) as active
      from app.kakaotalk_identities i join app.host_accounts a on a.id = i.host_account_id
      where i.user_hash = ${call.organizerHash}
    `;
    // A suspended host starts nothing, and the room is not told why.
    if (identity && !identity.active) {
      if (existing) await tx`delete from app.kakaotalk_room_meetings where id = ${id}`;
      await refuse("cannot", ROOM_LINES.cannotStart());
      return { outcome: "cannot_start" as const };
    }

    const name = existing ? null : sealedName(deps, id, call.organizerName);
    const token = identity ? null : randomBytes(32).toString("base64url");
    const claim = token ? sealToken(deps.tokenKey, token, roomMeetingContext(id)) : null;
    const expiry = identity
      ? tx`least(now() + make_interval(days => ${CLAIMED_START_DAYS}), (${complete.rangeEnd}::date + 1)::timestamp at time zone ${ROOM_TIMEZONE})`
      : tx`least(now() + make_interval(hours => ${CLAIM_LINK_HOURS}), (${complete.rangeEnd}::date + 1)::timestamp at time zone ${ROOM_TIMEZONE})`;
    if (existing) {
      await tx`
        update app.kakaotalk_room_meetings
        set purpose = ${complete.purpose}, duration_minutes = ${complete.durationMinutes}, range_start = ${complete.rangeStart},
            range_end = ${complete.rangeEnd}, participant_limit = ${complete.participants}, host_account_id = ${identity?.host_account_id ?? null},
            claim_hash = ${token ? hashGroupToken(token) : null}, claim_ciphertext = ${claim?.ciphertext ?? null},
            sealed_key_id = coalesce(sealed_key_id, ${claim?.keyId ?? null}), expires_at = ${expiry}, updated_at = now()
        where id = ${id}
      `;
    } else {
      await tx`
        insert into app.kakaotalk_room_meetings
          (id, group_id, organizer_hash, organizer_name_ciphertext, sealed_key_id, purpose, duration_minutes, range_start, range_end,
           participant_limit, host_account_id, claim_hash, claim_ciphertext, expires_at)
        values
          (${id}, ${call.groupId}, ${call.organizerHash}, ${name?.ciphertext ?? null}, ${name?.keyId ?? claim?.keyId ?? null}, ${complete.purpose},
           ${complete.durationMinutes}, ${complete.rangeStart}, ${complete.rangeEnd}, ${complete.participants},
           ${identity?.host_account_id ?? null}, ${token ? hashGroupToken(token) : null}, ${claim?.ciphertext ?? null}, ${expiry})
      `;
    }
    const [start] = await tx<StartRow[]>`select ${START_COLUMNS(tx)} from app.kakaotalk_room_meetings where id = ${id} for update`;
    const caller = callerName(deps.tokenKeys, start!);

    if (identity) {
      const meeting = await createRoomMeeting(tx, deps, start!);
      if ("groupMeetingId" in meeting) {
        await postRoomLine(tx, deps, call.groupId, `${id}:introduction`, meeting.introduction, { inputId: call.inputId });
        return { groupMeetingId: meeting.groupMeetingId, outcome: "created" as const, startId: id };
      }
      // The recognized host cannot take requests yet: the start waits for
      // them, as a claimed start does, with no claim link.
      const [due] = await tx<{ expires_at: Date }[]>`select expires_at from app.kakaotalk_room_meetings where id = ${id}`;
      await publishJob(tx, { dedupeKey: `start:${id}:host`, kind: ROOM_LAPSE_JOB, runAfter: due!.expires_at });
      await line(id, "waiting", ROOM_LINES.waitingForHost(complete.purpose), false);
      const language = await hostConversationLanguage(tx, identity.host_account_id);
      await noticeRoomHost(tx, deps, identity.host_account_id, `${id}:waiting`, ROOM_HOST_NOTICES[language].waiting(complete.purpose));
      return { outcome: "waiting_host" as const, startId: id };
    }

    const [due] = await tx<{ expires_at: Date }[]>`select expires_at from app.kakaotalk_room_meetings where id = ${id}`;
    await publishJob(tx, { dedupeKey: `start:${id}:open`, kind: ROOM_LAPSE_JOB, runAfter: due!.expires_at });
    await line(id, "claim", ROOM_LINES.claimLink(caller, complete.purpose, claimUrl(deps.origin, token!)), false);
    return { outcome: "claim_link" as const, startId: id };
  })) as { readonly outcome: StartOutcome; readonly startId?: string; readonly groupMeetingId?: string };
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
export async function closeFromRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string): Promise<RoomCommandOutcome | null> {
  if (!row.group_meeting_id) return null;
  const group = await readGroup(tx, row.group_meeting_id, { lock: true });
  if (group?.state !== "collecting") return null;
  if ((await doneCount(tx, group.id)) === 0) {
    await postRoomLine(tx, deps, row.group_id, `${row.id}:nobody:${key}`, ROOM_LINES.nobodyDone(), { answers: key, limited: true });
    return "nobody_done";
  }
  await closeGroup(tx, group.id);
  await postRoomLine(tx, deps, row.group_id, `${row.id}:closing`, ROOM_LINES.closing(), { answers: key });
  return "closed";
}

// A collecting or closed room meeting ends at its organizer's cancel: its link
// closes, its drafts expire and its participant requests close as the close
// does, the binding ends, a claimed identity for its host goes, and the room
// and the host are told. The caller holds the room row and the meeting.
// answers is the receipt of the organizer's 취소.
export async function cancelMeeting(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, group: GroupRow, answers: string | null = null) {
  const organizer = await organizerOf(tx, row);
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
  await tx`update app.kakaotalk_room_meetings set ended_at = now(), updated_at = now() where id = ${row.id}`;
  await dropClaimedIdentity(tx, organizer, group.host_account_id);
  await postRoomLine(tx, deps, row.group_id, `${row.id}:cancelled`, ROOM_LINES.cancelledMeeting(group.purpose), { answers });
  const language = await hostConversationLanguage(tx, group.host_account_id);
  await noticeRoomHost(tx, deps, group.host_account_id, `${row.id}:cancelled`, ROOM_HOST_NOTICES[language].cancelled(group.purpose, requestRef(group.id)));
}

// The organizer's 취소 (design 8): the room's start, or its meeting that is not
// booked, ends. A meeting being booked is cancelled only once its write can no
// longer be in flight, and then only after the calendar says whether the event
// exists ("booking_stuck": the caller queues the job that settles it first).
export async function cancelFromRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string): Promise<RoomCommandOutcome | null> {
  if (!row.group_meeting_id) {
    await dropClaimedIdentity(tx, row.organizer_hash, row.host_account_id);
    await tx`delete from app.kakaotalk_room_meetings where id = ${row.id}`;
    await postRoomLine(tx, deps, row.group_id, `${row.id}:cancelled`, ROOM_LINES.cancelledStart(row.purpose ?? "모임"), { answers: key });
    return "cancelled";
  }
  const group = await readGroup(tx, row.group_meeting_id, { lock: true });
  if (!group) return null;
  if (group.state === "booking") {
    const age = Date.now() - (group.choice_started_at?.getTime() ?? Date.now());
    if (age >= CHOICE_IN_FLIGHT_MS) return "booking_stuck";
    await postRoomLine(tx, deps, row.group_id, `${row.id}:booking:${key}`, ROOM_LINES.bookingPending(), { answers: key, limited: true });
    return "booking";
  }
  if (group.state !== "collecting" && group.state !== "closed") return null;
  await cancelMeeting(tx, deps, row, group, key);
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
): Promise<RoomCommandOutcome | null> {
  if (!row.group_meeting_id || row.detached) return null;
  await tx`update app.kakaotalk_room_meetings set detached_at = now(), updated_at = now() where id = ${row.id}`;
  if (reason === "stop") await postRoomLine(tx, deps, row.group_id, `${row.id}:stopped:${key}`, ROOM_LINES.stopped(), { answers: key, limited: true, now });
  const group = await readGroup(tx, row.group_meeting_id);
  if (!group) return "detached";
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
export async function moreFromRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string): Promise<RoomCommandOutcome | null> {
  if (!row.group_meeting_id) return null;
  const group = await readGroup(tx, row.group_meeting_id, { lock: true });
  if (group?.state !== "closed") return null;
  const more = await showMoreOptions(tx, group, deps);
  if (more.options.length === 0) {
    await postRoomLine(tx, deps, row.group_id, `${row.id}:no-more:${key}`, ROOM_LINES.noMoreOptions(), { answers: key, limited: true });
    return "no_more";
  }
  const language = await hostConversationLanguage(tx, group.host_account_id);
  await noticeRoomHost(tx, deps, group.host_account_id, `${row.id}:more:${key}`, more.options.map((option) => optionLine(option, group.timezone, language)).join("\n"));
  return "more";
}

// The organizer's '타임래빗 맞아' after a claim (design 3a, after the branch's
// security review): only the caller's own user ID can say the claiming
// account is theirs, so only this records the claimed identity that lets their
// later calls open meetings on that account. The existing rules still hold:
// nothing is recorded when another account holds the user ID or the claiming
// account has a linked identity of its own. Null for a room whose start or
// meeting came from no claim.
export async function confirmClaimFromRoom(tx: Transaction, deps: RoomMeetingDependencies, row: StartRow, key: string): Promise<RoomCommandOutcome | null> {
  if (!row.claimed_at || !row.host_account_id) return null;
  const organizer = await organizerOf(tx, row);
  if (!organizer) return null;
  const recorded = await recordClaimedIdentity(tx, organizer, row.host_account_id);
  await postRoomLine(tx, deps, row.group_id, `${row.id}:claim-confirmed:${key}`, recorded ? ROOM_LINES.claimConfirmed() : ROOM_LINES.claimNoted(), { answers: key });
  return "confirmed";
}
