import type { Queryable, Transaction } from "./database";
import { activeBindingOfHost, bindingRecipient } from "./imessage-links";
import { recordOutbound } from "./imessage-outbox";
import { GROUP_ROOM_LINE_PREFIX, groupContext } from "./kakaotalk-groups";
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
// the reply (imessage-outbox.ts, fixed_reply).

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

// Records one fixed line for the group's room, once per key; nothing for a
// group the account left. With inputId, the line replaces the model's reply to
// that call.
export async function postRoomLine(
  tx: Transaction,
  keys: RoomPostKeys,
  groupId: string,
  key: string,
  text: string,
  options: { readonly inputId?: string | null; readonly suppressedAs?: string } = {},
) {
  const room = await roomRecipient(tx, keys, groupId);
  if (!room) return false;
  await recordOutbound(tx, {
    channel: "kakaotalk",
    dedupeKey: `${ROOM_LINE_KEY}${key}`,
    ...(options.inputId ? { inputId: options.inputId } : {}),
    // Recorded and never sent: it still counts as the line it stands for.
    ...(options.suppressedAs ? { suppressedAs: options.suppressedAs } : {}),
    kind: "notice",
    recipient: { address: room.roomId, spaceId: room.roomId },
    recipientHash: room.roomHash,
    text,
    tokenKey: keys.tokenKey,
  });
  return true;
}

// The room ID of a group, for the leave request.
export async function roomIdOf(tx: Transaction, keys: Pick<RoomPostKeys, "tokenKeys">, groupId: string) {
  return (await roomRecipient(tx, keys, groupId))?.roomId ?? null;
}

// A notice to a host in their linked conversation, once per key; nothing for
// a host with no active binding (group-scheduling sends a host notices only
// there).
export async function noticeRoomHost(tx: Transaction, keys: RoomPostKeys, hostAccountId: string, key: string, text: string) {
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
// task 2.1; no trigger does it). Returns the binding as it was, or null when
// the meeting has none that is open.
export async function endRoomBinding(tx: Transaction, groupMeetingId: string) {
  const [row] = await tx<RoomBinding[]>`
    update app.kakaotalk_room_meetings set ended_at = now(), updated_at = now()
    where group_meeting_id = ${groupMeetingId} and ended_at is null
    returning id, group_id, group_meeting_id, detached_at is not null as detached
  `;
  return row ?? null;
}
