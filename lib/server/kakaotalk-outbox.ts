import { SETUP_REVIEW_PATH } from "../contracts/setup-review";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { type ChannelLanguage, hostConversationLanguage } from "./channel-language";
import { channelReplies, groupSlotText, ROOM_HOST_NOTICES } from "./channel-texts";
import type { Database, Transaction } from "./database";
import { bindingContext } from "./imessage-links";
import { SAMPLE_NOTICE_PREFIX } from "./imessage-notices";
import { type OutboxKind, openedWithButtons, outboxSealContext } from "./imessage-outbox";
import {
  KAKAOTALK_CLAIM_WAIT_MS,
  KAKAOTALK_FAILING_STREAK,
  KAKAOTALK_REQUEUE_DELAYS_SECONDS,
  KAKAOTALK_LEASE_SECONDS,
  KAKAOTALK_NUDGE_MINUTES,
  KAKAOTALK_NUDGE_TEXT,
  KAKAOTALK_REQUEUES,
  KAKAOTALK_RETRY_DELAYS_SECONDS,
  KAKAOTALK_RETRY_HOURS,
  KAKAOTALK_STALE_MINUTES,
  leaseTokenHash,
  type RelayKind,
} from "./kakaotalk";
import { authenticateRelay, type RelayDependencies, relayAnswer, relayDependenciesFromEnvironment } from "./kakaotalk-receiver";
import type { PhotonContent } from "./photon";
import { GROUP_REPLY_PREFIX, GROUP_ROOM_LINE_PREFIX } from "./kakaotalk-groups";
import { LIMITED_KEY, noticeRoomHost, type RoomPostKeys } from "./kakaotalk-room-posts";
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import { channelHash } from "./photon-receiver";
import { requestRef } from "./request-ref";
import { openToken, sealToken, type TokenKey } from "./token-encryption";
import { alertAfterCommit, KAKAOTALK_ALERTS } from "./ops-alerts";
import { type OutboxStageRow, reportOutboxStages } from "./outbox-analytics";

// The KakaoTalk relay outbox (host-kakaotalk-channel design 5 and 7, D5 and
// D7). The relay phone cannot be called, so it pulls: the imessage_send job
// freezes a KakaoTalk row's text and runs its checks as for any channel, then
// leaves it queued, and the relay claims it here.
//
// POST /kakaotalk/outbox/claim { postedRooms, replyableRooms?, locked } waits up to 25 seconds
// for one message and answers 204 when there is none. A claim hands out
// nothing while the relay is down (app.check_kakaotalk_relay). Otherwise it
// ends every lease past its 120 seconds as uncertain, then walks the chats in
// queue order, skipping a chat that holds a lease or whose next row still
// waits on its send job. The next row of a chat is checked again first: a row
// whose binding ended is suppressed (unlinked), an awaiting-approval summary
// whose proposal has a later version is suppressed (superseded), and a kind
// the relay cannot send is suppressed (unsupported). Every row is private, so
// it is handed out in reply mode only when its room is in postedRooms or in
// replyableRooms (rooms whose reply action the relay still holds). A bound
// chat with no posted notification gets the fixed nudge instead, at most once an
// hour and never while the phone is locked, and its content stays queued. The
// answer is { id, leaseToken, mode, roomId, displayName, text }; the lease
// token is kept only as its SHA-256.
//
// POST /kakaotalk/outbox/:id/result { leaseToken, outcome } is accepted once,
// with the current token, while the lease holds: accepted, failed and
// uncertain are final (and clear the sealed values); not_started puts the row
// back in the queue after a wait that holds its chat too: the short requeues
// (KAKAOTALK_REQUEUE_DELAYS_SECONDS), then the long retry
// (KAKAOTALK_RETRY_DELAYS_SECONDS) for up to KAKAOTALK_RETRY_HOURS, while it is
// still worth sending (retryEnd; host-kakaotalk-mac-relay design 10). A nudge
// is requeued at most three times, then failed, and a
// requeued nudge is claimed again before any new one (and suppressed once the
// host writes, since content then follows in reply mode). The heads of the
// chats are tried least recently served first, so one chat's backlog or
// failures never hold the others back. A report after the lease ended makes
// the row uncertain (if it is not already) and is refused with 409, as is a
// wrong token; an uncertain row is never sent again.
//
// POST /kakaotalk/heartbeat records the relay's latest state; a heartbeat with
// both services enabled clears the down state, and one with a disabled service
// records the alert at once.
//
// The Mac relay (host-kakaotalk-mac-relay) uses the same routes. Its bodies say
// "relay": "mac", and only the relay KAKAOTALK_ACTIVE_RELAY names may claim or
// beat; the other is answered 409 standby, and a claim hands out nothing until
// the last heartbeat came from the active relay (design 1). The Mac relay lists
// the 1:1 rooms it may send to as replyableRooms and the group rooms it is in
// as memberRooms. It never gets a nudge, and nothing while its screen is locked
// (designs 6 and 8). A room meeting's fixed line (group-chat-scheduling) goes
// to a group room as a group reply does, with no hour limit, and waits while
// the phone is active. A leave_room row is handed to it in leave mode while the
// room is in memberRooms, and is suppressed when the room is not, or while the
// phone is active (design 7). A result may carry reason wrong_room: the message
// landed in another room, which raises an alert (design 5).

export type ClaimedMessage = {
  readonly id: string;
  readonly leaseToken: string;
  readonly mode: "reply" | "nudge" | "leave";
  readonly roomId: string;
  readonly displayName: string | null;
  readonly text: string;
  // To the Mac relay, for a room line or a leave that answers a room message:
  // that message's log ID, which the room check looks for (group-chat-scheduling
  // design 10). A relay built before it ignores the field.
  readonly answersLogId?: string;
};

export type KakaoTalkOutboxDependencies = RelayDependencies & {
  // The canonical origin a review link on /app points to.
  readonly origin: string;
  // How long a claim waits for work, and how often it looks again.
  readonly claimWaitMs?: number;
  readonly pollMs?: number;
};

function outboxDependenciesFromEnvironment(): KakaoTalkOutboxDependencies {
  const relay = relayDependenciesFromEnvironment();
  return {
    config: relay.config,
    get db() {
      return relay.db;
    },
    origin: process.env.APP_ORIGIN?.trim() || "https://findmeatime.com",
    get tokenKey() {
      return relay.tokenKey;
    },
    get tokenKeys() {
      return relay.tokenKeys;
    },
  };
}

const ROOMS = z.array(z.string().regex(/^\d{1,40}$/)).max(3000);
const RELAY = z.enum(["android", "mac"]).default("android");
const claimBody = z
  .object({
    checkedRooms: ROOMS.optional(),
    groupRooms: ROOMS.optional(),
    labeledRooms: ROOMS.optional(),
    locked: z.boolean().optional(),
    memberRooms: ROOMS.optional(),
    postedRooms: ROOMS.optional(),
    relay: RELAY,
    replyableRooms: ROOMS.optional(),
  })
  .passthrough();
const resultBody = z
  .object({
    leaseToken: z.string().min(16).max(200),
    outcome: z.enum(["accepted", "failed", "uncertain", "not_started"]),
    reason: z.enum(["wrong_room"]).optional(),
  })
  .passthrough();
const heartbeatBody = z
  .object({
    accessibilityEnabled: z.boolean(),
    kakaoVersion: z.string().trim().min(1).max(40).nullable().optional(),
    listenerEnabled: z.boolean(),
    locked: z.boolean(),
    postedRooms: ROOMS.optional(),
    relay: RELAY,
    replyableRooms: ROOMS.optional(),
  })
  .passthrough();

// Kinds the relay has no way to send: a read mark, a button edit or answer, a
// contact card and a WhatsApp template.
const UNSUPPORTED: ReadonlySet<OutboxKind> = new Set(["signal", "contact_card", "template"]);

type OpenRow = {
  readonly id: string;
  readonly kind: OutboxKind;
  readonly state: "waiting" | "queued";
  readonly dedupe_key: string;
  readonly recipient_hash: string;
  readonly binding_id: string | null;
  readonly requester_binding_id: string | null;
  readonly host_account_id: string | null;
  readonly request_id: string | null;
  readonly recipient_ciphertext: string | null;
  readonly text_ciphertext: string | null;
  readonly sealed_key_id: string | null;
  readonly job_pending: boolean;
  // Recorded more than KAKAOTALK_STALE_MINUTES ago.
  readonly stale: boolean;
  // Retrying: the relay reported it not_started (design 10).
  readonly retrying: boolean;
  // Waited behind an earlier row of its chat that was retried after it was recorded.
  readonly held: boolean;
  // No longer worth sending by its rule (retryOver), read while retrying or held.
  readonly over: boolean;
  // A later part of a line whose part 1 ended as stale or retry_expired (firstPartLost).
  readonly lost: boolean;
  // Recorded more than KAKAOTALK_RETRY_HOURS ago.
  readonly expired: boolean;
};

async function suppress(tx: Transaction, id: string, category: string) {
  reportOutboxStages(
    tx,
    await tx<OutboxStageRow[]>`
      update app.imessage_outbox
      set state = 'suppressed', failure_category = ${category}, recipient_ciphertext = null, text_ciphertext = null,
          completed_at = now(), updated_at = now()
      where id = ${id} and state in ('waiting', 'queued')
      returning channel, kind, state, failure_category
    `,
  );
}

type EndedRow = { readonly id: string; readonly kind: OutboxKind; readonly recipient_hash: string };

// Leases that ended with no report: the message may have gone out (D5). The rows it ended.
export async function expireKakaoTalkLeases(q: Database | Transaction): Promise<readonly EndedRow[]> {
  const ended = await q<(EndedRow & OutboxStageRow)[]>`
    update app.imessage_outbox
    set state = 'uncertain', failure_category = 'lease_expired', lease_token_hash = null, lease_expires_at = null,
        recipient_ciphertext = null, text_ciphertext = null, completed_at = now(), updated_at = now()
    where channel = 'kakaotalk' and state = 'dispatching' and lease_expires_at <= now()
    returning id, kind, recipient_hash, channel, state, failure_category
  `;
  reportOutboxStages(q, ended);
  await noteFailingChats(q, ended.filter((row) => row.kind !== "nudge").map((row) => row.recipient_hash));
  return ended;
}

// A chat whose last KAKAOTALK_FAILING_STREAK messages that were handed out
// (accepted, failed or uncertain after at least one claim; nudges aside) all
// ended without landing (host-kakaotalk-mac-relay design 10). The operator
// snapshot lists it as kakaotalk_chat_failing; the error is logged once, when a
// row ending brings the streak to exactly that length, with the latest row's
// ID and nothing of the chat or its text.
async function noteFailingChats(q: Database | Transaction, chats: readonly string[]) {
  for (const chat of new Set(chats)) {
    const rows = await q<{ id: string; state: string }[]>`
      select id, state from app.imessage_outbox
      where channel = 'kakaotalk' and kind <> 'nudge' and recipient_hash = ${chat} and state in ('accepted', 'failed', 'uncertain')
        and claim_attempts > 0
      order by completed_at desc, id desc
      limit ${KAKAOTALK_FAILING_STREAK + 1}
    `;
    const landed = rows.findIndex((row) => row.state === "accepted");
    if ((landed === -1 ? rows.length : landed) === KAKAOTALK_FAILING_STREAK) {
      console.error("kakaotalk chat failing", { id: rows[0]!.id, streak: KAKAOTALK_FAILING_STREAK });
      alertAfterCommit(q, KAKAOTALK_ALERTS.chatFailing(rows[0]!.id, KAKAOTALK_FAILING_STREAK));
    }
  }
}

// The dedupe keys the retry rules read (host-kakaotalk-mac-relay design 10),
// as POSIX patterns the SQL below applies. A room line is a notice keyed
// group-room:. One keyed by a room meeting's ID is about that meeting
// (groups: the meeting, the line). A line sent as several messages
// (postRoomLine) is one row per part keyed <key>:<n>, recorded together a
// millisecond apart, and only part 1 carries limited: (groups: limited:, the
// key, the part).
const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
export const MEETING_LINE_PATTERN = `^${GROUP_ROOM_LINE_PREFIX}(${UUID_PATTERN}):([a-z-]+)`;
export const LINE_PART_PATTERN = `^${GROUP_ROOM_LINE_PREFIX}(${LIMITED_KEY})?(.+):([0-9]{1,3})$`;
// A room meeting's lines that say how it ended stay true after it ends.
export const FINAL_MEETING_LINES = ["cancelled", "confirmed", "ended", "lapsed"] as const;

// Part 1 of the line the row over the alias o is a later part of, as a
// fragment of a where clause over the alias p.
function firstPart(q: Transaction | Database) {
  return q`p.channel = 'kakaotalk' and p.recipient_hash = o.recipient_hash and p.id <> o.id
    and s.part[3]::int >= 2
    and p.dedupe_key in (${GROUP_ROOM_LINE_PREFIX} || s.part[2] || ':1', ${`${GROUP_ROOM_LINE_PREFIX}${LIMITED_KEY}`} || s.part[2] || ':1')
    and abs(extract(epoch from o.created_at - p.created_at) - (s.part[3]::int - 1) / 1000.0) < 0.0005`;
}

// Whether the row over the alias o is no longer worth sending by its rule
// (design 10), as a fragment:
// - recorded more than KAKAOTALK_RETRY_HOURS ago;
// - a reply or a line that answers a message (anything but a notice or a
//   leave, a limited room line or a later part of one, a room line keyed by
//   the message it answers), once KAKAOTALK_STALE_MINUTES old;
// - a room meeting's line other than how it ended, once that meeting is no
//   longer live, and a progress count once a later count was recorded;
// - a later part of a line whose part 1 ended as stale or retry_expired.
// How a meeting ended, a notice the service starts and a leave stay true.
function retryOver(q: Transaction | Database) {
  return q`(
    o.created_at <= now() - make_interval(hours => ${KAKAOTALK_RETRY_HOURS})
    or (o.created_at <= now() - make_interval(mins => ${KAKAOTALK_STALE_MINUTES}) and (
      o.kind not in ('notice', 'leave_room')
      or o.dedupe_key like ${`${GROUP_ROOM_LINE_PREFIX}${LIMITED_KEY}%`}
      or (o.dedupe_key like ${`${GROUP_ROOM_LINE_PREFIX}%`} and o.dedupe_key !~ ${MEETING_LINE_PATTERN})
      or exists (
        select 1 from (select regexp_match(o.dedupe_key, ${LINE_PART_PATTERN}) as part) s, app.imessage_outbox p
        where s.part is not null and ${firstPart(q)} and p.dedupe_key like ${`${GROUP_ROOM_LINE_PREFIX}${LIMITED_KEY}%`}
      )
    ))
    or exists (
      select 1 from (select regexp_match(o.dedupe_key, ${MEETING_LINE_PATTERN}) as line) m
      where m.line is not null and m.line[2] <> all(${[...FINAL_MEETING_LINES]}::text[]) and (
        not exists (
          select 1 from app.kakaotalk_room_meetings r where r.id = m.line[1]::uuid and r.ended_at is null and r.detached_at is null
        )
        or (m.line[2] = 'done' and exists (
          select 1 from app.imessage_outbox l
          where l.channel = 'kakaotalk' and l.recipient_hash = o.recipient_hash and l.kind = 'notice'
            and l.dedupe_key like (${GROUP_ROOM_LINE_PREFIX} || m.line[1] || ':done:%') and (l.created_at, l.id) > (o.created_at, o.id)
        ))
      )
    )
    or ${firstPartLost(q)}
  )`;
}

// Whether the row over the alias o is a later part of a line whose part 1
// ended as stale or retry_expired: it goes with it, waiting on retries or not,
// since part 2 of an introduction means nothing alone.
function firstPartLost(q: Transaction | Database) {
  return q`exists (
    select 1 from (select regexp_match(o.dedupe_key, ${LINE_PART_PATTERN}) as part) s, app.imessage_outbox p
    where s.part is not null and ${firstPart(q)}
      and p.state in ('failed', 'suppressed') and p.failure_category in ('stale', 'retry_expired')
  )`;
}

// Why a row that is retrying, or that waited behind a retried row, is no
// longer sent: retry_expired for a retrying row past KAKAOTALK_RETRY_HOURS,
// stale for one its rule no longer allows (retryOver); null while it is worth
// sending.
function retryEnd(row: OpenRow): "stale" | "retry_expired" | null {
  if (row.lost) return "stale";
  if (!row.over) return null;
  return row.retrying && row.expired ? "retry_expired" : "stale";
}

// Ends a row that is no longer worth sending: failed if the relay was handed
// it (it counts toward the chat's failing streak), otherwise suppressed. A
// leave that ends this way tells the room's host, as one reported failed does.
async function endRetry(tx: Transaction, keys: RoomPostKeys, row: OpenRow, category: "stale" | "retry_expired") {
  reportOutboxStages(
    tx,
    await tx<OutboxStageRow[]>`
      update app.imessage_outbox
      set state = ${row.retrying ? "failed" : "suppressed"}, failure_category = ${category}, recipient_ciphertext = null, text_ciphertext = null,
          completed_at = now(), updated_at = now()
      where id = ${row.id} and state in ('waiting', 'queued')
      returning channel, kind, state, failure_category
    `,
  );
  if (row.retrying) {
    alertAfterCommit(tx, KAKAOTALK_ALERTS.givenUp(row.id, category));
    await noteFailingChats(tx, [row.recipient_hash]);
  }
  await tellFailedLeaves(tx, keys, [row]);
}

// A leave that ended without leaving, reported failed or uncertain, out of
// retries, or with its lease run out (group-chat-scheduling design 9): the
// host of the room's meeting that is not over, live or detached, is told once
// in their linked conversation that the account is still in the room, and a
// member's next /kickout queues a new leave. A room with no such meeting has
// no host to tell. Nothing while room meetings are off.
async function tellFailedLeaves(tx: Transaction, keys: RoomPostKeys | undefined, rows: readonly EndedRow[]) {
  if (!keys || !roomMeetingsEnabled()) return;
  for (const row of rows) {
    if (row.kind !== "leave_room") continue;
    const [meeting] = await tx<{ id: string; host_account_id: string; purpose: string }[]>`
      select m.id, m.host_account_id, m.purpose from app.kakaotalk_room_meetings r
      join app.kakaotalk_groups g on g.id = r.group_id
      join app.group_meetings m on m.id = r.group_meeting_id
      where g.room_hash = ${row.recipient_hash} and r.ended_at is null
    `;
    if (!meeting) continue;
    const language = await hostConversationLanguage(tx, meeting.host_account_id);
    await noticeRoomHost(tx, keys, meeting.host_account_id, `${row.id}:leave-failed`, ROOM_HOST_NOTICES[language].leaveFailed(meeting.purpose, requestRef(meeting.id)));
  }
}

// An awaiting-approval summary of a version that a later proposal replaced.
async function superseded(tx: Transaction, row: OpenRow) {
  const match = /^notice:awaiting_approval:[0-9a-f-]{36}:v(\d+)$/.exec(row.dedupe_key);
  if (!match || !row.request_id) return false;
  const [later] = await tx`select 1 from app.proposals where request_id = ${row.request_id} and version > ${Number(match[1])} limit 1`;
  return Boolean(later);
}

// What the relay sends for a row: its text, or for a picture the relay cannot
// send, the same summary with a link to the view on /app (Q5).
async function textOf(tx: Transaction, deps: KakaoTalkOutboxDependencies, row: OpenRow, sealed: string) {
  const app = `${deps.origin.replace(/\/+$/, "")}/app`;
  const language = async (): Promise<ChannelLanguage> => (row.host_account_id ? hostConversationLanguage(tx, row.host_account_id) : "en");
  if (row.kind === "image") {
    const image = JSON.parse(sealed) as Omit<Extract<PhotonContent, { kind: "image" }>, "kind">;
    // A group join is answered in this chat, not on /app (group-scheduling).
    if (image.preview.group) return groupSlotText(image.preview, image.summary ?? null, image.language);
    const texts = channelReplies(image.language);
    return `${image.summary ?? texts.onboarding.slotSummary(image.preview)}\n\n${texts.kakaotalkSlotReview(`${deps.origin.replace(/\/+$/, "")}${SETUP_REVIEW_PATH}`)}`;
  }
  if (row.kind === "schedule_image") return channelReplies(await language()).kakaotalkSchedule(app);
  return openedWithButtons(row.kind, sealed).text;
}

// Leases the rows of one claim under one token. A row may have ended since
// the claim read it: the every-minute app.check_kakaotalk_relay runs outside
// the claim's lock and ends a retry that just passed 24 hours. When none of
// the rows can be leased the result is null and the caller skips the chat;
// when only some can, the claim fails as a whole rather than hand out part
// of a line.
async function lease(tx: Transaction, ids: readonly string[]) {
  const token = randomBytes(32).toString("base64url");
  const leased = await tx`
    update app.imessage_outbox
    set state = 'dispatching', dispatched_at = now(), lease_token_hash = ${leaseTokenHash(token)},
        lease_expires_at = now() + make_interval(secs => ${KAKAOTALK_LEASE_SECONDS}), claim_attempts = claim_attempts + 1, updated_at = now()
    where id = any(${ids}::uuid[]) and state in ('waiting', 'queued')
    returning id
  `;
  if (leased.length === ids.length) return token;
  if (leased.length > 0) throw new LeaseRaceError();
  return null;
}

// Some rows of one claim ended under it; the relay asks again.
class LeaseRaceError extends Error {
  constructor() {
    super("kakaotalk outbox rows ended during the claim");
  }
}

// One claim attempt in one transaction; null when nothing may be handed out now.
export type ClaimRooms = {
  // Rooms with a posted notification.
  readonly posted: ReadonlySet<string>;
  // Rooms whose reply action the relay still holds after KakaoTalk removed the
  // notification. A reply through a kept action works while the phone is locked.
  // From the Mac relay: the 1:1 rooms it may send to (host-kakaotalk-mac-relay
  // designs 5 and 6).
  readonly replyable: ReadonlySet<string>;
  // The relay that claims, and from the Mac relay the group rooms the account is in.
  readonly relay?: RelayKind;
  readonly member?: ReadonlySet<string>;
  // From the Mac relay: the group rooms it may send to, whose title picks them
  // and no other room (kakaotalk-group-conversations design 4).
  readonly group?: ReadonlySet<string>;
  // From a Mac relay whose helper can do the room check: the group rooms only
  // it reaches (no title, or one another room contains), for a room meeting's
  // fixed lines (group-chat-scheduling design 10).
  readonly checked?: ReadonlySet<string>;
  // From a Mac relay whose helper can do the room check: the 1:1 rooms it
  // reaches only by their exact chat-list label, because another room's names
  // contain theirs (host-kakaotalk-mac-relay design 5).
  readonly labeled?: ReadonlySet<string>;
};

// Whether a row the relay could not start still waits out its delay
// (kakaotalkRetryDelaySeconds: the short requeues, then the long retry, by the
// claims it had), as a fragment over the alias o. A row whose rule already
// ends it (retryOver) waits no longer: the claim ends it, so its chat's later
// rows are not held for nothing. A nudge is claimed again at once
// (claimKakaoTalkMessage).
const RETRY_DELAYS_SECONDS = [...KAKAOTALK_REQUEUE_DELAYS_SECONDS, ...KAKAOTALK_RETRY_DELAYS_SECONDS];

function backingOff(q: Transaction | Database) {
  return q`(case when coalesce(o.failure_category, '') = 'not_started' and o.state = 'queued' and o.kind <> 'nudge'
    and o.updated_at > now() - make_interval(secs => (${RETRY_DELAYS_SECONDS}::int[])[least(greatest(o.claim_attempts, 1), ${RETRY_DELAYS_SECONDS.length})])
    then not ${retryOver(q)} else false end)`;
}

// The open rows that head their chat: one per chat, skipping a chat that holds
// a lease. A head the relay could not start waits out its delay, and the chat
// with it, so the chat's later rows never go before it. The heads come least
// recently served chat first (by the chat's last hand-out in the past day),
// then oldest first, so a chat with a long backlog or one that keeps failing
// takes turns with the others instead of going before them
// (host-kakaotalk-mac-relay design 10), and a long quiet queue never hides
// newer chats. Whether a head waited behind a retried row (an earlier row of
// its chat, recorded at most a retry window before it, with two or more
// claims and ended after it was recorded) and whether its rule ends it are
// read for the heads only.
const HEAD_LIMIT = 200;

async function headRows(q: Transaction | Database, recipientHash: string | null = null) {
  return q<OpenRow[]>`
    select heads.*, h.held, r.over, r.lost from (
      select distinct on (o.recipient_hash)
             o.id, o.kind, o.state, o.dedupe_key, o.recipient_hash, o.binding_id, o.requester_binding_id, o.host_account_id, o.request_id,
             o.recipient_ciphertext, o.text_ciphertext, o.sealed_key_id, o.created_at,
             o.created_at < now() - make_interval(mins => ${KAKAOTALK_STALE_MINUTES}) as stale,
             o.created_at < now() - make_interval(hours => ${KAKAOTALK_RETRY_HOURS}) as expired,
             coalesce(o.failure_category, '') = 'not_started' as retrying,
             exists (
               select 1 from app.jobs j
               where j.kind = 'imessage_send' and j.dedupe_key = 'outbox:' || o.id::text and j.state in ('pending', 'running')
             ) as job_pending
      from app.imessage_outbox o
      where o.channel = 'kakaotalk' and o.kind <> 'nudge' and o.state in ('waiting', 'queued')
        and (${recipientHash}::text is null or o.recipient_hash = ${recipientHash})
        and not exists (
          select 1 from app.imessage_outbox l
          where l.channel = 'kakaotalk' and l.state = 'dispatching' and l.recipient_hash = o.recipient_hash
        )
      order by o.recipient_hash, o.created_at, o.id
    ) heads
    cross join lateral (
      select exists (
        select 1 from app.imessage_outbox p
        where p.channel = 'kakaotalk' and p.recipient_hash = heads.recipient_hash and p.kind <> 'nudge' and p.id <> heads.id
          and p.created_at <= heads.created_at and p.created_at > heads.created_at - make_interval(hours => ${KAKAOTALK_RETRY_HOURS + 1})
          and p.claim_attempts >= 2 and p.completed_at > heads.created_at
      ) as held
    ) h
    cross join lateral (
      select ${backingOff(q)} as backing_off,
             case when heads.retrying or h.held then ${retryOver(q)} else false end as over,
             case when heads.dedupe_key like ${`${GROUP_ROOM_LINE_PREFIX}%`} then ${firstPartLost(q)} else false end as lost
      from app.imessage_outbox o where o.id = heads.id
    ) r
    cross join lateral (
      select max(d.dispatched_at) as last_dispatch from app.imessage_outbox d
      where d.channel = 'kakaotalk' and d.recipient_hash = heads.recipient_hash and d.created_at > now() - interval '1 day'
    ) served
    where not r.backing_off
    order by served.last_dispatch nulls first, heads.created_at, heads.id
    limit ${HEAD_LIMIT}
  `;
}

// Whether any chat has a head row that may be handed out now; a cheap check,
// with no lock, that keeps an idle long poll from running the claim. Only a
// chat's head counts: rows queued behind a head that waits out its delay are
// no work until it ends (design 10).
export async function kakaotalkWorkWaiting(db: Database) {
  const [row] = await db<{ waiting: boolean }[]>`
    select exists (
      select 1 from (
        select distinct on (h.recipient_hash) h.id, h.state from app.imessage_outbox h
        where h.channel = 'kakaotalk' and h.kind <> 'nudge' and h.state in ('waiting', 'queued')
        order by h.recipient_hash, h.created_at, h.id
      ) heads
      join app.imessage_outbox o on o.id = heads.id
      where heads.state = 'queued' and not ${backingOff(db)}
        and not exists (
          select 1 from app.jobs j
          where j.kind = 'imessage_send' and j.dedupe_key = 'outbox:' || o.id::text and j.state in ('pending', 'running')
        )
        and not exists (
          select 1 from app.imessage_outbox l
          where l.channel = 'kakaotalk' and l.state = 'dispatching' and l.recipient_hash = o.recipient_hash
        )
    ) or exists (
      -- A requeued nudge whose chat has nothing left to send, which the claim suppresses.
      select 1 from app.imessage_outbox n
      where n.channel = 'kakaotalk' and n.kind = 'nudge' and n.state = 'queued'
        and not exists (
          select 1 from app.imessage_outbox c
          where c.channel = 'kakaotalk' and c.kind <> 'nudge' and c.recipient_hash = n.recipient_hash and c.state in ('waiting', 'queued')
        )
    ) or exists (
      select 1 from app.imessage_outbox where channel = 'kakaotalk' and state = 'dispatching' and lease_expires_at <= now()
    ) as waiting
  `;
  return row?.waiting === true;
}

export async function claimKakaoTalkMessage(
  deps: KakaoTalkOutboxDependencies,
  rooms: ClaimRooms,
  phoneLocked: boolean,
): Promise<ClaimedMessage | null> {
  return deps.db.begin(async (tx) => {
    // One relay claims at a time, so a chat never holds two leases.
    await tx`select pg_advisory_xact_lock(hashtextextended('app.kakaotalk_claim', 0))`;
    const [health] = await tx<{ cause: string | null; locked: boolean | null; relay_kind: string | null }[]>`
      select app.check_kakaotalk_relay() as cause,
             (select locked from app.kakaotalk_relay_heartbeats where relay = 'relay') as locked,
             (select relay_kind from app.kakaotalk_relay_heartbeats where relay = 'relay') as relay_kind
    `;
    if (health?.cause) return null;
    const relay = rooms.relay ?? "android";
    // After a switch of relays, nothing goes out before the new relay's first heartbeat.
    if (health?.relay_kind !== relay) return null;
    const locked = phoneLocked || health?.locked === true;
    await tellFailedLeaves(tx, deps, await expireKakaoTalkLeases(tx));
    // A locked Mac exposes no windows, so it can send nothing (host-kakaotalk-mac-relay design 8).
    if (relay === "mac" && locked) return null;

    // A requeued nudge whose chat has nothing left to send would wait forever.
    reportOutboxStages(
      tx,
      await tx<OutboxStageRow[]>`
        update app.imessage_outbox n
        set state = 'suppressed', failure_category = 'no_content', recipient_ciphertext = null, text_ciphertext = null,
            completed_at = now(), updated_at = now()
        where n.channel = 'kakaotalk' and n.kind = 'nudge' and n.state = 'queued'
          and not exists (
            select 1 from app.imessage_outbox c
            where c.channel = 'kakaotalk' and c.kind <> 'nudge' and c.recipient_hash = n.recipient_hash and c.state in ('waiting', 'queued')
          )
        returning n.channel, n.kind, n.state, n.failure_category
      `,
    );
    const heads = await headRows(tx);

    type Binding = { state: string; sender_name_ciphertext: string | null; sealed_key_id: string | null };
    type Checked =
      | { readonly status: "suppressed" }
      | { readonly status: "blocked" }
      | { readonly status: "ready"; readonly roomId: string; readonly sealed: string; readonly binding: Binding | undefined; readonly answers: string | null };
    // The claim-time checks of one row: suppressed (and the chat's next row
    // decides), blocked (the chat waits), or ready to hand out.
    const check = async (row: OpenRow): Promise<Checked> => {
      if (row.state === "waiting" || row.job_pending) return { status: "blocked" };
      // Only the Mac relay can leave a room (host-kakaotalk-mac-relay design 7).
      // A group chat's reply (marked by its dedupe key) goes only through the Mac
      // relay, and not at all once it is an hour old: a late answer out of
      // context is worse than none (kakaotalk-group-conversations design 4).
      // A room meeting's fixed line waits while the phone is active
      // (group-chat-scheduling design 10).
      const groupReply = row.kind === "turn" && row.dedupe_key.startsWith(GROUP_REPLY_PREFIX);
      if (row.dedupe_key.startsWith(GROUP_ROOM_LINE_PREFIX) && relay !== "mac") return { status: "blocked" };
      // A row that is retrying, or that waited behind a retried one, goes only
      // while it is still worth sending (design 10); otherwise the chat's next row decides.
      const ended = retryEnd(row);
      if (ended) {
        await endRetry(tx, deps, row, ended);
        return { status: "suppressed" };
      }
      if (UNSUPPORTED.has(row.kind) || ((row.kind === "leave_room" || groupReply) && relay !== "mac")) {
        await suppress(tx, row.id, "unsupported");
        return { status: "suppressed" };
      }
      let binding: Binding | undefined;
      if (row.binding_id) {
        [binding] = await tx<Binding[]>`
          select state, sender_name_ciphertext, sealed_key_id from app.imessage_bindings where id = ${row.binding_id}
        `;
        if (binding?.state !== "active") {
          await suppress(tx, row.id, "unlinked");
          return { status: "suppressed" };
        }
      }
      // A guest's chat (guest-kakaotalk-start) gets nothing once its binding ended.
      if (row.requester_binding_id) {
        const [guest] = await tx<{ state: string }[]>`select state from app.requester_imessage_bindings where id = ${row.requester_binding_id}`;
        if (guest?.state !== "active") {
          await suppress(tx, row.id, "unlinked");
          return { status: "suppressed" };
        }
      }
      if (await superseded(tx, row)) {
        await suppress(tx, row.id, "superseded");
        return { status: "suppressed" };
      }
      // A sample request's notice goes out only while the tutorial request is open.
      if (row.kind === "notice" && row.dedupe_key.startsWith(SAMPLE_NOTICE_PREFIX)) {
        const [sample] = row.request_id
          ? await tx`select 1 from app.requests where id = ${row.request_id} and is_sample and closed_at is null and expires_at > now()`
          : [];
        if (!sample) {
          await suppress(tx, row.id, "sample_finished");
          return { status: "suppressed" };
        }
      }
      const open = (ciphertext: string | null) =>
        ciphertext && row.sealed_key_id ? openToken(deps.tokenKeys, { ciphertext, keyId: row.sealed_key_id }, outboxSealContext(row.id)) : null;
      let roomId = "";
      let answers: string | null = null;
      let sealed: string | null = null;
      try {
        const recipient = JSON.parse(open(row.recipient_ciphertext) ?? "null") as { address?: string; answers?: unknown } | null;
        roomId = recipient?.address ?? "";
        answers = typeof recipient?.answers === "string" && /^\d{1,20}$/.test(recipient.answers) ? recipient.answers : null;
        sealed = open(row.text_ciphertext);
      } catch {
        roomId = "";
      }
      if (!roomId || sealed === null) {
        reportOutboxStages(
          tx,
          await tx<OutboxStageRow[]>`
            update app.imessage_outbox
            set state = 'failed', failure_category = 'unreadable', recipient_ciphertext = null, text_ciphertext = null,
                completed_at = now(), updated_at = now()
            where id = ${row.id}
            returning channel, kind, state, failure_category
          `,
        );
        return { status: "suppressed" };
      }
      return { answers, binding, roomId, sealed, status: "ready" };
    };
    // The answered message goes only to the Mac relay, which alone does the room check.
    const answering = (answers: string | null) => (relay === "mac" && answers ? { answersLogId: answers } : {});

    for (const head of heads) {
      // A suppressed row lets the chat's next row decide; a blocked one holds the chat.
      let row: OpenRow | undefined = head;
      let checked = await check(row);
      while (checked.status === "suppressed") {
        [row] = await headRows(tx, head.recipient_hash);
        if (!row) break;
        checked = await check(row);
      }
      if (!row || checked.status !== "ready") continue;
      const { answers, binding, roomId, sealed } = checked;

      if (row.kind === "leave_room") {
        // The account already left a room the Mac relay no longer lists.
        if (!rooms.member?.has(roomId)) {
          await suppress(tx, row.id, "not_member");
          continue;
        }
        const leaseToken = await lease(tx, [row.id]);
        if (leaseToken === null) continue;
        return { displayName: null, id: row.id, leaseToken, mode: "leave" as const, roomId, text: "", ...answering(answers) };
      }

      let name: string | null = null;
      if (binding?.sender_name_ciphertext && binding.sealed_key_id) {
        try {
          name = openToken(deps.tokenKeys, { ciphertext: binding.sender_name_ciphertext, keyId: binding.sealed_key_id }, bindingContext(row.binding_id!));
        } catch {
          name = null;
        }
      }

      const groupReply = row.kind === "turn" && row.dedupe_key.startsWith(GROUP_REPLY_PREFIX);
      if (groupReply && row.stale) {
        await suppress(tx, row.id, "stale");
        continue;
      }
      const roomLine = row.dedupe_key.startsWith(GROUP_ROOM_LINE_PREFIX);
      const toGroup = groupReply || roomLine;
      // A room meeting's line and a group's reply also go to a group only the
      // room check reaches (group-chat-scheduling design 10), while room
      // meetings are on.
      const groupRoom = rooms.group?.has(roomId) || (roomMeetingsEnabled() && rooms.checked?.has(roomId));
      // A 1:1 room the Mac relay reaches only by its exact chat-list label
      // (host-kakaotalk-mac-relay design 5) takes replies too.
      const directRoom = rooms.posted.has(roomId) || rooms.replyable.has(roomId) || (relay === "mac" && rooms.labeled?.has(roomId) === true);
      if (toGroup ? groupRoom : directRoom) {
        // The host wrote again, so a nudge still waiting for this chat has no point.
        reportOutboxStages(
          tx,
          await tx<OutboxStageRow[]>`
            update app.imessage_outbox
            set state = 'suppressed', failure_category = 'reply_posted', recipient_ciphertext = null, text_ciphertext = null,
                completed_at = now(), updated_at = now()
            where channel = 'kakaotalk' and kind = 'nudge' and recipient_hash = ${row.recipient_hash} and state = 'queued'
            returning channel, kind, state, failure_category
          `,
        );
        const ids = [row.id];
        const text = await textOf(tx, deps, row, sealed);
        const leaseToken = await lease(tx, ids);
        if (leaseToken === null) continue;
        return { displayName: name, id: row.id, leaseToken, mode: "reply" as const, roomId, text, ...(toGroup ? answering(answers) : {}) };
      }

      // No notification of this chat is posted: at most the fixed nudge, which
      // needs a bound chat's name, an unlocked phone and no nudge this hour; a
      // locked phone still sends replies through posted or kept actions. The
      // Mac relay never nudges: a room it does not list waits (host-kakaotalk-mac-relay design 6).
      if (relay === "mac" || !row.binding_id || !name || locked) continue;
      // A nudge the relay could not start is claimed again at once (design 5);
      // only the phone relay nudges, and content waits out its requeue delay.
      const [requeued] = await tx<{ id: string }[]>`
        select id from app.imessage_outbox
        where channel = 'kakaotalk' and kind = 'nudge' and recipient_hash = ${row.recipient_hash} and state = 'queued'
        order by created_at, id limit 1
      `;
      if (requeued) {
        const leaseToken = await lease(tx, [requeued.id]);
        if (leaseToken === null) continue;
        return { displayName: name, id: requeued.id, leaseToken, mode: "nudge" as const, roomId, text: KAKAOTALK_NUDGE_TEXT };
      }
      const [recent] = await tx`
        select 1 from app.imessage_outbox
        where channel = 'kakaotalk' and kind = 'nudge' and recipient_hash = ${row.recipient_hash}
          and created_at > now() - make_interval(mins => ${KAKAOTALK_NUDGE_MINUTES})
          and coalesce(failure_category, '') <> 'not_started'
        limit 1
      `;
      if (recent) continue;

      const [created] = await tx<{ id: string }[]>`select gen_random_uuid() as id`;
      const key = deps.tokenKeys.find((candidate) => candidate.id === row.sealed_key_id) ?? deps.tokenKey;
      const context = outboxSealContext(created!.id);
      await tx`
        insert into app.imessage_outbox
          (id, channel, kind, dedupe_key, host_account_id, binding_id, recipient_hash, recipient_ciphertext, text_ciphertext, sealed_key_id)
        values (${created!.id}, 'kakaotalk', 'nudge', ${`nudge:${row.id}:${created!.id}`}, ${row.host_account_id}, ${row.binding_id},
                ${row.recipient_hash}, ${sealToken(key, JSON.stringify({ address: roomId, spaceId: roomId }), context).ciphertext},
                ${sealToken(key, KAKAOTALK_NUDGE_TEXT, context).ciphertext}, ${key.id})
      `;
      reportOutboxStages(tx, [{ channel: "kakaotalk", failure_category: null, kind: "nudge", state: "queued" }]);
      const leaseToken = await lease(tx, [created!.id]);
      if (leaseToken === null) continue;
      return { displayName: name, id: created!.id, leaseToken, mode: "nudge" as const, roomId, text: KAKAOTALK_NUDGE_TEXT };
    }
    return null;
  });
}

export type ReportOutcome = "accepted" | "failed" | "uncertain" | "not_started";

// The relay's report on one claimed message; refused (with the row's state)
// unless it carries the current token while the lease holds. An uncertain
// report with reason wrong_room means the message landed in another room
// (host-kakaotalk-mac-relay design 5): it is recorded as relay_wrong_room, which
// the operator snapshot lists, and logged as an error. With keys, a leave that
// ends without leaving tells the room's host (tellFailedLeaves).
export async function reportKakaoTalkResult(db: Database, id: string, token: string, outcome: ReportOutcome, reason?: "wrong_room", keys?: RoomPostKeys) {
  return db.begin(async (tx) => {
    const [row] = await tx<
      { state: string; kind: OutboxKind; lease_token_hash: string | null; live: boolean; claim_attempts: number; recipient_hash: string; expired: boolean }[]
    >`
      select state, kind, lease_token_hash, lease_expires_at > now() as live, claim_attempts, recipient_hash,
             created_at < now() - make_interval(hours => ${KAKAOTALK_RETRY_HOURS}) as expired
      from app.imessage_outbox where id = ${id} and channel = 'kakaotalk'
      for update
    `;
    if (!row) return { accepted: false as const, state: "missing" };
    if (row.state !== "dispatching" || !row.lease_token_hash) return { accepted: false as const, state: row.state };
    if (!row.live) {
      await tellFailedLeaves(tx, keys, await expireKakaoTalkLeases(tx));
      return { accepted: false as const, state: "uncertain" };
    }
    if (!timingSafeEqual(Buffer.from(leaseTokenHash(token), "hex"), Buffer.from(row.lease_token_hash, "hex"))) {
      return { accepted: false as const, state: row.state };
    }

    // The report covers every row the claim leased under this token.
    const batch = (
      await tx<{ id: string }[]>`
        select id from app.imessage_outbox
        where channel = 'kakaotalk' and state = 'dispatching' and lease_token_hash = ${row.lease_token_hash}
        for update
      `
    ).map((leased) => leased.id);
    // Nothing was typed, so the row is sent again later: a nudge at most
    // KAKAOTALK_REQUEUES times, anything else until KAKAOTALK_RETRY_HOURS after
    // it was recorded (design 10), when the claim may still end it as stale.
    if (outcome === "not_started" && (row.kind === "nudge" ? row.claim_attempts <= KAKAOTALK_REQUEUES : !row.expired)) {
      await tx`
        update app.imessage_outbox
        set state = 'queued', failure_category = 'not_started', lease_token_hash = null, lease_expires_at = null, updated_at = now()
        where id = any(${batch}::uuid[])
      `;
      // Past the short requeues: logged once per row, by its ID only.
      if (row.kind !== "nudge" && row.claim_attempts === KAKAOTALK_REQUEUES + 1) {
        console.error("kakaotalk message moved to the long retry", { id });
        alertAfterCommit(tx, KAKAOTALK_ALERTS.longRetry(id, row.claim_attempts));
      }
      return { accepted: true as const, state: "queued" };
    }
    const state = outcome === "accepted" ? "accepted" : outcome === "uncertain" ? "uncertain" : "failed";
    const category =
      outcome === "accepted"
        ? null
        : outcome === "uncertain"
          ? reason === "wrong_room"
            ? "relay_wrong_room"
            : "relay_uncertain"
          : outcome === "not_started"
            ? row.kind === "nudge"
              ? "not_started"
              : "retry_expired"
            : "relay_failed";
    if (category === "relay_wrong_room") {
      console.error("kakaotalk relay sent to the wrong room", { id });
      alertAfterCommit(tx, KAKAOTALK_ALERTS.wrongRoom(id));
    }
    // A message given up once its retry window passed, as endRetry reports one.
    if (category === "retry_expired") alertAfterCommit(tx, KAKAOTALK_ALERTS.givenUp(id, category));
    reportOutboxStages(
      tx,
      await tx<OutboxStageRow[]>`
        update app.imessage_outbox
        set state = ${state}, failure_category = ${category}, lease_token_hash = null, lease_expires_at = null,
            recipient_ciphertext = null, text_ciphertext = null, completed_at = now(), updated_at = now()
        where id = any(${batch}::uuid[])
        returning channel, kind, state, failure_category
      `,
    );
    // The account left the group (group-chat-scheduling design 9): what still
    // waits for that room goes, so nothing stale is sent if it is invited back,
    // and the group is marked left, its context with it.
    if (row.kind === "leave_room" && state === "accepted") await leftRoom(tx, row.recipient_hash);
    if (row.kind === "leave_room" && state !== "accepted") await tellFailedLeaves(tx, keys, [{ id, kind: row.kind, recipient_hash: row.recipient_hash }]);
    if (state !== "accepted" && row.kind !== "nudge") await noteFailingChats(tx, [row.recipient_hash]);
    return { accepted: true as const, state };
  });
}

export type RelayHeartbeat = z.infer<typeof heartbeatBody>;

// Records the relay's latest heartbeat and answers whether the relay is up.
export async function recordKakaoTalkHeartbeat(db: Database, beat: RelayHeartbeat, keys?: RoomPostKeys) {
  return db.begin(async (tx) => {
    const healthy = beat.listenerEnabled && beat.accessibilityEnabled;
    await tx`
      insert into app.kakaotalk_relay_heartbeats as h
        (relay, received_at, listener_enabled, accessibility_enabled, locked, kakaotalk_version, posted_rooms, relay_kind)
      values ('relay', now(), ${beat.listenerEnabled}, ${beat.accessibilityEnabled}, ${beat.locked}, ${beat.kakaoVersion ?? null},
              ${(beat.relay === "mac" ? beat.replyableRooms : beat.postedRooms)?.length ?? 0}, ${beat.relay})
      on conflict (relay) do update
      set received_at = excluded.received_at, relay_kind = excluded.relay_kind, listener_enabled = excluded.listener_enabled,
          accessibility_enabled = excluded.accessibility_enabled, locked = excluded.locked,
          kakaotalk_version = excluded.kakaotalk_version, posted_rooms = excluded.posted_rooms,
          down_since = case when ${healthy} then null else h.down_since end,
          down_cause = case when ${healthy} then null else h.down_cause end,
          down_alerted_at = case when ${healthy} then null else h.down_alerted_at end
    `;
    await tellFailedLeaves(tx, keys, await expireKakaoTalkLeases(tx));
    const [health] = await tx<{ cause: string | null }[]>`select app.check_kakaotalk_relay() as cause`;
    return { cause: health?.cause ?? null };
  });
}

function parse<T>(schema: z.ZodType<T>, body: string): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(body));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function receiveKakaoTalkClaim(request: Request, load: () => KakaoTalkOutboxDependencies = outboxDependenciesFromEnvironment) {
  const deps = load();
  const verified = await authenticateRelay(request, "outbox", deps);
  if ("refusal" in verified) return verified.refusal;
  const body = parse(claimBody, verified.body);
  if (!body) return relayAnswer(400);
  if (body.relay !== deps.config.activeRelay) return relayAnswer(409, { status: "standby" });

  // A reply may go to a room with a posted notification or one whose reply action the relay still holds.
  const rooms = {
    checked: new Set(body.checkedRooms ?? []),
    group: new Set(body.groupRooms ?? []),
    labeled: new Set(body.labeledRooms ?? []),
    member: new Set(body.memberRooms ?? []),
    posted: new Set(body.postedRooms ?? []),
    relay: body.relay,
    replyable: new Set(body.replyableRooms ?? []),
  };
  const deadline = Date.now() + (deps.claimWaitMs ?? KAKAOTALK_CLAIM_WAIT_MS);
  for (;;) {
    // An idle poll only looks for work; the claim's lock and checks run when there is some.
    const claimed = (await kakaotalkWorkWaiting(deps.db)) ? await claimKakaoTalkMessage(deps, rooms, body.locked === true) : null;
    if (claimed) return relayAnswer(200, claimed);
    if (Date.now() + (deps.pollMs ?? 1_000) > deadline) return relayAnswer(204);
    await sleep(deps.pollMs ?? 1_000);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function receiveKakaoTalkResult(request: Request, id: string, load: () => RelayDependencies = relayDependenciesFromEnvironment) {
  const deps = load();
  const verified = await authenticateRelay(request, "outbox", deps);
  if ("refusal" in verified) return verified.refusal;
  if (!UUID.test(id)) return relayAnswer(404);
  const body = parse(resultBody, verified.body);
  if (!body) return relayAnswer(400);

  const result = await reportKakaoTalkResult(deps.db, id.toLowerCase(), body.leaseToken, body.outcome, body.reason, deps);
  if (result.state === "missing") return relayAnswer(404);
  return relayAnswer(result.accepted ? 200 : 409, { state: result.state });
}

export async function receiveKakaoTalkHeartbeat(request: Request, load: () => RelayDependencies = relayDependenciesFromEnvironment) {
  const deps = load();
  const verified = await authenticateRelay(request, "outbox", deps);
  if ("refusal" in verified) return verified.refusal;
  const body = parse(heartbeatBody, verified.body);
  if (!body) return relayAnswer(400);
  if (body.relay !== deps.config.activeRelay) return relayAnswer(409, { status: "standby" });

  const { cause } = await recordKakaoTalkHeartbeat(deps.db, body, deps);
  if (cause) console.warn("kakaotalk relay down", { cause });
  return relayAnswer(200, cause ? { cause, status: "down" } : { status: "up" });
}

// After an accepted leave: the room's other open rows are suppressed with
// their sealed values cleared, and the group is marked left.
async function leftRoom(tx: Transaction, roomHash: string) {
  reportOutboxStages(
    tx,
    await tx<OutboxStageRow[]>`
      update app.imessage_outbox
      set state = 'suppressed', failure_category = 'room_left', recipient_ciphertext = null, text_ciphertext = null,
          completed_at = now(), updated_at = now()
      where channel = 'kakaotalk' and recipient_hash = ${roomHash} and state in ('waiting', 'queued')
      returning channel, kind, state, failure_category
    `,
  );
  const [group] = await tx<{ id: string }[]>`
    update app.kakaotalk_groups set left_at = coalesce(left_at, now()) where room_hash = ${roomHash} returning id
  `;
  if (!group) return;
  await tx`delete from app.kakaotalk_group_messages where group_id = ${group.id}`;
  // A meeting still bound to the room goes on through its link, detached as a
  // /kickout leaves it (group-chat-scheduling design 9): no later call or line
  // treats it as bound to a room the account is no longer in (issue #706).
  await tx`
    update app.kakaotalk_room_meetings set detached_at = now(), updated_at = now()
    where group_id = ${group.id} and ended_at is null and group_meeting_id is not null and detached_at is null
  `;
}

// A leave row's sealed text: a marker, never sent (a sealed empty string does not open).
const LEAVE_MARKER = "leave_room";

// Queues a request for the Mac relay to leave a group room
// (host-kakaotalk-mac-relay design 7). It carries no message text; the group change
// creates it for /kickout. The row is queued at once, with no send job, and the
// claim decides whether it goes out. A repeated dedupe key records nothing new.
// after names a row of the same room recorded in the same transaction that
// must go first, such as the goodbye: rows of one transaction share their
// creation time, and the claim orders a room's rows by it.
export async function queueKakaoTalkLeave(
  db: Database | Transaction,
  tokenKey: TokenKey,
  roomId: string,
  dedupeKey: string,
  options: { readonly after?: string | null; readonly answersLogId?: string | null } = {},
) {
  if (!/^\d{1,40}$/.test(roomId)) throw new Error("A KakaoTalk room ID is a decimal number.");
  const [created] = await db<{ id: string }[]>`select gen_random_uuid() as id`;
  const id = created!.id;
  const context = outboxSealContext(id);
  // The /kickout it answers, for the room check of a group the name rule cannot address.
  const recipient = { address: roomId, spaceId: roomId, ...(options.answersLogId ? { answers: options.answersLogId } : {}) };
  const [row] = await db<{ id: string }[]>`
    insert into app.imessage_outbox (id, channel, kind, dedupe_key, recipient_hash, recipient_ciphertext, text_ciphertext, sealed_key_id, created_at)
    values (${id}, 'kakaotalk', 'leave_room', ${dedupeKey}, ${channelHash(tokenKey, "kakaotalk", "space", roomId)},
            ${sealToken(tokenKey, JSON.stringify(recipient), context).ciphertext},
            ${sealToken(tokenKey, LEAVE_MARKER, context).ciphertext}, ${tokenKey.id},
            coalesce((select created_at + interval '1 millisecond' from app.imessage_outbox where id = ${options.after ?? null}::uuid), now()))
    on conflict (kind, dedupe_key) do nothing
    returning id
  `;
  if (row) reportOutboxStages(db, [{ channel: "kakaotalk", failure_category: null, kind: "leave_room", state: "queued" }]);
  return row?.id ?? null;
}
