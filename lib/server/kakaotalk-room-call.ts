import { addDays, currentTime, localDate } from "../contracts/timezone";
import { cleanPurpose } from "./channel-texts";
import { groupTermsProblem } from "./group-meetings";
import type { JobHandler } from "./jobs";
import { activeRelayOf, type RelayKind } from "./kakaotalk";
import { consumeCallContext, readCallContext, readGroupCall, releaseGroupCall, ROOM_CALL_JOB } from "./kakaotalk-groups";
import { ROOM_HORIZON_DAYS, type RoomMeetingDependencies, roomMeetingDependenciesFromEnvironment, ROOM_TIMEZONE, startFromCall } from "./kakaotalk-room-meetings";
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import { type CallExtractor, type CallTerms, CONTEXT_CHARACTERS, type ContextExtractor, modelCallExtractor, modelContextExtractor } from "./kakaotalk-room-terms";
import type { Principal } from "./model-limits";
import { redactCredentials } from "./redaction";

// kakaotalk_room_call (group-chat-scheduling design 13): a call in a room with
// no live meeting starts one, before and without the group conversation. The
// receipt job kept the call's facts and queued this job
// (kakaotalk-room-commands.ts); here
//   1. the calling message alone is read for its terms, as a tool call's is;
//      a failed reading states nothing, and the call still starts;
//   2. only when it left a term out, the room's kept messages up to the call
//      are read for the terms the group was arranging, as data, through the
//      same bounded fields; a term read there that fails a bound (a purpose
//      that reads as a link or a number, dates past the horizon or that cannot
//      be searched) is dropped, never refused, so the room's messages can
//      neither refuse nor shape a start beyond its terms;
//   3. startFromCall starts the meeting with what the call states, then what
//      the context gave, then the defaults, in this job's transaction, and its
//      introduction states the terms used;
//   4. the call's facts and the context up to it are consumed with the start,
//      whatever it did, so a retry finds nothing to do and no later reading
//      sees the same messages.

export { ROOM_CALL_JOB };

export type RoomCallDependencies = RoomMeetingDependencies & {
  // KAKAOTALK_ROOM_MEETINGS and KAKAOTALK_ACTIVE_RELAY as the job runs: a
  // switch made since the receipt starts nothing.
  readonly enabled: boolean;
  readonly activeRelay: RelayKind;
  // Read the calling message alone, and the room's kept messages; the model's readings by default.
  readonly callExtractor?: (principal: Principal, workId: string) => CallExtractor;
  readonly contextExtractor?: (principal: Principal, workId: string) => ContextExtractor;
};

function roomCallDependenciesFromEnvironment(): RoomCallDependencies {
  return { ...roomMeetingDependenciesFromEnvironment(), activeRelay: activeRelayOf(process.env), enabled: roomMeetingsEnabled() };
}

const NO_TERMS: CallTerms = { durationMinutes: null, participants: null, purpose: null, rangeEnd: null, rangeStart: null };

const missesTerms = (terms: CallTerms) => terms.purpose === null || terms.durationMinutes === null || terms.rangeStart === null || terms.participants === null;

// The kept lines a context reading sees: each with its local time, redacted as
// any input is, the newest that fit, oldest first.
function contextLines(context: readonly { readonly line: string; readonly at: Date }[]) {
  const lines: string[] = [];
  let length = 0;
  for (const entry of [...context].reverse()) {
    const line = `[${currentTime(ROOM_TIMEZONE, entry.at).now}] ${redactCredentials(entry.line, { bareUuids: true })}`;
    length += line.length + 1;
    if (length > CONTEXT_CHARACTERS) break;
    lines.unshift(line);
  }
  return lines;
}

// A context term that fails a bound is dropped; only the calling message's own
// terms can refuse a start.
function boundedContext(read: CallTerms | null, today: string): CallTerms {
  if (!read) return NO_TERMS;
  const range =
    read.rangeStart && read.rangeEnd && read.rangeStart <= addDays(today, ROOM_HORIZON_DAYS) && !groupTermsProblem({ rangeEnd: read.rangeEnd, rangeStart: read.rangeStart }, today)
      ? { rangeEnd: read.rangeEnd, rangeStart: read.rangeStart }
      : { rangeEnd: null, rangeStart: null };
  return { durationMinutes: read.durationMinutes, participants: read.participants, purpose: read.purpose && cleanPurpose(read.purpose) ? read.purpose : null, ...range };
}

// What the call states, then what the context gave for the rest.
function filled(stated: CallTerms, context: CallTerms): CallTerms {
  const range = stated.rangeStart && stated.rangeEnd ? { rangeEnd: stated.rangeEnd, rangeStart: stated.rangeStart } : { rangeEnd: context.rangeEnd, rangeStart: context.rangeStart };
  return {
    durationMinutes: stated.durationMinutes ?? context.durationMinutes,
    participants: stated.participants ?? context.participants,
    purpose: stated.purpose ?? context.purpose,
    ...range,
  };
}

const termsOf = (read: CallTerms): CallTerms => ({
  durationMinutes: read.durationMinutes,
  participants: read.participants,
  purpose: read.purpose,
  rangeEnd: read.rangeEnd,
  rangeStart: read.rangeStart,
});

export function createRoomCallHandler(load: () => RoomCallDependencies = roomCallDependenciesFromEnvironment): JobHandler {
  const handler: JobHandler = async (tx, job) => {
    const groupId = typeof job.payload.groupId === "string" ? job.payload.groupId : null;
    const receiptId = typeof job.payload.receiptId === "string" ? job.payload.receiptId : null;
    if (!groupId || !receiptId) return { started: false };
    const deps = load();
    // Room meetings off, or the phone made the active relay, since the
    // receipt: nothing starts, and the call's context stays (design 10, 11).
    if (!deps.enabled || deps.activeRelay !== "mac") {
      await releaseGroupCall(tx, receiptId);
      return { started: false };
    }
    // A retry after the start committed finds the call's facts gone.
    const call = await readGroupCall(tx, deps.tokenKeys, groupId, receiptId);
    if (!call) return { started: false };

    const principal: Principal = { id: groupId, type: "kakaotalk_group" };
    const today = localDate(new Date(), ROOM_TIMEZONE);
    const read = await (deps.callExtractor ?? modelCallExtractor)(principal, receiptId)(redactCredentials(call.text, { bareUuids: true }), today);
    const stated = read ? termsOf(read) : NO_TERMS;
    const context = await readCallContext(tx, deps.tokenKeys, groupId, receiptId);
    const lines = missesTerms(stated) ? contextLines(context) : [];
    const fromContext = lines.length > 0 ? await (deps.contextExtractor ?? modelContextExtractor)(principal, receiptId)(lines, today) : null;

    const result = await startFromCall(
      deps,
      {
        asks: true,
        groupId,
        inputId: null,
        organizerHash: call.userHash,
        organizerName: call.name,
        receiptId,
        stated,
        terms: filled(stated, boundedContext(fromContext, today)),
      },
      tx,
    );
    await consumeCallContext(
      tx,
      groupId,
      receiptId,
      context.map((entry) => entry.id),
    );
    return { outcome: result.outcome, started: result.outcome === "created" || result.outcome === "replaced" };
  };

  // A call whose start kept failing leaves no facts behind; its context stays
  // for the room's next call.
  handler.onExhausted = async (tx, job) => {
    if (typeof job.payload.receiptId === "string") await releaseGroupCall(tx, job.payload.receiptId);
  };
  return handler;
}
