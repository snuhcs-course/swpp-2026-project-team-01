import { createHash, randomUUID } from "node:crypto";
import { getChatMessageLengthError } from "../contracts/chat-message";
import { admitConversationInput, AdmissionLimitError } from "./conversation-admission";
import {
  AGENT_VERSION,
  ConversationInputError,
  type ConversationDependencies,
  deliverNext,
  latestSession,
  type SessionRow,
  withPrincipalAuthority,
} from "./conversations";
import type { Queryable, Transaction } from "./database";
import { recordOutbound } from "./imessage-outbox";
import { publishJob } from "./jobs";
import type { KakaoTalkRoomFacts } from "./kakaotalk";
import { signInternalBearer } from "./internal-bearer";
import { type Principal, sessionIdHash } from "./model-limits";
import { channelHash } from "./photon-receiver";
import { protectInput, redactCredentials, sameProtectedInput } from "./redaction";
import type { SessionPrincipal } from "./setup-tools";
import { openToken, sealToken, type TokenKey } from "./token-encryption";

// KakaoTalk group chats (kakaotalk-group-conversations). The Mac relay
// forwards every member's text from every group the product's account is in.
// Each group is its own principal (kakaotalk_group) with one group_chat
// discussion, owned by no host, whose sessions get only the room meeting
// tools of group-chat-scheduling (agent/tools/group-chat.ts; design 2).
//   - A message that does not call the assistant is kept, sealed, as context
//     for 24 hours, and runs no model (design 3). A call keeps its own facts
//     the same way while its turn runs, never as context (keepCall).
//   - A message that calls it (starts with "@", or names the account or the
//     assistant, KAKAOTALK_GROUP_NAMES) becomes one input: the context since the
//     last call, then the calling message, each line with its sender's name. The
//     reply waits for that turn and goes to the group (design 4).
//   - At most KAKAOTALK_GROUP_DAILY_REPLIES calls a group and
//     KAKAOTALK_GROUPS_DAILY_REPLIES calls across groups are answered in 24
//     hours, a call that starts a room meeting before the model
//     (ROOM_CALL_JOB, group-chat-scheduling design 13) included; beyond them a
//     call is kept as context. Model costs are charged to the group as
//     anonymous work (design 5).
//   - Calls in a burst are answered together (design 9): a call that comes
//     while the group's last input is still waiting for its turn joins that
//     input instead of starting its own, and a new input waits
//     KAKAOTALK_GROUP_BATCH_SECONDS after its first call before its turn
//     starts (GROUP_TURN_JOB), so the calls of a burst get one reply.

type Environment = Readonly<Record<string, string | undefined>>;

// The product account's KakaoTalk name, Thyme since 2026-11-30
// (group-chat-scheduling design 13), and its earlier name in English and
// Korean, which still call it. A deployment whose account name carries a
// suffix, such as "Thyme(dev)", lists it in KAKAOTALK_GROUP_NAMES.
export const GROUP_NAMES = ["Thyme", "TimeRabbit", "타임래빗"];
export const GROUP_DAILY_REPLIES = 30;
export const GROUPS_DAILY_REPLIES = 300;
// Greetings when the account is invited, across every group in 24 hours
// (group-chat-scheduling design 14): anyone can make groups, and each greeting
// costs the Mac relay seconds of window automation. KAKAOTALK_GREETINGS_DAILY.
export const GREETINGS_DAILY = 30;
// How long a group's new input waits after its first call before its turn
// starts, so the calls of a burst share one reply (design 9). Five seconds
// covers a member's quick follow-up and two members calling at once, and adds
// little to a reply that takes the model and the relay ten seconds or more;
// calls that come while a turn runs join the next input whatever the window.
// KAKAOTALK_GROUP_BATCH_SECONDS, at most MAX_GROUP_BATCH_SECONDS.
export const GROUP_BATCH_SECONDS = 5;
export const MAX_GROUP_BATCH_SECONDS = 30;
export const GROUP_CONTEXT_HOURS = 24;
export const GROUP_CONTEXT_MESSAGES = 30;
export const GROUP_PREFIX = "[KakaoTalk group]";

export type GroupSettings = {
  readonly names: readonly string[];
  readonly groupDailyReplies: number;
  readonly groupsDailyReplies: number;
  readonly greetingsDaily: number;
  readonly batchSeconds: number;
};

function count(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return value?.trim() && Number.isInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

export function groupSettings(env: Environment = process.env): GroupSettings {
  const names = (env.KAKAOTALK_GROUP_NAMES ?? "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return {
    batchSeconds: Math.min(count(env.KAKAOTALK_GROUP_BATCH_SECONDS, GROUP_BATCH_SECONDS), MAX_GROUP_BATCH_SECONDS),
    groupDailyReplies: count(env.KAKAOTALK_GROUP_DAILY_REPLIES, GROUP_DAILY_REPLIES),
    groupsDailyReplies: count(env.KAKAOTALK_GROUPS_DAILY_REPLIES, GROUPS_DAILY_REPLIES),
    greetingsDaily: count(env.KAKAOTALK_GREETINGS_DAILY, GREETINGS_DAILY),
    names: names.length > 0 ? names : GROUP_NAMES,
  };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Particles that may follow a Korean name when it is called ("타임래빗아",
// "타임래빗한테"); a Korean name followed by anything else, or preceded by a
// Hangul syllable, is part of another word.
const PARTICLES = ["", "야", "아", "님", "씨", "한테", "에게", "께", "랑", "이랑", "는", "은", "가", "이", "도", "요"];
const HANGUL = /[\uac00-\ud7a3]/;

function namesKorean(text: string, name: string) {
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    if (at > 0 && HANGUL.test(text[at - 1]!)) continue;
    const rest = text.slice(at + name.length);
    const particle = PARTICLES.find((candidate) => rest.startsWith(candidate) && !HANGUL.test(rest[candidate.length] ?? ""));
    if (particle !== undefined) return true;
  }
  return false;
}

function namesLatin(text: string, name: string) {
  return new RegExp(`(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])`, "i").test(text);
}

// Whether a message calls the assistant: it names the account or the assistant,
// with or without "@" in front. A Latin name counts only as a whole word, and
// an "@" before someone else's name ("@김철수") calls no one.
export function callsAssistant(text: string, names: readonly string[] = GROUP_NAMES) {
  const trimmed = text.trim();
  return names.some((name) => (/^[\x20-\x7e]+$/.test(name) ? namesLatin(trimmed, name) : namesKorean(trimmed, name)));
}

export const groupContext = (groupId: string) => `kakaotalk_group:${groupId}`;
export const groupMessageContext = (messageId: string) => `kakaotalk_group_message:${messageId}`;

// The group of a room, created on its first message and committed at once, so
// the conversation's own transaction sees it; null once the account left it.
export async function groupOfRoom(db: Queryable, tokenKey: TokenKey, roomId: string) {
  const roomHash = channelHash(tokenKey, "kakaotalk", "space", roomId);
  const fresh = randomUUID();
  await db`
    insert into app.kakaotalk_groups (id, room_hash, room_ciphertext, sealed_key_id)
    values (${fresh}, ${roomHash}, ${sealToken(tokenKey, roomId, groupContext(fresh)).ciphertext}, ${tokenKey.id})
    on conflict (room_hash) do nothing
  `;
  const [group] = await db<{ id: string; left_at: Date | null }[]>`select id, left_at from app.kakaotalk_groups where room_hash = ${roomHash}`;
  return group && !group.left_at ? { id: group.id, roomHash } : null;
}

// How long a group's row counts as just made, for a first message sent again
// after the service failed part-way (design 17).
export const NEW_GROUP_MINUTES = 10;

// Whether the service already knew the room before now: it has a row for it
// that the account left, or one older than NEW_GROUP_MINUTES. A row made
// minutes ago is the same first message sent again.
export async function groupKnown(db: Queryable, tokenKey: TokenKey, roomId: string) {
  const [row] = await db`
    select 1 from app.kakaotalk_groups
    where room_hash = ${channelHash(tokenKey, "kakaotalk", "space", roomId)}
      and (left_at is not null or created_at < now() - make_interval(mins => ${NEW_GROUP_MINUTES}))
  `;
  return row !== undefined;
}

// What the Mac relay says about a group's room (group-chat-scheduling design
// 2 and 10): its latest member count, which counts the account, and whether it
// is an open chat. A member's message creates the group, as its receipt would,
// so the call that comes first has a count; a membership change only updates a
// group already known. What an event leaves out stays as it was, and nothing
// is recorded for a group the account left. Whether the group row changed.
export async function recordGroupRoom(db: Queryable, tokenKey: TokenKey, facts: KakaoTalkRoomFacts, options: { readonly create: boolean }) {
  if (facts.memberCount === null && facts.openChat === null) return false;
  if (options.create && !(await groupOfRoom(db, tokenKey, facts.roomId))) return false;
  const updated = await db`
    update app.kakaotalk_groups
    set member_count = coalesce(${facts.memberCount}::int, member_count),
        member_count_at = case when ${facts.memberCount}::int is null then member_count_at else now() end,
        open_chat = coalesce(${facts.openChat}::boolean, open_chat)
    where room_hash = ${channelHash(tokenKey, "kakaotalk", "space", facts.roomId)} and left_at is null
  `;
  return updated.count > 0;
}

// One context line: the sender's KakaoTalk name and the text, each on one
// line, so no name or text can write a line of the input's own.
export function contextLine(name: string | null, text: string) {
  return `${name?.replace(/\s+/g, " ").trim() || "?"}: ${text.replace(/\s+/g, " ").trim()}`;
}

async function keepContext(tx: Transaction, tokenKey: TokenKey, groupId: string, receiptId: string, line: string, sentAt: Date | null) {
  const id = randomUUID();
  await tx`
    insert into app.kakaotalk_group_messages (id, group_id, receipt_id, text_ciphertext, sealed_key_id, sent_at)
    values (${id}, ${groupId}, ${receiptId}, ${sealToken(tokenKey, line, groupMessageContext(id)).ciphertext}, ${tokenKey.id},
            ${sentAt ?? new Date()})
    on conflict (receipt_id) do nothing
  `;
  // Only the newest messages of this group are kept; app.sweep_kakaotalk_group_messages
  // removes every group's lines past 24 hours each hour.
  await tx`
    delete from app.kakaotalk_group_messages
    where group_id = ${groupId}
      and (created_at < now() - make_interval(hours => ${GROUP_CONTEXT_HOURS})
           or id not in (select id from app.kakaotalk_group_messages where group_id = ${groupId}
                         order by created_at desc, id desc limit ${GROUP_CONTEXT_MESSAGES}))
  `;
}

// The kept context of a group, oldest first, with the IDs of its rows. It is
// not removed here: the call's input removes exactly these rows in the
// transaction that records it, so a deferred or failed call loses nothing and a
// recorded one never sends them twice. A call's own facts (CALL_MARK) are
// never context.
async function readContext(tx: Transaction, keys: readonly TokenKey[], groupId: string) {
  const rows = await tx<{ id: string; text_ciphertext: string; sealed_key_id: string }[]>`
    select id, text_ciphertext, sealed_key_id from app.kakaotalk_group_messages
    where group_id = ${groupId} and created_at >= now() - make_interval(hours => ${GROUP_CONTEXT_HOURS})
    order by created_at, id
  `;
  const lines: { readonly id: string; readonly line: string }[] = [];
  for (const row of rows) {
    try {
      const line = openToken(keys, { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id }, groupMessageContext(row.id));
      if (!isMarked(line)) lines.push({ id: row.id, line });
    } catch {
      // A line that no longer opens is dropped.
    }
  }
  return lines;
}

// A call's own facts while its turn runs (group-chat-scheduling design 3):
// the calling message's text, its sender's KakaoTalk name and the keyed hash
// of the relay event's senderUserId, and the room's title. The group
// conversation's start_group_meeting reads the calling message alone, and its
// sender, from here, never from the model. They are kept sealed beside the
// group's context, keyed by the call's receipt, starting with a mark no
// context line can start with (a context line starts with its sender's name,
// which holds no control character), and go when the turn's reply is sent, or
// with the group's context after 24 hours.
const CALL_MARK = "\u0001call:";
// A confirmation a member was asked for (askForConfirmation), kept the same way.
const ASK_MARK = "\u0001ask:";
// Whether a kept row is a marked record and no context line.
const isMarked = (line: string) => line.startsWith(CALL_MARK) || line.startsWith(ASK_MARK);

export type GroupCall = {
  readonly userHash: string;
  readonly name: string | null;
  readonly text: string;
  readonly roomName: string | null;
};

export async function keepCall(db: Queryable, tokenKey: TokenKey, groupId: string, receiptId: string, call: GroupCall) {
  const id = randomUUID();
  await db`
    insert into app.kakaotalk_group_messages (id, group_id, receipt_id, text_ciphertext, sealed_key_id)
    values (${id}, ${groupId}, ${receiptId}, ${sealToken(tokenKey, `${CALL_MARK}${JSON.stringify(call)}`, groupMessageContext(id)).ciphertext}, ${tokenKey.id})
    on conflict (receipt_id) do nothing
  `;
}

// The facts of the call a receipt holds, or null for anything else.
export async function readGroupCall(db: Queryable, keys: readonly TokenKey[], groupId: string, receiptId: string): Promise<GroupCall | null> {
  const [row] = await db<{ id: string; text_ciphertext: string; sealed_key_id: string }[]>`
    select id, text_ciphertext, sealed_key_id from app.kakaotalk_group_messages where group_id = ${groupId} and receipt_id = ${receiptId}
  `;
  if (!row) return null;
  try {
    const sealed = openToken(keys, { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id }, groupMessageContext(row.id));
    if (!sealed.startsWith(CALL_MARK)) return null;
    const call = JSON.parse(sealed.slice(CALL_MARK.length)) as Partial<GroupCall>;
    if (typeof call.userHash !== "string" || !/^[0-9a-f]{64}$/.test(call.userHash) || typeof call.text !== "string") return null;
    return { name: typeof call.name === "string" ? call.name : null, roomName: typeof call.roomName === "string" ? call.roomName : null, text: call.text, userHash: call.userHash };
  } catch {
    return null;
  }
}

// The call's facts go once its turn is over.
export async function releaseGroupCall(db: Queryable, receiptId: string) {
  await db`delete from app.kakaotalk_group_messages where receipt_id = ${receiptId}`;
}

// A confirmation a member was asked for (group-room-actions-in-words design 2):
// an irreversible room action in words (booking, cancelling, stopping) runs
// only when the member who asked for it confirms in a later call. The ask is
// kept, sealed, beside the group's context, keyed by who asked for what, and
// holds no message text: the keyed hash of the relay event's senderUserId, the
// action, the receipt of the message that asked, and the meeting it was for.
// It is never context, goes with the group's context when the meeting is
// booked or cancelled, is used up by its confirmation, and is read only for
// ASK_MINUTES.
export const ASK_MINUTES = 10;

export type RoomAsk = {
  // What was asked: "book:2", "cancel" or "stop".
  readonly action: string;
  readonly groupMeetingId: string;
  // The receipt of the call that asked: a confirmation must come in another.
  readonly receiptId: string;
  readonly userHash: string;
};

// One row for a member's ask of one action in one group, found by this ID.
function askReceipt(groupId: string, ask: Pick<RoomAsk, "action" | "userHash">) {
  const hex = createHash("sha256").update(`ask:${groupId}:${ask.userHash}:${ask.action}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

// Records that the member was asked, replacing their earlier ask of the same action.
export async function askForConfirmation(tx: Transaction, tokenKey: TokenKey, groupId: string, ask: RoomAsk) {
  const id = randomUUID();
  const receipt = askReceipt(groupId, ask);
  await tx`delete from app.kakaotalk_group_messages where group_id = ${groupId} and receipt_id = ${receipt}`;
  await tx`
    insert into app.kakaotalk_group_messages (id, group_id, receipt_id, text_ciphertext, sealed_key_id)
    values (${id}, ${groupId}, ${receipt}, ${sealToken(tokenKey, `${ASK_MARK}${JSON.stringify(ask)}`, groupMessageContext(id)).ciphertext}, ${tokenKey.id})
  `;
}

// Uses up the member's ask of this action when it was made in an earlier call
// than receiptId (the confirming one), within ASK_MINUTES, for this meeting:
// "taken". It stays, marked with the tool call (callId) that used it, so that
// a replay of that call finds it and answers "replayed" instead of asking
// again (every tool effect is idempotent by ctx.callId); any other call finds
// it used. "none" for no such ask. The caller holds the room's group row.
export async function takeConfirmation(tx: Transaction, tokenKey: TokenKey, keys: readonly TokenKey[], groupId: string, ask: RoomAsk, callId: string): Promise<"taken" | "replayed" | "none"> {
  const [row] = await tx<{ id: string; text_ciphertext: string; sealed_key_id: string }[]>`
    select id, text_ciphertext, sealed_key_id from app.kakaotalk_group_messages
    where group_id = ${groupId} and receipt_id = ${askReceipt(groupId, ask)} and created_at >= now() - make_interval(mins => ${ASK_MINUTES})
    for update
  `;
  if (!row) return "none";
  let asked: Partial<RoomAsk> & { usedBy?: string };
  try {
    const sealed = openToken(keys, { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id }, groupMessageContext(row.id));
    if (!sealed.startsWith(ASK_MARK)) return "none";
    asked = JSON.parse(sealed.slice(ASK_MARK.length)) as typeof asked;
  } catch {
    return "none";
  }
  if (asked.userHash !== ask.userHash || asked.action !== ask.action || asked.groupMeetingId !== ask.groupMeetingId) return "none";
  if (asked.usedBy !== undefined) return asked.usedBy === callId ? "replayed" : "none";
  if (typeof asked.receiptId !== "string" || asked.receiptId === ask.receiptId) return "none";
  const used = sealToken(tokenKey, `${ASK_MARK}${JSON.stringify({ ...asked, usedBy: callId })}`, groupMessageContext(row.id));
  await tx`update app.kakaotalk_group_messages set text_ciphertext = ${used.ciphertext}, sealed_key_id = ${tokenKey.id} where id = ${row.id}`;
  return "taken";
}

// The group's kept context up to a call that starts a room meeting before the
// model (group-chat-scheduling design 13), oldest first, with each line's time
// and the IDs of its rows; empty when the call's facts are gone. The call
// consumes these rows with its facts (consumeCallContext), as a call's input
// does, so no later reading sees them again.
export async function readCallContext(q: Queryable, keys: readonly TokenKey[], groupId: string, receiptId: string) {
  const rows = await q<{ id: string; text_ciphertext: string; sealed_key_id: string; created_at: Date }[]>`
    select m.id, m.text_ciphertext, m.sealed_key_id, m.created_at from app.kakaotalk_group_messages m
    join app.kakaotalk_group_messages c on c.group_id = m.group_id and c.receipt_id = ${receiptId}
    where m.group_id = ${groupId} and m.id <> c.id and m.created_at <= c.created_at
      and m.created_at >= now() - make_interval(hours => ${GROUP_CONTEXT_HOURS})
    order by m.created_at, m.id
  `;
  const lines: { readonly id: string; readonly line: string; readonly at: Date }[] = [];
  for (const row of rows) {
    try {
      const line = openToken(keys, { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id }, groupMessageContext(row.id));
      if (!isMarked(line)) lines.push({ at: row.created_at, id: row.id, line });
    } catch {
      // A line that no longer opens is dropped.
    }
  }
  return lines;
}

// The call's facts and the context it read go together.
export async function consumeCallContext(tx: Transaction, groupId: string, receiptId: string, contextIds: readonly string[]) {
  if (contextIds.length > 0) await tx`delete from app.kakaotalk_group_messages where group_id = ${groupId} and id = any(${contextIds}::uuid[])`;
  await tx`delete from app.kakaotalk_group_messages where group_id = ${groupId} and receipt_id = ${receiptId}`;
}

// A call whose start will not run (room meetings off, or the phone made the
// active relay, since its receipt) stays in the room as an ordinary message:
// its facts become one context line, as a message that called no one would be.
export async function keepCallAsContext(tx: Transaction, tokenKey: TokenKey, groupId: string, receiptId: string, call: GroupCall) {
  await tx`delete from app.kakaotalk_group_messages where group_id = ${groupId} and receipt_id = ${receiptId}`;
  await keepContext(tx, tokenKey, groupId, receiptId, contextLine(call.name, call.text), null);
}

// Whether a call's facts are still kept, locking them for the start that
// reads this: a stop, a /kickout or the caller's 취소 withdraws a call whose
// start is queued or running (design 13), and one that comes while the start
// holds them waits for it and then finds nothing to withdraw.
export async function callKept(tx: Transaction, receiptId: string) {
  const [row] = await tx`select 1 from app.kakaotalk_group_messages where receipt_id = ${receiptId} for update`;
  return row !== undefined;
}

// Withdraws the group's calls whose start is queued or running (ROOM_CALL_JOB):
// every one, or only those of one sender (from, a user ID hash). Their facts
// go, so the job, or startFromCall, which locks them (callKept), starts
// nothing. A stop or a /kickout calls this under the room's group row
// (lockRoom); the caller's 취소 does not, since a 취소 that withdraws nothing
// goes on to the group conversation, whose own connection must still be able
// to record the group's rows. How many were withdrawn.
export async function withdrawPendingCalls(tx: Transaction, keys: readonly TokenKey[], groupId: string, from?: string) {
  const pending = await tx<{ receipt_id: string }[]>`
    select payload ->> 'receiptId' as receipt_id from app.jobs
    where kind = ${ROOM_CALL_JOB} and state in ('pending', 'running') and payload ->> 'groupId' = ${groupId}
  `;
  let withdrawn = 0;
  for (const { receipt_id: receiptId } of pending) {
    if (from !== undefined && (await readGroupCall(tx, keys, groupId, receiptId))?.userHash !== from) continue;
    const gone = await tx`delete from app.kakaotalk_group_messages where group_id = ${groupId} and receipt_id = ${receiptId}`;
    withdrawn += gone.count;
  }
  return withdrawn;
}

// The group's kept context goes when its meeting is booked or cancelled, so
// a later call does not read the terms of the meeting just settled (design
// 13). A call's own facts stay: those of a call whose start is queued or
// running, or whose turn has an input, which are not context.
export async function dropGroupContext(tx: Transaction, groupId: string) {
  await tx`
    delete from app.kakaotalk_group_messages m
    where m.group_id = ${groupId}
      and not exists (
        select 1 from app.jobs j
        where j.kind = ${ROOM_CALL_JOB} and j.state in ('pending', 'running') and j.dedupe_key = m.receipt_id::text
      )
      and not exists (
        select 1 from app.conversation_inputs i join app.discussions d on d.id = i.discussion_id
        where d.principal_type = 'kakaotalk_group' and d.principal_id = ${groupId} and i.client_input_id = m.receipt_id
      )
  `;
}

// The model input of one call: the context, then the calling message.
export function groupInput(roomName: string | null, context: readonly string[], call: string) {
  // On one line, like a member's name, so no title can write a line of its own.
  const title = roomName?.replace(/\s+/g, " ").trim();
  const header = title ? `${GROUP_PREFIX} ${title}` : GROUP_PREFIX;
  const earlier = context.length > 0 ? `Earlier messages:\n${context.join("\n")}\n\n` : "";
  return `${header}\n${earlier}Message to you:\n${call}`;
}

const ONE_CALL = "Message to you:\n";
// The heading of an input that holds several calls (design 9), on a line of
// its own. The reply's send job matches it too (imessage-outbox.ts,
// fixedRoomLine).
const CALLS = /^Messages to you \((\d+)\), in order:$/m;

// Whether a group input holds several calls: its heading on a line of its
// own, which no member's line can be (contextLine).
export const holdsSeveralCalls = (message: string) => CALLS.test(message);

// An input waiting for its turn with one more call (design 9): its single
// call becomes the first of a list, each call on a line that starts with
// "[call n]", and the members' messages since it (context) come before the
// new call, indented, as they were written. A member's line starts with its
// sender's name, which holds no leading space, so no name can pass for a call
// line or for an indented one. The same call again right after the last one
// (a retried receipt, or a member sending it twice) is listed once. Null when
// the input is not a group call's.
export function joinGroupInput(stored: string, context: readonly string[], call: string) {
  const between = context.map((line) => `  ${line}\n`).join("");
  const counted = CALLS.exec(stored);
  if (counted) {
    const calls = Number(counted[1]);
    if (between === "" && stored.endsWith(`\n[call ${calls}] ${call}`)) return stored;
    const renumbered = stored.replace(CALLS, `Messages to you (${calls + 1}), in order:`);
    return `${renumbered}\n${between}[call ${calls + 1}] ${call}`;
  }
  const at = stored.lastIndexOf(ONE_CALL);
  if (at < 0 || (at > 0 && stored[at - 1] !== "\n")) return null;
  const first = stored.slice(at + ONE_CALL.length);
  if (between === "" && first === call) return stored;
  return `${stored.slice(0, at)}Messages to you (2), in order:\n[call 1] ${first}\n${between}[call 2] ${call}`;
}

// A group reply's dedupe key: the one marker that tells a group's reply from a
// host's or guest's (the claim, the counter and the reply's cut use it).
export const GROUP_REPLY_PREFIX = "group-input:";

// A fixed line about a room meeting (group-chat-scheduling design 3a and 8),
// posted to the group's room as a notice with its text frozen. Like a group
// reply it goes only through the Mac relay to a room the relay may post in;
// while the phone is the active relay it waits (design 10).
export const GROUP_ROOM_LINE_PREFIX = "group-room:";

// The job that starts a room meeting for a call in a room with no live
// meeting, before the model (group-chat-scheduling design 13,
// kakaotalk-room-call.ts); it counts toward the daily replies.
export const ROOM_CALL_JOB = "kakaotalk_room_call";

// The job that starts the turn of a group's new input once its batch window
// is over (design 9, kakaotalk-group-turn.ts).
export const GROUP_TURN_JOB = "kakaotalk_group_turn";

// Calls answered in the last 24 hours, by a reply or by a start before the
// model: in this group, and in every group. The count is taken under one lock,
// held until the reply row or the start's job is recorded, so parallel
// receipts of different groups never pass the total together.
async function repliesToday(tx: Transaction, groupId: string, roomHash: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended('app.kakaotalk_group_replies', 0))`;
  const [row] = await tx<{ group: number; all: number }[]>`
    with answered as (
      select recipient_hash = ${roomHash} as here from app.imessage_outbox
      where channel = 'kakaotalk' and kind = 'turn' and dedupe_key like ${`${GROUP_REPLY_PREFIX}%`}
        and created_at > now() - interval '24 hours'
      union all
      select payload ->> 'groupId' = ${groupId} from app.jobs
      where kind = ${ROOM_CALL_JOB} and created_at > now() - interval '24 hours'
        -- A call handed to the conversation is counted by its reply's row above.
        and (outcome ->> 'forwarded') is distinct from 'forwarded'
    )
    select count(*) filter (where here)::int as group, count(*)::int as all from answered
  `;
  return row!;
}

// Whether a group's call may be answered today: under both daily limits.
export async function mayAnswer(tx: Transaction, group: { readonly id: string; readonly roomHash: string }, settings: Pick<GroupSettings, "groupDailyReplies" | "groupsDailyReplies">) {
  const replies = await repliesToday(tx, group.id, group.roomHash);
  return replies.group < settings.groupDailyReplies && replies.all < settings.groupsDailyReplies;
}

async function lockGroupDiscussion(tx: Transaction, groupId: string) {
  await tx`
    insert into app.discussions (principal_type, principal_id, audience)
    values ('kakaotalk_group', ${groupId}, 'group_chat')
    on conflict (principal_type, principal_id, audience, request_id) do nothing
  `;
  const [row] = await tx<{ id: string }[]>`
    select id from app.discussions
    where principal_type = 'kakaotalk_group' and principal_id = ${groupId} and audience = 'group_chat'
    for update
  `;
  if (!row) throw new ConversationInputError("invalid_message", "This conversation is not available.");
  return row.id;
}

async function createGroupSession(deps: ConversationDependencies, principal: Principal, discussionId: string, generation: number): Promise<SessionRow> {
  let sessionId: string;
  try {
    sessionId = await deps.runtime.createSession(signInternalBearer({ discussionId, generation, kind: "create", principal }, deps.signingKey));
  } catch (error) {
    const latest = await latestSession(deps.db, discussionId);
    if (latest && latest.generation >= generation) return latest;
    throw error;
  }
  return withPrincipalAuthority(deps.db, principal, async (tx) => {
    await lockGroupDiscussion(tx, principal.id);
    const latest = await latestSession(tx, discussionId);
    if (latest && latest.generation >= generation) return latest;
    const [row] = await tx<SessionRow[]>`
      insert into app.agent_sessions
        (session_id, session_id_hash, discussion_id, principal_type, principal_id, generation, agent_version)
      values (${sessionId}, ${sessionIdHash(sessionId)}, ${discussionId}, ${principal.type}, ${principal.id}, ${generation}, ${AGENT_VERSION})
      returning session_id, discussion_id, principal_type, principal_id, generation, state, current_input_id, last_stream_index
    `;
    return row!;
  });
}

// Records the call as the group discussion's input (keyed by the receipt, so a
// retried job finds it), removes the context rows it carries in the same
// transaction, and delivers it, unless it is held for its batch window
// (design 9); the input's ID.
export async function acceptGroupMessage(
  deps: ConversationDependencies,
  groupId: string,
  input: { readonly clientInputId: string; readonly message: string; readonly contextIds?: readonly string[] },
  options: { readonly hold?: boolean } = {},
) {
  const principal: Principal = { id: groupId, type: "kakaotalk_group" };
  const recorded = await withPrincipalAuthority(deps.db, principal, async (tx) => {
    const discussionId = await lockGroupDiscussion(tx, groupId);
    const [existing] = await tx<{ id: string; fingerprint: string; message: string; protected_fingerprint: string | null; state: string }[]>`
      select id, fingerprint, protected_fingerprint, message, state from app.conversation_inputs
      where discussion_id = ${discussionId} and client_input_id = ${input.clientInputId}
    `;
    if (existing) {
      if (!sameProtectedInput(existing, deps.signingKey, input.message)) {
        throw new ConversationInputError("retry_conflict", "This message conflicts with an earlier one.");
      }
      if (options.hold && existing.state === "accepted") await queueGroupTurn(tx, groupId, existing.id);
      return { discussionId, inputId: existing.id, state: existing.state };
    }
    await admitConversationInput(tx, { key: groupId, scope: "group" }, deps.admission);
    const protectedInput = protectInput(deps.signingKey, input.message, { bareUuids: true });
    const [created] = await tx<{ id: string }[]>`
      insert into app.conversation_inputs (discussion_id, client_input_id, fingerprint, protected_fingerprint, message)
      values (${discussionId}, ${input.clientInputId}, ${protectedInput.fingerprint}, ${protectedInput.protectedFingerprint}, ${protectedInput.message})
      returning id
    `;
    if (input.contextIds?.length) {
      await tx`delete from app.kakaotalk_group_messages where group_id = ${groupId} and id = any(${input.contextIds}::uuid[])`;
    }
    // Held, the input's turn job commits with it, so no input waits with none.
    if (options.hold) await queueGroupTurn(tx, groupId, created!.id);
    return { discussionId, inputId: created!.id, state: "accepted" };
  });
  if (recorded.state === "accepted" && !options.hold) await startGroupTurn(deps, groupId, recorded.discussionId);
  return recorded.inputId;
}

// One message of a group at a time, until the transaction ends: a receipt and
// a room call's job at once could otherwise each miss the other's input and
// start two (design 9). Keyed by the room's hash, so a receipt takes it first,
// before its room's commands (which may take the global reply lock, mayAnswer),
// and the order is always this lock, then that one. An input is joined or
// recorded on its own connection, which never takes this lock.
export async function lockGroupCalls(tx: Transaction, roomHash: string) {
  await tx`select pg_advisory_xact_lock(hashtextextended(${`app.kakaotalk_group_calls:${roomHash}`}, 0))`;
}

export const groupRoomHash = (tokenKey: TokenKey, roomId: string) => channelHash(tokenKey, "kakaotalk", "space", roomId);

// The job that starts a held input's turn once its batch window is over
// (design 9), once per input.
async function queueGroupTurn(tx: Transaction, groupId: string, inputId: string) {
  await publishJob(tx, { dedupeKey: inputId, kind: GROUP_TURN_JOB, maxAttempts: 3, payload: { groupId, inputId } });
}

// Delivers the group discussion's next waiting input, starting the group's
// session on first use. A group has no recovery page: a failed generation is
// replaced by the next one here, and its unfinished input goes on in it, so
// one failure never silences the group. A turn in flight leaves the input
// waiting; that turn's end delivers it.
export async function startGroupTurn(deps: ConversationDependencies, groupId: string, discussionId: string) {
  const principal: Principal = { id: groupId, type: "kakaotalk_group" };
  try {
    let session = (await latestSession(deps.db, discussionId)) ?? (await createGroupSession(deps, principal, discussionId, 1));
    if (session.state === "failed") {
      session = await createGroupSession(deps, principal, discussionId, session.generation + 1);
      await deps.db`
        update app.conversation_inputs set state = 'accepted', session_id = null, sent_at = null, received_session_id = null
        where discussion_id = ${discussionId} and state <> 'completed'
      `;
    }
    if (session.state === "active") await deliverNext(deps, principal, discussionId);
  } catch (error) {
    // A runtime refusal leaves the input accepted; the next call or recovery delivers it.
    if (!(error instanceof ConversationInputError && error.code === "runtime_unavailable")) throw error;
  }
}

// Joins a call to the group's input that still waits for its turn (design 9),
// under the discussion's lock, which deliverNext takes too: the call is in the
// input when its turn starts, or finds it delivered and starts an input of its
// own. An input that was ever delivered is not joined. The context since the
// input was recorded goes with the call and is removed in the same
// transaction, as a new input's is. The input, its discussion and whether its
// batch window is still open; null when no input waits or the call does not
// fit in it.
async function joinWaitingInput(deps: GroupDependencies, groupId: string, call: string, batchSeconds: number) {
  const principal: Principal = { id: groupId, type: "kakaotalk_group" };
  return withPrincipalAuthority(deps.conversation.db, principal, async (tx) => {
    const discussionId = await lockGroupDiscussion(tx, groupId);
    const [waiting] = await tx<{ id: string; message: string; open: boolean }[]>`
      select id, message, accepted_at + make_interval(secs => ${batchSeconds}) > clock_timestamp() as open
      from app.conversation_inputs
      where discussion_id = ${discussionId} and state = 'accepted' and sent_at is null and cardinality(delivery_ids) = 0
      order by accepted_at desc, id desc
      limit 1
    `;
    if (!waiting) return null;
    const context = await readContext(tx, deps.tokenKeys, groupId);
    const redacted = (line: string) => redactCredentials(line, { bareUuids: true });
    const joined = (sent: number) => joinGroupInput(waiting.message, context.slice(context.length - sent).map((entry) => redacted(entry.line)), redacted(call));
    // The oldest context goes first when the input would be too long, as for a new input.
    let sent = context.length;
    let text = joined(sent);
    while (text !== null && getChatMessageLengthError(text) && sent > 0) {
      sent -= 1;
      text = joined(sent);
    }
    if (text === null || getChatMessageLengthError(text)) return null;
    if (text !== waiting.message) {
      const protectedInput = protectInput(deps.conversation.signingKey, text, { bareUuids: true });
      await tx`
        update app.conversation_inputs
        set message = ${protectedInput.message}, fingerprint = ${protectedInput.fingerprint}, protected_fingerprint = ${protectedInput.protectedFingerprint}
        where id = ${waiting.id}
      `;
    }
    if (context.length > 0) {
      await tx`delete from app.kakaotalk_group_messages where group_id = ${groupId} and id = any(${context.map((entry) => entry.id)}::uuid[])`;
    }
    return { discussionId, inputId: waiting.id, open: waiting.open };
  });
}

export type GroupMessage = {
  readonly receiptId: string;
  readonly roomId: string;
  readonly roomName: string | null;
  // The keyed hash of the relay event's senderUserId (kakaotalkUserHash).
  readonly senderHash?: string | null;
  readonly senderName: string | null;
  readonly text: string;
  readonly sentAt: Date | null;
  // A call handed on by its start's job (ROOM_CALL_JOB), which already counted
  // it toward the daily replies.
  readonly counted?: boolean;
};

export type GroupDependencies = {
  readonly conversation: ConversationDependencies;
  readonly tokenKey: TokenKey;
  readonly tokenKeys: readonly TokenKey[];
  readonly settings?: GroupSettings;
  // Whether room meetings are on (KAKAOTALK_ROOM_MEETINGS): only then is a
  // call's own facts kept for the room meeting tools, and a call in a group
  // with no title answered.
  readonly roomMeetings?: boolean;
};

export class GroupAdmissionDeferred extends Error {
  constructor() {
    super("The group's input admission is limited for now.");
    this.name = "GroupAdmissionDeferred";
  }
}

// The Mac relay's log ID of the room message a line or a leave answers, for
// the room check (group-chat-scheduling design 10): the receipt's message ID
// is the relay's event ID, kakaotalk:<room ID>:log:<log ID>. From a receipt
// (answers), or from the receipt a call's input was accepted for (inputId).
// Null when neither names one of this room's messages; the line then answers
// no message, and the relay checks the room's newest messages instead.
export async function answeredLogId(q: Queryable, roomId: string, from: { readonly answers?: string | null; readonly inputId?: string | null }) {
  const [row] = from.answers
    ? await q<{ message_id: string }[]>`select message_id from app.imessage_receipts where id = ${from.answers}`
    : from.inputId
      ? await q<{ message_id: string }[]>`
          select r.message_id from app.conversation_inputs i join app.imessage_receipts r on r.id = i.client_input_id where i.id = ${from.inputId}
        `
      : [];
  const match = /^kakaotalk:(\d{1,40}):log:(\d{1,20})$/.exec(row?.message_id ?? "");
  return match && match[1] === roomId ? match[2]! : null;
}

// One member message of a group: kept as context, or a call that is answered.
// "ignored" for context and for a group the account left; "forwarded" for a
// call whose reply now waits for its turn, its own or the one it joined.
export async function receiveGroupMessage(tx: Transaction, deps: GroupDependencies, message: GroupMessage): Promise<"ignored" | "forwarded"> {
  const settings = deps.settings ?? groupSettings();
  const group = await groupOfRoom(deps.conversation.db, deps.tokenKey, message.roomId);
  if (!group) return "ignored";
  const line = contextLine(message.senderName, message.text);

  // A retry of this receipt finds the input it recorded: its reply is recorded
  // whatever the limits say now, and no context goes again.
  const [earlier] = await tx<{ id: string }[]>`
    select i.id from app.conversation_inputs i join app.discussions d on d.id = i.discussion_id
    where d.principal_type = 'kakaotalk_group' and d.principal_id = ${group.id} and i.client_input_id = ${message.receiptId}
  `;
  let inputId = earlier?.id ?? null;

  if (!inputId) {
    // An untitled group's chat-list label lists its members, so a reply
    // reaches it only through the Mac relay's room check, which the claim
    // uses while room meetings are on (group-chat-scheduling design 10). With
    // them off its calls stay context rather than running a model for nothing.
    const call = (Boolean(message.roomName?.trim()) || deps.roomMeetings === true) && callsAssistant(message.text, settings.names);
    // A room call's job reaches here without the receipt's lock (lockGroupCalls).
    if (call) await lockGroupCalls(tx, group.roomHash);

    // A call while the group's last input still waits for its turn joins it
    // (design 9): it adds no reply, so no daily limit or admission applies, and
    // the batch's reply row, recorded with its first call, answers it too. Its
    // own facts are not kept: a room meeting tool acts for the batch's first call.
    const joined = call ? await joinWaitingInput(deps, group.id, line, settings.batchSeconds) : null;
    if (joined) {
      await releaseGroupCall(tx, message.receiptId);
      // An input whose window is over (one queued behind a running turn, or
      // one a runtime refusal left waiting) is delivered now; deliverNext
      // leaves it waiting while a turn is in flight.
      if (!joined.open) await startGroupTurn(deps.conversation, group.id, joined.discussionId);
      return "forwarded";
    }

    const answer = call && (message.counted === true || (await mayAnswer(tx, group, settings)));
    if (!answer) {
      await keepContext(tx, deps.tokenKey, group.id, message.receiptId, line, message.sentAt);
      return "ignored";
    }

    const context = await readContext(tx, deps.tokenKeys, group.id);
    let text = groupInput(message.roomName, context.map((entry) => entry.line), line);
    // The oldest context goes first when the input would be too long; what is
    // left out is removed with the rest.
    let sent = context.length;
    while (getChatMessageLengthError(text) && sent > 0) {
      sent -= 1;
      text = groupInput(message.roomName, context.slice(context.length - sent).map((entry) => entry.line), line);
    }
    if (getChatMessageLengthError(text)) return "ignored";
    // The call's own facts are committed before its turn can start, so the
    // turn's tools find them.
    if (deps.roomMeetings && message.senderHash) {
      await keepCall(deps.conversation.db, deps.tokenKey, group.id, message.receiptId, {
        name: message.senderName,
        roomName: message.roomName,
        text: message.text,
        userHash: message.senderHash,
      });
    }
    try {
      inputId = await acceptGroupMessage(
        deps.conversation,
        group.id,
        { clientInputId: message.receiptId, contextIds: context.map((entry) => entry.id), message: text },
        { hold: settings.batchSeconds > 0 },
      );
    } catch (error) {
      await releaseGroupCall(deps.conversation.db, message.receiptId);
      if (error instanceof AdmissionLimitError) throw new GroupAdmissionDeferred();
      if (error instanceof ConversationInputError) return "ignored";
      throw error;
    }
  }

  await recordOutbound(tx, {
    // The call the reply answers, for the room check of a group the Mac
    // relay's name rule cannot address.
    answersLogId: await answeredLogId(tx, message.roomId, { answers: message.receiptId }),
    channel: "kakaotalk",
    dedupeKey: `${GROUP_REPLY_PREFIX}${inputId}`,
    inputId,
    kind: "turn",
    recipient: { address: message.roomId, spaceId: message.roomId },
    recipientHash: group.roomHash,
    tokenKey: deps.tokenKey,
  });
  return "forwarded";
}

// A member's message from a room the account left, posted more than a minute
// after it left: the account cannot read a room it is not in, so it was
// invited back, and the group is answered again (its rows from before the
// leave were suppressed when the leave was accepted). A message from before the
// leave, delivered late, changes nothing; the minute covers the seconds by
// which KakaoTalk's clock and the database's may differ.
export const REVIVE_AFTER_MINUTES = 1;

// The account's own invitation needs no such minute (`invited`): a member
// invites it back seconds after a /kickout, and the invitation is then posted
// after the leave was recorded, while one from before the leave, delivered
// late, is older than the leave and still changes nothing. An invitation read
// before the relay's leave report arrives (the report is retried after an
// error) revives nothing, and the group waits for a member's message. A clock a few seconds off can
// at worst revive a group the account just left, whose greeting then fails the
// relay's room check and posts nowhere.
export async function reviveGroupRoom(
  db: Queryable,
  tokenKey: TokenKey,
  roomId: string,
  postedAt: Date | null,
  options: { readonly invited?: boolean } = {},
) {
  if (!postedAt) return false;
  const revived = await db`
    update app.kakaotalk_groups set left_at = null
    where room_hash = ${channelHash(tokenKey, "kakaotalk", "space", roomId)} and left_at is not null
      and left_at + make_interval(mins => ${options.invited ? 0 : REVIVE_AFTER_MINUTES}) < ${postedAt}
  `;
  return revived.count > 0;
}

// Marks a group left, so nothing more is recorded or answered there, and drops its context.
export async function markGroupLeft(db: Queryable, tokenKey: TokenKey, roomId: string) {
  const roomHash = channelHash(tokenKey, "kakaotalk", "space", roomId);
  const [row] = await db<{ id: string }[]>`
    update app.kakaotalk_groups set left_at = coalesce(left_at, now()) where room_hash = ${roomHash} returning id
  `;
  if (row) await db`delete from app.kakaotalk_group_messages where group_id = ${row.id}`;
  return Boolean(row);
}

// Whether an eve session is a KakaoTalk group chat's (design 2); such a session
// gets the group instructions and only the room meeting tools.
export function isGroupChatSession(principal: SessionPrincipal | null | undefined) {
  return principal?.principalType === "user" && principal.attributes.audience === "group_chat" && principal.principalId.startsWith("group:");
}
