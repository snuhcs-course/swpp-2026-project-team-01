import { addDays, currentTime, localDate } from "../contracts/timezone";
import { cleanPlace, cleanPurpose, ROOM_LINES } from "./channel-texts";
import { agentUrlFromEnvironment, type ConversationDependencies, eveRuntime } from "./conversations";
import type { Queryable } from "./database";
import { groupTermsProblem } from "./group-meetings";
import { internalSigningKey } from "./internal-bearer";
import type { JobHandler } from "./jobs";
import { activeRelayOf, type RelayKind } from "./kakaotalk";
import {
  callKept,
  consumeCallContext,
  keepCallAsContext,
  readCallContext,
  readGroupCall,
  receiveGroupMessage,
  releaseGroupCall,
  ROOM_CALL_JOB,
} from "./kakaotalk-groups";
import { ROOM_HORIZON_DAYS, type RoomMeetingDependencies, roomMeetingDependenciesFromEnvironment, ROOM_TIMEZONE, startFromCall } from "./kakaotalk-room-meetings";
import { postRoomLine, roomIdOf } from "./kakaotalk-room-posts";
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import {
  type CallExtractor,
  type CallTerms,
  CONTEXT_CHARACTERS,
  type ContextExtractor,
  givesTerms,
  modelCallExtractor,
  modelContextExtractor,
  withoutStrayPlace,
} from "./kakaotalk-room-terms";
import type { Principal } from "./model-limits";
import { redactCredentials } from "./redaction";

// kakaotalk_room_call (group-chat-scheduling design 13 and 15): a call in a
// room with no live meeting starts one, before and without the group
// conversation. The receipt job kept the call's facts and queued this job
// (kakaotalk-room-commands.ts); here
//   1. the calling message alone is read for its terms, as a tool call's is;
//      a failed reading states nothing and reads no context, so earlier
//      messages never stand in for what the caller may have said: the room
//      is told that nothing started, and the call is kept as context;
//   2. a call that asks the account something that is not arranging a meeting
//      ("뭘 할 수 있어?") and states no term, and, within 12 hours of the
//      room's meeting being booked, a call that states no term itself
//      ("Thyme 고마워"), are handed to the group conversation instead of
//      starting a meeting nobody asked for;
//   3. only when the reading left a term out, the room's kept messages up to
//      the call are read for the terms the group was arranging, as data,
//      through the same bounded fields; a term read there that fails a bound
//      (a purpose that is more than 15 letters and spaces, or holds a digit or
//      a mark; dates past the horizon or that cannot be searched) is dropped,
//      never refused, so the room's messages can neither refuse a start nor
//      put another member's words in its line;
//   4. startFromCall starts the meeting with what the call states, then what
//      the context gave, then the defaults, in this job's transaction, and its
//      introduction states the terms used. The dates have no default: with
//      none from the call or the room, it asks the room for them in one line
//      and starts nothing;
//   5. the call's facts and the context up to it are consumed with the start,
//      whatever it did, so a retry finds nothing to do and no later reading
//      sees the same messages. A call asked for its dates is kept as a line of
//      context instead, with the context it read, so the call that answers
//      with the dates still finds the purpose or the length said before it. A
//      call a stop, a /kickout or its caller's 취소 withdrew meanwhile starts
//      nothing.

export { ROOM_CALL_JOB };

// How long after a booking a call that states no term goes to the conversation.
export const AFTER_BOOKING_HOURS = 12;
// The longest purpose taken from the room's earlier messages.
export const CONTEXT_PURPOSE_LIMIT = 15;

export type RoomCallDependencies = RoomMeetingDependencies & {
  // KAKAOTALK_ROOM_MEETINGS and KAKAOTALK_ACTIVE_RELAY as the job runs: a
  // switch made since the receipt starts nothing.
  readonly enabled: boolean;
  readonly activeRelay: RelayKind;
  // The group conversation a call after a booking is handed to.
  readonly conversation: ConversationDependencies;
  // Read the calling message alone, and the room's kept messages; the model's readings by default.
  readonly callExtractor?: (principal: Principal, workId: string) => CallExtractor;
  readonly contextExtractor?: (principal: Principal, workId: string) => ContextExtractor;
};

function roomCallDependenciesFromEnvironment(): RoomCallDependencies {
  const room = roomMeetingDependenciesFromEnvironment();
  return {
    ...room,
    activeRelay: activeRelayOf(process.env),
    conversation: { db: room.db, runtime: eveRuntime(agentUrlFromEnvironment()), signingKey: internalSigningKey() },
    enabled: roomMeetingsEnabled(),
  };
}

const NO_TERMS: CallTerms = { durationMinutes: null, participants: null, place: null, purpose: null, rangeEnd: null, rangeStart: null };

const missesTerms = (terms: CallTerms) => terms.purpose === null || terms.durationMinutes === null || terms.rangeStart === null || terms.participants === null;
const statesTerm = (terms: CallTerms) => givesTerms(terms) || terms.purpose !== null;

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

// A purpose taken from another member's words becomes the bot's line and, for
// a recognized host, an event title: only a short name of letters and spaces.
function contextPurpose(purpose: string | null) {
  const text = purpose?.normalize("NFKC").replace(/\s+/gu, " ").trim() ?? "";
  return text && Array.from(text).length <= CONTEXT_PURPOSE_LIMIT && /^[\p{L} ]+$/u.test(text) && cleanPurpose(text) ? text : null;
}

// A place taken from another member's words (design 24): bounded as a
// context purpose is, a short name of letters and spaces.
function contextPlace(place: string | null) {
  const text = cleanPlace(place);
  return text && Array.from(text).length <= CONTEXT_PURPOSE_LIMIT && /^[\p{L} ]+$/u.test(text) ? text : null;
}

// A context term that fails a bound is dropped; only the calling message's own
// terms can refuse a start.
function boundedContext(read: CallTerms | null, today: string): CallTerms {
  if (!read) return NO_TERMS;
  const range =
    read.rangeStart && read.rangeEnd && read.rangeStart <= addDays(today, ROOM_HORIZON_DAYS) && !groupTermsProblem({ rangeEnd: read.rangeEnd, rangeStart: read.rangeStart }, today)
      ? { rangeEnd: read.rangeEnd, rangeStart: read.rangeStart }
      : { rangeEnd: null, rangeStart: null };
  return { durationMinutes: read.durationMinutes, participants: read.participants, place: contextPlace(read.place ?? null), purpose: contextPurpose(read.purpose), ...range };
}

// What the call states, then what the context gave for the rest.
function filled(stated: CallTerms, context: CallTerms): CallTerms {
  const range = stated.rangeStart && stated.rangeEnd ? { rangeEnd: stated.rangeEnd, rangeStart: stated.rangeStart } : { rangeEnd: context.rangeEnd, rangeStart: context.rangeStart };
  return {
    durationMinutes: stated.durationMinutes ?? context.durationMinutes,
    participants: stated.participants ?? context.participants,
    place: stated.place ?? context.place ?? null,
    purpose: stated.purpose ?? context.purpose,
    ...range,
  };
}

const termsOf = (read: CallTerms): CallTerms => ({
  durationMinutes: read.durationMinutes,
  participants: read.participants,
  place: read.place ?? null,
  purpose: read.purpose,
  rangeEnd: read.rangeEnd,
  rangeStart: read.rangeStart,
});

// Whether the room's latest ended binding ended with its meeting booked, in
// the last AFTER_BOOKING_HOURS.
async function justBooked(q: Queryable, groupId: string) {
  const [latest] = await q<{ booked: boolean }[]>`
    select m.state = 'booked' as booked from app.kakaotalk_room_meetings r join app.group_meetings m on m.id = r.group_meeting_id
    where r.group_id = ${groupId} and r.ended_at > now() - make_interval(hours => ${AFTER_BOOKING_HOURS})
    order by r.ended_at desc limit 1
  `;
  return latest?.booked === true;
}

export function createRoomCallHandler(load: () => RoomCallDependencies = roomCallDependenciesFromEnvironment): JobHandler {
  const handler: JobHandler = async (tx, job) => {
    const groupId = typeof job.payload.groupId === "string" ? job.payload.groupId : null;
    const receiptId = typeof job.payload.receiptId === "string" ? job.payload.receiptId : null;
    if (!groupId || !receiptId) return { started: false };
    const deps = load();
    // A retry after the start committed, or a call withdrawn, finds the call's facts gone.
    const call = await readGroupCall(tx, deps.tokenKeys, groupId, receiptId);
    if (!call) return { started: false };
    // Room meetings off, or the phone made the active relay, since the
    // receipt: nothing starts, and the call stays as context (design 10, 11).
    if (!deps.enabled || deps.activeRelay !== "mac") {
      await keepCallAsContext(tx, deps.tokenKey, groupId, receiptId, call);
      return { started: false };
    }

    const principal: Principal = { id: groupId, type: "kakaotalk_group" };
    const today = localDate(new Date(), ROOM_TIMEZONE);
    const read = await (deps.callExtractor ?? modelCallExtractor)(principal, receiptId)(redactCredentials(call.text, { bareUuids: true }), today);
    const stated = read ? termsOf(withoutStrayPlace(read)) : NO_TERMS;

    // A question about something else, and a thank-you after a booking, are
    // the conversation's, not a new meeting.
    const other = read?.asksSomethingElse === true && !read.asksToSchedule;
    if (!statesTerm(stated) && (other || (await justBooked(tx, groupId)))) {
      // A stop, a /kickout or the caller's 취소 since the call withdrew it.
      if (!(await callKept(tx, receiptId))) return { outcome: "withdrawn", started: false };
      const roomId = await roomIdOf(tx, deps, groupId);
      if (!roomId) return { started: false };
      const forwarded = await receiveGroupMessage(
        tx,
        { conversation: deps.conversation, roomMeetings: true, tokenKey: deps.tokenKey, tokenKeys: deps.tokenKeys },
        { counted: true, receiptId, roomId, roomName: call.roomName, senderHash: call.userHash, senderName: call.name, sentAt: null, text: call.text },
      );
      return { forwarded, outcome: other ? "other" : "after_booking", started: false };
    }

    const context = await readCallContext(tx, deps.tokenKeys, groupId, receiptId);
    // A failed reading reads no context, and starts nothing.
    const lines = read && missesTerms(stated) ? contextLines(context) : [];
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
        unread: read === null,
      },
      tx,
    );
    // A call asked for its dates, or one that could not be read, stays as
    // context, with what it read, for the call that comes next.
    if (result.outcome === "no_dates" || result.outcome === "unread") await keepCallAsContext(tx, deps.tokenKey, groupId, receiptId, call);
    // A call withdrawn while it was read leaves the context for the next one.
    else if (result.outcome !== "withdrawn") {
      await consumeCallContext(
        tx,
        groupId,
        receiptId,
        context.map((entry) => entry.id),
      );
    }
    return { outcome: result.outcome, started: result.outcome === "created" || result.outcome === "replaced" };
  };

  // A call whose start kept failing is not dropped in silence: the room gets
  // one line that nothing started, and the call stays as context.
  handler.onExhausted = async (tx, job) => {
    const groupId = typeof job.payload.groupId === "string" ? job.payload.groupId : null;
    const receiptId = typeof job.payload.receiptId === "string" ? job.payload.receiptId : null;
    if (!groupId || !receiptId) return;
    const deps = load();
    const call = await readGroupCall(tx, deps.tokenKeys, groupId, receiptId);
    if (!call) {
      await releaseGroupCall(tx, receiptId);
      return;
    }
    await keepCallAsContext(tx, deps.tokenKey, groupId, receiptId, call);
    await postRoomLine(tx, deps, groupId, `failed:${receiptId}`, ROOM_LINES.startFailed(), { answers: receiptId, limited: true });
  };
  return handler;
}
