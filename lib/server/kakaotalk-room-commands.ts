import { ROOM_HOST_NOTICES, ROOM_LINES } from "./channel-texts";
import { hostConversationLanguage } from "./channel-language";
import type { Transaction } from "./database";
import { chooseGroupOption, type GroupCloseDependencies, groupCloseDependenciesFromEnvironment, optionLine, readOptions, settleStuckChoice } from "./group-close";
import { readGroup } from "./group-meetings";
import { type JobHandler, publishJob } from "./jobs";
import { activeRelayOf, type RelayKind } from "./kakaotalk";
import { callsAssistant, type GroupSettings, groupSettings, keepCall, mayAnswer, ROOM_CALL_JOB, withdrawPendingCalls } from "./kakaotalk-groups";
import {
  cancelFromRoom,
  cancelMeeting,
  closeFromRoom,
  confirmClaimFromRoom,
  detachRoom,
  holdsLiveMeeting,
  kickoutRoom,
  lockRoomRow,
  moreFromRoom,
  roomRowOf,
  organizerOf,
  reattachRoom,
  ROOM_CHOICE_JOB,
  DEFAULT_PURPOSE,
  type RoomMeetingDependencies,
} from "./kakaotalk-room-meetings";
import { lockRoom, noticeRoomHost, postRoomLine, type RoomPostKeys, roomBindingOf } from "./kakaotalk-room-posts";
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import { channelHash } from "./photon-receiver";
import { requestRef } from "./request-ref";

// The KakaoTalk room's fixed commands (group-chat-scheduling design 7, task
// 3.1), handled in the receipt job before a group message reaches the group
// conversation, whether or not it calls the account. They are the fast path:
// the same actions are also the model's tools when a member asks in their own
// words (kakaotalk-room-tools.ts, group-room-actions-in-words), which share the
// internals here and in kakaotalk-room-meetings.ts, and are kept from a planted
// instruction not by staying away from the model but by taking the actor from
// the relay event on the server and asking the same member to confirm the
// irreversible ones in a later call:
//
//   <n>번으로 확정 / <n>번 확정   the organizer of the room's closed meeting books option n;
//                               so does a short message that only picks an option in
//                               words ("1번으로 할게요", "첫 번째로 해줘", design 18)
//   <name> 마감                  the organizer closes the collecting meeting early
//   <name> 취소                  the organizer cancels the start, or the meeting that is not booked
//   <name> stop / <name> 그만    anyone detaches the room; the meeting stays open on its link
//   /kickout (the whole message) anyone makes the account post a goodbye and leave
//   /help, /guide, /도움말, or <name> 도움말 / 사용법 / help
//                               anyone gets the one line on how to use the account (design 22)
//   <name> 더                    the organizer asks for the closed meeting's next options
//   <name> 맞아                  the organizer says the account that claimed their start is theirs
//
// The sender is only ever the hash of the relay event's senderUserId: a
// display name never counts, and a confirmation, close, cancel or "more" from
// any other user ID is no command and passes on as an ordinary message. The
// organizer's call in a room whose meeting was detached re-attaches it here,
// whatever the model would answer. Any other call in a room with no live
// meeting starts one here, before the model (design 13): its facts are kept
// and ROOM_CALL_JOB reads its terms and starts it (kakaotalk-room-call.ts).
// Nothing here applies to an open chat, to a room whose open-chat flag the
// relay has not sent, or while the phone is the active relay. Every reply is
// a fixed line (ROOM_LINES).

export type RoomCommand =
  | { readonly kind: "kickout" }
  | { readonly kind: "help" }
  // exact: the command as the room's lines give it; otherwise a choice in words (design 18).
  | { readonly kind: "confirm"; readonly position: number; readonly exact: boolean }
  | { readonly kind: "close" }
  | { readonly kind: "cancel" }
  | { readonly kind: "stop" }
  | { readonly kind: "more" }
  | { readonly kind: "own_claim" };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LATIN = /^[\x20-\x7e]+$/;

// A message as the name rules read it: zero-width characters out, no-break
// spaces as spaces (an @ mention could carry either), runs of space as one.
function normalized(text: string) {
  return text
    .replace(/[\u200b-\u200d\u2060\ufeff]/gu, "")
    .replace(/[\u00a0\u202f]/gu, " ")
    .normalize("NFKC")
    .replace(/\s+/gu, " ")
    .trim();
}

const byLength = (names: readonly string[]) => [...names].sort((a, b) => b.length - a.length);

// A name as a pattern: a Latin one never runs into a letter or digit, and
// either may take a Korean vocative or honorific ("Thyme아", "타임래빗님").
const namePattern = (name: string) => `${escape(name)}${LATIN.test(name) ? "(?![A-Za-z0-9])" : ""}(?:아|야|님|씨)?`;
const flagsOf = (name: string) => (LATIN.test(name) ? "iu" : "u");

// The message with the account's name taken off its front ("@Thyme 마감",
// "Thyme, 마감", "Thyme아 마감", "Thyme? 마감", "타임래빗아 마감"), and
// whether it was there. The longest name is tried first, so "@Thyme(dev) 마감"
// is a command when "Thyme(dev)" is one of the names.
function withoutName(text: string, names: readonly string[]) {
  let message = normalized(text);
  // KakaoTalk puts a mention ("@티메", the account's or anyone's profile name)
  // in front of what is typed after it, so up to three mentions of one word
  // are passed over first: "@티메 Thyme 2번으로 확정" and "@티메 2번으로 확정"
  // read as "Thyme 2번으로 확정" and "2번으로 확정" (seen in a real room,
  // 2026-12-09). The sender still has to be the organizer for anything to act.
  for (let mentions = 0; mentions <= MAX_LEADING_MENTIONS; mentions += 1) {
    for (const name of byLength(names)) {
      const match = new RegExp(`^@?${namePattern(name)}(?:[\\s,.!~:?]+|$)`, flagsOf(name)).exec(message);
      if (match) return { named: true, rest: message.slice(match[0].length).trim() };
    }
    const mention = /^@[^\s@]+[\s,]+(?=\S)/u.exec(message);
    if (!mention || mentions === MAX_LEADING_MENTIONS) break;
    message = message.slice(mention[0].length);
  }
  return { named: false, rest: message };
}

const MAX_LEADING_MENTIONS = 3;

// What a call says after the account's name, when it addresses the account:
// the name at its front, or an @ mention of it anywhere ("야 @Thyme 잡아줘").
// Null for a name only used in a sentence ("I added thyme to the soup",
// "#thyme", a link), which the start before the model leaves to the group
// conversation (design 13).
export function addressedRest(text: string, names: readonly string[]): string | null {
  const front = withoutName(text, names);
  if (front.named) return front.rest;
  const message = normalized(text);
  for (const name of byLength(names)) {
    const match = new RegExp(`(?:^|\\s)@${namePattern(name)}(?![\\uac00-\\ud7a3])`, flagsOf(name)).exec(message);
    if (match) return message.slice(match.index + match[0].length).replace(/^[\s,.!~:?]+/u, "").trim();
  }
  return null;
}

// A call that begins as a stop, a cancel, a close or a dismissal without being
// the exact command ("Thyme 그만해", "Thyme stop please", "Thyme 취소해줘")
// starts nothing: it goes to the group conversation (design 13).
const DISMISSAL = /^(?:그만|취소|stop|cancel|마감|됐어|나가)/iu;

// A choice of an option in words (design 18): the whole message, after the
// account's name when it has one, is an option ("1번", "2번째", "첫 번째",
// "셋째") and at most a few words that decide ("으로 할게요", "확정해 주세요",
// "가자"), read from the text alone and never by a model, so nothing planted
// in the room's messages can book. A question, a wish or a longer sentence
// ("1번 어때?", "1번이 좋을 것 같아", "1번 말고 2번") is no choice. An option
// with no deciding word ("2번이요") is a choice only when the message names the
// account: 번 also counts times, and a booking cannot be taken back in the room.
const ORDINALS: Readonly<Record<string, number>> = { 첫: 1, 두: 2, 둘: 2, 세: 3, 셋: 3, 네: 4, 넷: 4, 다섯: 5 };
const OPENING = "(?:(?:그럼|그러면|네|넵|응|음|좋아|좋아요|오케이|ok|okay)[\\s,]+)?";
const OPTION = "(?:(\\d{1,2})\\s*번(?:\\s*째)?|(첫|두|둘|세|셋|네|넷|다섯)\\s*(?:번\\s*)?째)";
const PARTICLE = "(?:\\s*(?:으로|로|이요|요|걸로|거로|것으로|입니다))?";
const DECIDING_NOUN = "(?:확정|결정|선택|예약|진행)";
const DECIDING_VERB = [
  "해|해요|해줘|해\\s줘|해줘요|해\\s줘요|해주세요|해\\s주세요|할게|할게요|할께|할께요|합니다|하자|하죠|하시죠|합시다|하겠습니다|했어|했어요|했습니다",
  // A repeated order, as an organizer typed it when the first was not read
  // (2026-12-09: "@티메 Thyme 2번으로 확정하라고").
  "해라|하라|하라고|하라구|하라니까|해달라고|해\\s달라고|해달라니까|해\\s달라니까",
  "정할게|정할게요|정해|정해요|정해줘|정해\\s줘|정해주세요|정해\\s주세요|정하자|정합시다|정했어|정했어요",
  "잡아줘|잡아\\s줘|잡아줘요|잡아주세요|잡아\\s주세요|잡을게|잡을게요|잡자",
  "부탁|부탁해|부탁해요|부탁할게|부탁할게요|부탁드려요|부탁드릴게요|부탁합니다|부탁드립니다",
  "가자|가요|가시죠|갑시다|갈게|갈게요|고|고고|콜|오케이|ok|okay",
].join("|");
// ㅇㅋ and ㄱㄱ as the name rules' NFKC leaves them (conjoining jamo).
const SHORT = ["ㅇㅋ", "ㄱㄱ"].map((jamo) => jamo.normalize("NFKC")).join("|");
const CHOICE = new RegExp(`^${OPENING}${OPTION}${PARTICLE}(\\s*${DECIDING_NOUN}(?:\\s*(?:${DECIDING_VERB}))?|\\s*(?:${DECIDING_VERB}|${SHORT}))?$`, "iu");
// Laughs, tildes and marks that end a chat message; a question mark is kept, and makes it no choice.
const MARKS = "[\\s.!~,^]|\\p{Extended_Pictographic}|\\uFE0F";
const LAUGHS = ["ㅎ", "ㅋ", "ㅠ", "ㅜ"].map((jamo) => jamo.normalize("NFKC")).join("|");
const ENDING_MARKS = new RegExp(`(?:${MARKS})+$`, "u");
const ENDING = new RegExp(`(?:${MARKS}|${LAUGHS})+$`, "u");
const MAX_CHOICE_LENGTH = 40;

export function chosenOption(rest: string, named: boolean): number | null {
  if (rest.length > MAX_CHOICE_LENGTH) return null;
  const text = rest.normalize("NFKC");
  // With the marks off first, so "1번 ㅇㅋ" is not read as a laugh.
  const match = CHOICE.exec(text.replace(ENDING_MARKS, "").trim()) ?? CHOICE.exec(text.replace(ENDING, "").trim());
  if (!match || (!match[3] && !named)) return null;
  return match[1] ? Number(match[1]) : (ORDINALS[match[2]!] ?? null);
}

// The fixed command a message is, or null. A bare "그만" or "stop" without the
// account's name is an ordinary message: they are common words in a chat.
export function parseRoomCommand(text: string, names: readonly string[] = groupSettings().names): RoomCommand | null {
  if (text.trim() === "/kickout") return { kind: "kickout" };
  if (HELP_COMMANDS.test(text.trim())) return { kind: "help" };
  const { named, rest } = withoutName(text, names);
  const bare = rest.replace(/[.!~]+$/u, "").trim();
  const confirm = /^(\d{1,2})\s*번\s*(?:으로\s*)?확정$/u.exec(bare);
  if (confirm) return { kind: "confirm", position: Number(confirm[1]), exact: true };
  const chosen = chosenOption(rest, named);
  if (chosen !== null) return { kind: "confirm", position: chosen, exact: false };
  if (!named) return null;
  if (bare === "마감") return { kind: "close" };
  if (bare === "취소") return { kind: "cancel" };
  if (/^(?:stop|그만)$/iu.test(bare)) return { kind: "stop" };
  if (/^(?:더|더 보여\s?줘|다른 시간)$/u.test(bare)) return { kind: "more" };
  if (bare === "맞아") return { kind: "own_claim" };
  if (/^(?:도움말|사용법|help|guide|도움)$/iu.test(bare)) return { kind: "help" };
  return null;
}

// The help commands that need no name: the whole message (design 22).
const HELP_COMMANDS = /^\/(?:help|guide|도움말|사용법)$/iu;

export type RoomCommandDependencies = RoomMeetingDependencies & {
  // KAKAOTALK_ROOM_MEETINGS (kakaotalk-room-switch.ts): off, nothing here runs.
  readonly enabled: boolean;
  readonly activeRelay: RelayKind;
  readonly names: readonly string[];
  // The group's daily reply limits, which a call that starts a meeting counts toward.
  readonly replyLimits?: Pick<GroupSettings, "groupDailyReplies" | "groupsDailyReplies">;
};

export type RoomMessage = {
  readonly receiptId: string;
  readonly roomId: string;
  readonly text: string;
  // The hash of the relay event's senderUserId (kakaotalkUserHash).
  readonly userHash: string | null;
  // The sender's KakaoTalk name and the room's title, kept with a call that starts a meeting.
  readonly senderName?: string | null;
  readonly roomName?: string | null;
};

export { ROOM_CHOICE_JOB };

export type RoomRowLocked = NonNullable<Awaited<ReturnType<typeof lockRoomRow>>>;

// Whether a choice job for this meeting is still to run or running: a
// confirmation or a cancel meanwhile queues no second one.
export async function choiceInFlight(tx: Transaction, groupMeetingId: string) {
  const [row] = await tx`
    select 1 from app.jobs where kind = ${ROOM_CHOICE_JOB} and state in ('pending', 'running') and payload ->> 'groupMeetingId' = ${groupMeetingId}
    limit 1
  `;
  return row !== undefined;
}

async function queueChoice(tx: Transaction, row: RoomRowLocked, groupMeetingId: string, key: string, payload: Record<string, unknown>) {
  await publishJob(tx, {
    dedupeKey: `choice:${key}`,
    kind: ROOM_CHOICE_JOB,
    maxAttempts: 3,
    payload: { bindingId: row.id, groupId: row.group_id, groupMeetingId, key, ...payload },
  });
}

// The organizer's confirmation: a closed meeting with that option shown books
// it through group-scheduling's host choice, in a job of its own (the choice
// calls Google, and the receipt is held while this runs). A meeting being
// booked gets the job too, which resumes or settles that choice, but never a
// second job while one is in flight.
//
// The same internals serve the model's tools (kakaotalk-room-tools.ts, group-
// room-actions-in-words design 3): inputId names the call's input, so that a
// refusal line stands in for the model's reply as a tool's lines do.
export async function confirmFromRoom(tx: Transaction, deps: RoomMeetingDependencies, row: RoomRowLocked, position: number, key: string, exact: boolean, inputId: string | null = null) {
  if (!row.group_meeting_id || row.detached) return false;
  const group = await readGroup(tx, row.group_meeting_id);
  if (!group) return false;
  // A choice in words counts only once options were posted: before the close,
  // "1번이요" may be about anything, and it goes on as an ordinary message.
  if (!exact && group.state !== "closed" && group.state !== "booking") return false;
  if (group.state === "collecting") {
    await postRoomLine(tx, deps, row.group_id, `${row.id}:not-closed:${key}`, ROOM_LINES.notClosed(), { answers: key, inputId, limited: true });
    return true;
  }
  if (group.state !== "closed" && group.state !== "booking") return false;
  if (group.state === "closed") {
    const shown = (await readOptions(tx, group.id)).slice(0, Math.max(group.notice_shown, 0));
    if (!shown.some((option) => option.position === position)) {
      await postRoomLine(tx, deps, row.group_id, `${row.id}:no-option:${key}`, ROOM_LINES.noSuchOption(position), { answers: key, inputId, limited: true });
      return true;
    }
  }
  if (await choiceInFlight(tx, group.id)) {
    await postRoomLine(tx, deps, row.group_id, `${row.id}:in-flight:${key}`, ROOM_LINES.bookingPending(), { answers: key, inputId, limited: true });
    return true;
  }
  await queueChoice(tx, row, group.id, key, { position });
  return true;
}

// The organizer's cancel of the room's start or meeting, for the command and
// the tool alike. A choice stuck past its write's flight: the job asks the
// calendar first, and cancels only when no event exists (design 6, as built).
export async function cancelRoomMeeting(tx: Transaction, deps: RoomMeetingDependencies, row: RoomRowLocked, key: string, inputId: string | null = null) {
  const cancelled = await cancelFromRoom(tx, deps, row, key, inputId);
  if (cancelled === "booking_stuck" && row.group_meeting_id) {
    if (!(await choiceInFlight(tx, row.group_meeting_id))) await queueChoice(tx, row, row.group_meeting_id, key, { mode: "cancel" });
    else await postRoomLine(tx, deps, row.group_id, `${row.id}:in-flight:${key}`, ROOM_LINES.bookingPending(), { answers: key, inputId, limited: true });
  }
  return cancelled;
}

// Anyone's stop (design 8), for the command and the tool alike: under the
// room's group row, a call whose start is queued or running starts nothing
// (design 13), and a live binding is detached. A start with no meeting yet has
// no binding: stop leaves it as it is. Whether the room was detached.
export async function stopRoom(tx: Transaction, deps: RoomMeetingDependencies, groupId: string, key: string, inputId: string | null = null) {
  await lockRoom(tx, groupId);
  const withdrawn = await withdrawPendingCalls(tx, deps.tokenKeys, groupId);
  const row = await lockRoomRow(tx, groupId);
  const detached = row ? await detachRoom(tx, deps, row, key, "stop", Date.now, inputId) : null;
  if (!detached && withdrawn > 0) await postRoomLine(tx, deps, groupId, `stopped:${key}`, ROOM_LINES.stopped(), { answers: key, inputId, limited: true });
  return detached !== null;
}

// A call that starts a meeting (design 13): under the group's daily reply
// limits, which it counts toward once its job is recorded, its facts are kept
// and the job queued; over them it is no start, and is kept as context as any
// call over them is. Whether it was queued.
async function queueCallStart(tx: Transaction, deps: RoomCommandDependencies, group: { readonly id: string; readonly room_hash: string }, message: RoomMessage & { readonly userHash: string }) {
  if (!(await mayAnswer(tx, { id: group.id, roomHash: group.room_hash }, deps.replyLimits ?? groupSettings()))) return false;
  await keepCall(tx, deps.tokenKey, group.id, message.receiptId, {
    name: message.senderName ?? null,
    roomName: message.roomName ?? null,
    text: message.text,
    userHash: message.userHash,
  });
  await publishJob(tx, { dedupeKey: message.receiptId, kind: ROOM_CALL_JOB, maxAttempts: 3, payload: { groupId: group.id, receiptId: message.receiptId } });
  return true;
}

// Handles one group message before the group conversation; "command" when it
// was a command, or a call that starts a meeting, and is not passed on, null
// to treat it as any group message.
export async function handleRoomMessage(tx: Transaction, deps: RoomCommandDependencies, message: RoomMessage): Promise<"command" | null> {
  if (!deps.enabled || deps.activeRelay !== "mac" || !message.userHash) return null;
  const sender = { ...message, userHash: message.userHash };
  const [group] = await tx<{ id: string; open_chat: boolean | null; room_hash: string }[]>`
    select id, open_chat, room_hash from app.kakaotalk_groups
    where room_hash = ${channelHash(deps.tokenKey, "kakaotalk", "space", message.roomId)} and left_at is null
  `;
  // An open chat, or a room the relay has not said is not one (design 10).
  if (!group || group.open_chat !== false) return null;
  const command = parseRoomCommand(message.text, deps.names);
  const key = message.receiptId;

  if (command?.kind === "kickout") {
    await kickoutRoom(tx, deps, group.id, key);
    return "command";
  }
  // Anyone's help (design 22): the one fixed line, one of the room's limited lines.
  if (command?.kind === "help") {
    await postRoomLine(tx, deps, group.id, `help:${key}`, ROOM_LINES.help(), { answers: key, limited: true });
    return "command";
  }
  if (command?.kind === "stop") {
    await stopRoom(tx, deps, group.id, key);
    return "command";
  }
  // Every other message that is no command and no call goes on untouched,
  // without the room's row lock.
  if (!command && !callsAssistant(message.text, deps.names)) return null;
  const seen = await roomRowOf(tx, group.id);
  // A call that addresses the account, is no command and no dismissal, in a
  // room with no live meeting, starts one (design 13).
  if (!command && !(await holdsLiveMeeting(tx, seen))) {
    const rest = addressedRest(message.text, deps.names);
    if (rest === null || DISMISSAL.test(rest)) return null;
    return (await queueCallStart(tx, deps, group, sender)) ? "command" : null;
  }
  if (command?.kind === "cancel") {
    // The caller's 취소 withdraws their own call whose start is queued or
    // running. No room lock here: a 취소 that withdraws nothing goes on to the
    // conversation, whose own connection records the group's rows.
    const withdrawn = await withdrawPendingCalls(tx, deps.tokenKeys, group.id, message.userHash);
    if (withdrawn > 0 && (!seen || (await organizerOf(tx, seen)) !== message.userHash)) {
      await postRoomLine(tx, deps, group.id, `withdrawn:${key}`, ROOM_LINES.cancelledStart(DEFAULT_PURPOSE), { answers: key });
      return "command";
    }
  }
  if (!seen) return null;
  const organizer = await organizerOf(tx, seen);
  if (organizer === null || organizer !== message.userHash) return null;
  const row = await lockRoomRow(tx, group.id);
  if (row?.id !== seen.id) return null;

  const live = Boolean(row.group_meeting_id) && !row.detached;
  if (command?.kind === "confirm") {
    if (await confirmFromRoom(tx, deps, row, command.position, key, command.exact)) return "command";
    // A choice in words that booked nothing is the message it was before
    // design 18: the organizer's call in a detached room still re-attaches it.
    if (command.exact) return null;
  }
  if (command?.kind === "cancel") {
    return (await cancelRoomMeeting(tx, deps, row, key)) ? "command" : null;
  }
  if (command?.kind === "own_claim") return (await confirmClaimFromRoom(tx, deps, row, key)) ? "command" : null;
  if (command?.kind === "close" && live) return (await closeFromRoom(tx, deps, row, key)) ? "command" : null;
  if (command?.kind === "more" && live) return (await moreFromRoom(tx, deps, row, key)) ? "command" : null;

  // The organizer's call in a room whose meeting was detached re-attaches it
  // (design 8), unless the account is leaving the room: then the call is
  // taken and nothing is said (issue #706).
  if (row.group_meeting_id && row.detached && callsAssistant(message.text, deps.names)) {
    await reattachRoom(tx, deps, row, key, null, key);
    return "command";
  }
  return null;
}

// The room's command settings: the active relay and the account's names, from
// the environment the receipt job runs in.
export function roomCommandDependencies(base: RoomMeetingDependencies, env: Readonly<Record<string, string | undefined>> = process.env): RoomCommandDependencies {
  const settings = groupSettings(env);
  return { ...base, activeRelay: activeRelayOf(env), enabled: roomMeetingsEnabled(env), names: settings.names, replyLimits: settings };
}

// ---------------------------------------------------------------------------
// The choice job

export type RoomChoiceDependencies = { readonly close: GroupCloseDependencies; readonly keys: RoomPostKeys; readonly origin: string };

function roomChoiceDependenciesFromEnvironment(): RoomChoiceDependencies {
  const close = groupCloseDependenciesFromEnvironment();
  return { close, keys: { tokenKey: close.tokenKeys[0]!, tokenKeys: close.tokenKeys }, origin: close.origin ?? process.env.APP_ORIGIN?.trim() ?? "https://findmeatime.com" };
}

// Whether the binding the job was queued for is still the meeting's live one:
// a line goes only into a room still bound to it.
async function stillBound(tx: Transaction, groupMeetingId: string, bindingId: string) {
  const binding = await roomBindingOf(tx, groupMeetingId);
  return binding !== null && binding.id === bindingId && !binding.detached;
}

// kakaotalk_room_choice: books the organizer's option as the host's choice
// (for a meeting with no host, as booked with no event: design 12),
// or (mode "cancel") settles a choice stuck past its write's flight before the
// organizer's cancel: an event the calendar holds is recorded as booked, and
// with none the choice is released and the meeting cancelled. The
// confirmation and the binding's end are the booking's own (group-close.ts);
// here the host is told, or a room still bound to the meeting is told why
// nothing was booked, with no reason when the host's calendar is busy and
// nothing at all for a meeting no longer closed.
export function createRoomChoiceHandler(load: () => RoomChoiceDependencies = roomChoiceDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const { bindingId, groupId, groupMeetingId, key, mode, position } = job.payload as Record<string, unknown>;
    if (typeof groupMeetingId !== "string" || typeof groupId !== "string" || typeof bindingId !== "string" || typeof key !== "string") return { booked: false };
    const deps = load();
    if (mode === "cancel") {
      const settled = await settleStuckChoice(deps.close, groupMeetingId);
      if (settled === "released" || settled === "not_booking") {
        const room = { db: deps.close.db, origin: deps.origin, ...deps.keys };
        const row = await lockRoomRow(tx, groupId);
        const group = await readGroup(tx, groupMeetingId, { lock: true });
        if (row?.group_meeting_id === groupMeetingId && group && (group.state === "collecting" || group.state === "closed")) {
          await cancelMeeting(tx, room, row, group, key);
          return { cancelled: true };
        }
        return { cancelled: false };
      }
      if (settled !== "booked" && (await stillBound(tx, groupMeetingId, bindingId))) {
        await postRoomLine(tx, deps.keys, groupId, `${bindingId}:choice:${key}`, ROOM_LINES.bookingPending(), { answers: key, limited: true });
      }
      return { cancelled: false, settled };
    }
    if (typeof position !== "number") return { booked: false };
    const outcome = await chooseGroupOption(deps.close, groupMeetingId, position);
    if (outcome.booked) {
      const group = await readGroup(tx, groupMeetingId);
      // A meeting with no host has nobody to tell.
      if (group?.host_account_id && !outcome.already) {
        const language = await hostConversationLanguage(tx, group.host_account_id);
        await noticeRoomHost(
          tx,
          deps.keys,
          group.host_account_id,
          `${bindingId}:booked`,
          ROOM_HOST_NOTICES[language].booked(group.purpose, requestRef(group.id), optionLine(outcome.option, group.timezone, language)),
        );
      }
      return { booked: true };
    }
    // A meeting no longer closed (cancelled, lapsed) gets no line, and a room
    // that is no longer bound to it gets none either.
    if (outcome.problem === "not_closed" || !(await stillBound(tx, groupMeetingId, bindingId))) return { booked: false, problem: outcome.problem };
    const text =
      outcome.problem === "host_busy"
        ? ROOM_LINES.optionGone(position)
        : outcome.problem === "no_such_option"
          ? ROOM_LINES.noSuchOption(position)
          : outcome.problem === "booking_in_progress" || outcome.problem === "calendar_uncertain"
            ? ROOM_LINES.bookingPending()
            : ROOM_LINES.bookingFailed();
    await postRoomLine(tx, deps.keys, groupId, `${bindingId}:choice:${key}`, text, { answers: key, limited: true });
    return { booked: false, problem: outcome.problem };
  };
}
