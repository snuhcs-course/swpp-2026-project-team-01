import type { Queryable, Transaction } from "./database";
import { activeBindingOfHost, bindingRecipient } from "./imessage-links";
import { recordOutbound } from "./imessage-outbox";
import { answeredLogId, dropGroupContext, GROUP_ROOM_LINE_PREFIX, groupContext } from "./kakaotalk-groups";

export { answeredLogId };
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import { openToken, type TokenKey } from "./token-encryption";

// Posting about a room meeting (group-chat-scheduling design 5 to 9): the fixed
// lines to the KakaoTalk group's room, the room binding of a meeting, and the
// notices to the meeting's host in their own linked conversation. Every line's
// text is built by ROOM_LINES (channel-texts.ts), which cleans what people
// chose; this module only records it.
//
// A room line is an outbox notice whose dedupe key starts with "group-room:"
// (GROUP_ROOM_LINE_PREFIX): the relay claim hands it, like a group reply, only
// to the Mac relay for a room it may post in, and keeps it waiting while the
// phone is active (design 10). A line recorded for a call's input (inputId)
// stands in for the model's own reply to that call: the send job suppresses
// the reply (imessage-outbox.ts, fixed_reply). A line that answers a room
// message (a call or a command) keeps that message's log ID with its sealed
// recipient, so the Mac relay can post it in a room the name rule cannot
// address only in the window that shows that message (the room check).

export type RoomPostKeys = {
  // The key new rows are sealed with.
  readonly tokenKey: TokenKey;
  // The keys a sealed room ID may be opened with.
  readonly tokenKeys: readonly TokenKey[];
};

// A dedupe key's prefix for a room line.
export const ROOM_LINE_KEY = GROUP_ROOM_LINE_PREFIX;
// A host notice's dedupe key prefix: never a room line's.
const HOST_NOTICE_KEY = "room-host:";

// The room's ID, or null for a group the account left or whose sealed ID no
// longer opens: nothing can be posted there.
async function roomRecipient(tx: Transaction, keys: Pick<RoomPostKeys, "tokenKeys">, groupId: string) {
  const [group] = await tx<{ room_hash: string; room_ciphertext: string; sealed_key_id: string; left_at: Date | null }[]>`
    select room_hash, room_ciphertext, sealed_key_id, left_at from app.kakaotalk_groups where id = ${groupId}
  `;
  if (!group || group.left_at) return null;
  try {
    const roomId = openToken(keys.tokenKeys, { ciphertext: group.room_ciphertext, keyId: group.sealed_key_id }, groupContext(groupId));
    return { roomHash: group.room_hash, roomId };
  } catch {
    return null;
  }
}

// The lines that carry no result of their own (refusals, reposts, asks and
// acknowledgements) are "limited": a room gets at most ROOM_LIMITED_LINES of
// them in ROOM_LIMITED_MINUTES, so no command, call or stop and re-attach
// loop can make the account flood a room. A limited line over the budget is
// recorded suppressed, so it still stands in for the model's reply and nothing
// is sent. The lines that carry a result (the claim link, the claimed line,
// the introduction, the options, the confirmation, the cancel, the goodbye,
// the lapses and the progress lines, which have throttles of their own) are
// never limited.
export const ROOM_LIMITED_LINES = 3;
export const ROOM_LIMITED_MINUTES = 10;
export const LIMITED_KEY = "limited:";

// The limited lines a room was sent in the last ROOM_LIMITED_MINUTES.
async function limitedLinesSent(q: Queryable, roomHash: string, now: (() => number) | undefined) {
  const since = new Date((now ?? Date.now)() - ROOM_LIMITED_MINUTES * 60_000);
  const [recent] = await q<{ count: number }[]>`
    select count(*)::int as count from app.imessage_outbox
    where recipient_hash = ${roomHash} and kind = 'notice' and state <> 'suppressed'
      and dedupe_key like ${`${ROOM_LINE_KEY}${LIMITED_KEY}%`} and created_at > ${since}
  `;
  return recent?.count ?? 0;
}

// Whether a room can still be sent a limited line: a call that would replace
// a meeting checks it first, since its line counts toward the budget
// (group-chat-scheduling design 12) and a replacement whose line is
// suppressed would close the old link with no new one posted.
export async function roomBudgetLeft(q: Queryable, groupId: string, now?: () => number) {
  const [group] = await q<{ room_hash: string }[]>`select room_hash from app.kakaotalk_groups where id = ${groupId}`;
  return group ? (await limitedLinesSent(q, group.room_hash, now)) < ROOM_LIMITED_LINES : false;
}

// Records one fixed line for the group's room, once per key; nothing for a
// group the account left. With inputId, the line replaces the model's reply to
// that call. answers is the receipt of the room message the line answers (a
// command's); a line for a call's input answers that call. now is the clock
// the limited budget is counted by.
//
// A line given as several texts (a meeting's introduction, design 13) is one
// line sent as that many messages: each is its own row, keyed `<key>:<n>` from
// 1, recorded in this transaction in order (sequence), so the relay, which
// takes a room's rows oldest first and one at a time, posts them in order and
// a retry records none twice. All carry the same answered message: after the
// first lands, the room check of the next one expects the account's own
// messages after it, as the window shows them. Toward the room's limited
// budget the line counts once: it is checked once, only the first message is
// marked limited, and over the budget every message is recorded suppressed.
export async function postRoomLine(
  tx: Transaction,
  keys: RoomPostKeys,
  groupId: string,
  key: string,
  text: string | readonly string[],
  options: {
    readonly inputId?: string | null;
    readonly answers?: string | null;
    readonly suppressedAs?: string;
    readonly limited?: boolean;
    readonly now?: () => number;
  } = {},
) {
  // Room meetings off (KAKAOTALK_ROOM_MEETINGS): no room line at all.
  if (!roomMeetingsEnabled()) return false;
  const room = await roomRecipient(tx, keys, groupId);
  if (!room) return false;
  let suppressedAs = options.suppressedAs;
  if (options.limited && !suppressedAs && (await limitedLinesSent(tx, room.roomHash, options.now)) >= ROOM_LIMITED_LINES) suppressedAs = "room_budget";
  const answersLogId = suppressedAs ? null : await answeredLogId(tx, room.roomId, options);
  const parts = typeof text === "string" ? [{ key, text }] : text.map((part, index) => ({ key: `${key}:${index + 1}`, text: part }));
  for (const [index, part] of parts.entries()) {
    await recordOutbound(tx, {
      answersLogId,
      channel: "kakaotalk",
      dedupeKey: `${ROOM_LINE_KEY}${options.limited && index === 0 ? LIMITED_KEY : ""}${part.key}`,
      ...(options.inputId ? { inputId: options.inputId } : {}),
      // Recorded and never sent: it still counts as the line it stands for.
      ...(suppressedAs ? { suppressedAs } : {}),
      kind: "notice",
      recipient: { address: room.roomId, spaceId: room.roomId },
      recipientHash: room.roomHash,
      sequence: index,
      text: part.text,
      tokenKey: keys.tokenKey,
    });
  }
  return !suppressedAs;
}

// Whether a call's input already has its fixed line in this room (posted or
// suppressed): every other tool call of that turn changes and posts nothing.
// The caller holds the room's group row (lockRoom), so two tool calls of one
// turn cannot both pass.
export async function answeredAlready(q: Queryable, groupId: string, inputId: string) {
  const [row] = await q`
    select 1 from app.imessage_outbox o join app.kakaotalk_groups g on g.room_hash = o.recipient_hash
    where g.id = ${groupId} and o.input_id = ${inputId} and o.kind = 'notice' and o.dedupe_key like ${`${ROOM_LINE_KEY}%`}
    limit 1
  `;
  return row !== undefined;
}

// The room's group row, locked: the first lock any room-meeting write takes,
// before the room's start or binding row and then the meeting (one order
// everywhere, design 7). Null for a group the account left.
export async function lockRoom(tx: Transaction, groupId: string) {
  const [row] = await tx<{ id: string; room_hash: string; open_chat: boolean | null; member_count: number | null }[]>`
    select id, room_hash, open_chat, member_count from app.kakaotalk_groups where id = ${groupId} and left_at is null for update
  `;
  return row ?? null;
}

// The open start or binding row of a meeting's room, locked, taken before the
// meeting's own row by whatever locks the meeting first (a booking, a lapse,
// the close), so that the room's commands, which lock the room row and then
// the meeting, never wait on them the other way round.
export async function lockRoomOf(tx: Transaction, groupMeetingId: string) {
  await tx`select 1 from app.kakaotalk_room_meetings where group_meeting_id = ${groupMeetingId} and ended_at is null for update`;
}

// The room ID of a group, for the leave request.
export async function roomIdOf(tx: Transaction, keys: Pick<RoomPostKeys, "tokenKeys">, groupId: string) {
  return (await roomRecipient(tx, keys, groupId))?.roomId ?? null;
}

// A notice to a host in their linked conversation, once per key; nothing for
// a host with no active binding (group-scheduling sends a host notices only
// there), or for a meeting with no host (group-chat-scheduling design 12).
export async function noticeRoomHost(tx: Transaction, keys: RoomPostKeys, hostAccountId: string | null, key: string, text: string) {
  if (hostAccountId === null) return false;
  const binding = await activeBindingOfHost(tx, hostAccountId);
  if (!binding) return false;
  await recordOutbound(tx, {
    bindingId: binding.id,
    dedupeKey: `${HOST_NOTICE_KEY}${key}`,
    hostAccountId,
    kind: "notice",
    recipient: bindingRecipient(keys.tokenKeys, binding),
    recipientHash: binding.sender_hash,
    text,
    tokenKey: keys.tokenKey,
  });
  return true;
}

// ---------------------------------------------------------------------------
// The room binding (design 1): the kakaotalk_room_meetings row that names a
// meeting. It is live while detached_at is null, and over once ended_at is set.

export type RoomBinding = {
  readonly id: string;
  readonly group_id: string;
  readonly group_meeting_id: string;
  readonly detached: boolean;
};

// A room meeting row's sealed values (the organizer's name, a claim link) are
// sealed to the row.
export function roomMeetingContext(id: string) {
  return `kakaotalk_room_meeting:${id}`;
}

// The organizer's KakaoTalk name a binding that has not ended holds (design
// 27), as their call gave it, for the room's lines that say who confirms,
// closes or cancels; they clean it (roomName). Null for a binding from before
// the name was kept, or one that cannot be opened: the lines then say
// "모임을 부른 분". Only room lines and the group conversation's status tool
// read it; it never goes to a host's chat, a page, analytics or a log.
export async function roomOrganizerName(q: Queryable, keys: Pick<RoomPostKeys, "tokenKeys">, bindingId: string) {
  const [row] = await q<{ organizer_name_ciphertext: string | null; sealed_key_id: string | null }[]>`
    select organizer_name_ciphertext, sealed_key_id from app.kakaotalk_room_meetings where id = ${bindingId} and ended_at is null
  `;
  if (!row?.organizer_name_ciphertext || !row.sealed_key_id) return null;
  try {
    return openToken(keys.tokenKeys, { ciphertext: row.organizer_name_ciphertext, keyId: row.sealed_key_id }, roomMeetingContext(bindingId));
  } catch {
    return null;
  }
}

// The binding of a meeting that has not ended, live or detached.
export async function roomBindingOf(q: Queryable, groupMeetingId: string, options: { readonly lock?: boolean } = {}) {
  const [row] = await q<RoomBinding[]>`
    select id, group_id, group_meeting_id, detached_at is not null as detached from app.kakaotalk_room_meetings
    where group_meeting_id = ${groupMeetingId} and ended_at is null
    ${options.lock ? q`for update` : q``}
  `;
  return row ?? null;
}

// Ends a meeting's binding when the meeting is booked, cancelled or lapses:
// whatever books or cancels a bound meeting ends its binding (directive of
// task 2.1; no trigger does it), and the room's kept context goes with it
// (group-chat-scheduling design 13). Returns the binding as it was, or null
// when the meeting has none that is open.
export async function endRoomBinding(tx: Transaction, groupMeetingId: string) {
  const [row] = await tx<RoomBinding[]>`
    update app.kakaotalk_room_meetings set ended_at = now(), organizer_name_ciphertext = null, updated_at = now()
    where group_meeting_id = ${groupMeetingId} and ended_at is null
    returning id, group_id, group_meeting_id, detached_at is not null as detached
  `;
  if (row) await dropGroupContext(tx, row.group_id);
  return row ?? null;
}
