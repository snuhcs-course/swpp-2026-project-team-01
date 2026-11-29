import { ROOM_HOST_NOTICES, ROOM_LINES } from "./channel-texts";
import { hostConversationLanguage } from "./channel-language";
import type { Transaction } from "./database";
import { chooseGroupOption, type GroupCloseDependencies, groupCloseDependenciesFromEnvironment, optionLine, readOptions } from "./group-close";
import { readGroup } from "./group-meetings";
import { type JobHandler, publishJob } from "./jobs";
import { activeRelayOf, type RelayKind } from "./kakaotalk";
import { callsAssistant, groupSettings } from "./kakaotalk-groups";
import {
  cancelFromRoom,
  closeFromRoom,
  detachRoom,
  kickoutRoom,
  lockRoomRow,
  moreFromRoom,
  roomRowOf,
  organizerOf,
  reattachRoom,
  type RoomMeetingDependencies,
} from "./kakaotalk-room-meetings";
import { noticeRoomHost, postRoomLine, type RoomPostKeys } from "./kakaotalk-room-posts";
import { channelHash } from "./photon-receiver";
import { requestRef } from "./request-ref";

// The KakaoTalk room's fixed commands (group-chat-scheduling design 7, task
// 3.1), handled in the receipt job before a group message reaches the group
// conversation, whether or not it calls the account, so no instruction
// planted in the room's messages can close, cancel, book or detach anything
// through the model:
//
//   <n>번으로 확정 / <n>번 확정   the organizer of the room's closed meeting books option n
//   <name> 마감                  the organizer closes the collecting meeting early
//   <name> 취소                  the organizer cancels the start, or the meeting that is not booked
//   <name> stop / <name> 그만    anyone detaches the room; the meeting stays open on its link
//   /kickout (the whole message) anyone makes the account post a goodbye and leave
//   <name> 더                    the organizer asks for the closed meeting's next options
//
// The sender is only ever the hash of the relay event's senderUserId: a
// display name never counts, and a confirmation, close, cancel or "more" from
// any other user ID is no command and passes on as an ordinary message. The
// organizer's call in a room whose meeting was detached re-attaches it here,
// whatever the model would answer. Nothing here applies to an open chat, to a
// room whose open-chat flag the relay has not sent, or while the phone is the
// active relay. Every reply is a fixed line (ROOM_LINES).

export type RoomCommand =
  | { readonly kind: "kickout" }
  | { readonly kind: "confirm"; readonly position: number }
  | { readonly kind: "close" }
  | { readonly kind: "cancel" }
  | { readonly kind: "stop" }
  | { readonly kind: "more" };

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const LATIN = /^[\x20-\x7e]+$/;

// The message with the account's name taken off its front ("@타임래빗 마감",
// "타임래빗, 마감", "타임래빗아 마감"), and whether it was there.
function withoutName(text: string, names: readonly string[]) {
  const normalized = text.normalize("NFKC").replace(/\s+/gu, " ").trim();
  for (const name of [...names].sort((a, b) => b.length - a.length)) {
    const pattern = new RegExp(`^@?${escape(name)}${LATIN.test(name) ? "(?![A-Za-z0-9])" : "(?:아|야|님|씨)?"}(?:[\\s,.!~:]+|$)`, LATIN.test(name) ? "i" : "u");
    const match = pattern.exec(normalized);
    if (match) return { named: true, rest: normalized.slice(match[0].length).trim() };
  }
  return { named: false, rest: normalized };
}

// The fixed command a message is, or null. A bare "그만" or "stop" without the
// account's name is an ordinary message: they are common words in a chat.
export function parseRoomCommand(text: string, names: readonly string[] = groupSettings().names): RoomCommand | null {
  if (text.trim() === "/kickout") return { kind: "kickout" };
  const { named, rest } = withoutName(text, names);
  const bare = rest.replace(/[.!~]+$/u, "").trim();
  const confirm = /^(\d{1,2})\s*번\s*(?:으로\s*)?확정$/u.exec(bare);
  if (confirm) return { kind: "confirm", position: Number(confirm[1]) };
  if (!named) return null;
  if (bare === "마감") return { kind: "close" };
  if (bare === "취소") return { kind: "cancel" };
  if (/^(?:stop|그만)$/iu.test(bare)) return { kind: "stop" };
  if (/^(?:더|더 보여\s?줘|다른 시간)$/u.test(bare)) return { kind: "more" };
  return null;
}

export type RoomCommandDependencies = RoomMeetingDependencies & {
  readonly activeRelay: RelayKind;
  readonly names: readonly string[];
};

export type RoomMessage = {
  readonly receiptId: string;
  readonly roomId: string;
  readonly text: string;
  // The hash of the relay event's senderUserId (kakaotalkUserHash).
  readonly userHash: string | null;
};

export const ROOM_CHOICE_JOB = "kakaotalk_room_choice";

// The organizer's confirmation: a closed meeting with that option shown books
// it through group-scheduling's host choice, in a job of its own (the choice
// calls Google, and the receipt is held while this runs).
async function confirmFromRoom(tx: Transaction, deps: RoomCommandDependencies, row: Awaited<ReturnType<typeof lockRoomRow>> & object, position: number, key: string) {
  if (!row.group_meeting_id || row.detached) return false;
  const group = await readGroup(tx, row.group_meeting_id);
  if (!group) return false;
  if (group.state === "collecting") {
    await postRoomLine(tx, deps, row.group_id, `${row.id}:not-closed:${key}`, ROOM_LINES.notClosed());
    return true;
  }
  if (group.state !== "closed" && group.state !== "booking") return false;
  if (group.state === "closed") {
    const shown = (await readOptions(tx, group.id)).slice(0, Math.max(group.notice_shown, 0));
    if (!shown.some((option) => option.position === position)) {
      await postRoomLine(tx, deps, row.group_id, `${row.id}:no-option:${key}`, ROOM_LINES.noSuchOption(position));
      return true;
    }
  }
  await publishJob(tx, {
    dedupeKey: `choice:${key}`,
    kind: ROOM_CHOICE_JOB,
    maxAttempts: 3,
    payload: { bindingId: row.id, groupId: row.group_id, groupMeetingId: group.id, key, position },
  });
  return true;
}

// Handles one group message before the group conversation; "command" when it
// was a command and is not passed on, null to treat it as any group message.
export async function handleRoomMessage(tx: Transaction, deps: RoomCommandDependencies, message: RoomMessage): Promise<"command" | null> {
  if (deps.activeRelay !== "mac" || !message.userHash) return null;
  const [group] = await tx<{ id: string; open_chat: boolean | null }[]>`
    select id, open_chat from app.kakaotalk_groups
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
  if (command?.kind === "stop") {
    // A start with no meeting yet has no binding: stop leaves it as it is.
    const row = await lockRoomRow(tx, group.id);
    if (row) await detachRoom(tx, deps, row, key, "stop");
    return "command";
  }
  // Every other message that is no command and no call goes on untouched,
  // without the room's row lock.
  if (!command && !callsAssistant(message.text, deps.names)) return null;
  const seen = await roomRowOf(tx, group.id);
  if (!seen) return null;
  const organizer = await organizerOf(tx, seen);
  if (organizer === null || organizer !== message.userHash) return null;
  const row = await lockRoomRow(tx, group.id);
  if (row?.id !== seen.id) return null;

  const live = Boolean(row.group_meeting_id) && !row.detached;
  if (command?.kind === "confirm") return (await confirmFromRoom(tx, deps, row, command.position, key)) ? "command" : null;
  if (command?.kind === "cancel") return (await cancelFromRoom(tx, deps, row, key)) ? "command" : null;
  if (command?.kind === "close" && live) return (await closeFromRoom(tx, deps, row, key)) ? "command" : null;
  if (command?.kind === "more" && live) return (await moreFromRoom(tx, deps, row, key)) ? "command" : null;

  // The organizer's call in a room whose meeting was detached re-attaches it (design 8).
  if (row.group_meeting_id && row.detached && callsAssistant(message.text, deps.names)) {
    await reattachRoom(tx, deps, row, key, null);
    return "command";
  }
  return null;
}

// The room's command settings: the active relay and the account's names, from
// the environment the receipt job runs in.
export function roomCommandDependencies(base: RoomMeetingDependencies, env: Readonly<Record<string, string | undefined>> = process.env): RoomCommandDependencies {
  return { ...base, activeRelay: activeRelayOf(env), names: groupSettings(env).names };
}

// ---------------------------------------------------------------------------
// The choice job

export type RoomChoiceDependencies = { readonly close: GroupCloseDependencies; readonly keys: RoomPostKeys };

function roomChoiceDependenciesFromEnvironment(): RoomChoiceDependencies {
  const close = groupCloseDependenciesFromEnvironment();
  return { close, keys: { tokenKey: close.tokenKeys[0]!, tokenKeys: close.tokenKeys } };
}

// kakaotalk_room_choice: books the organizer's option as the host's choice.
// The confirmation and the binding's end are the booking's own
// (group-close.ts); here the host is told, or the room is told why nothing was
// booked, with no reason when the host's calendar is busy.
export function createRoomChoiceHandler(load: () => RoomChoiceDependencies = roomChoiceDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const { bindingId, groupId, groupMeetingId, key, position } = job.payload as Record<string, unknown>;
    if (typeof groupMeetingId !== "string" || typeof groupId !== "string" || typeof bindingId !== "string" || typeof key !== "string" || typeof position !== "number") {
      return { booked: false };
    }
    const deps = load();
    const outcome = await chooseGroupOption(deps.close, groupMeetingId, position);
    if (outcome.booked) {
      const group = await readGroup(tx, groupMeetingId);
      if (group && !outcome.already) {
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
    const text =
      outcome.problem === "host_busy"
        ? ROOM_LINES.optionGone(position)
        : outcome.problem === "no_such_option"
          ? ROOM_LINES.noSuchOption(position)
          : outcome.problem === "booking_in_progress" || outcome.problem === "calendar_uncertain"
            ? ROOM_LINES.bookingPending()
            : ROOM_LINES.bookingFailed();
    await postRoomLine(tx, deps.keys, groupId, `${bindingId}:choice:${key}`, text);
    return { booked: false, problem: outcome.problem };
  };
}
