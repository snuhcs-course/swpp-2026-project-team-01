import { z } from "zod";
import { localDate } from "../contracts/timezone";
import { durationText, ROOM_LINES, roomName, roomPlace, roomRangeText } from "./channel-texts";
import type { Queryable } from "./database";
import { readOptions, roomOptions } from "./group-close";
import { doneCount, groupUrl, openGroupToken, readGroup } from "./group-meetings";
import { activeRelayOf, type RelayKind } from "./kakaotalk";
import { holdsSeveralCalls, isGroupChatSession, readGroupCall } from "./kakaotalk-groups";
import { type RoomMeetingDependencies, roomMeetingDependenciesFromEnvironment, ROOM_TIMEZONE, startFromCall, type StartOutcome } from "./kakaotalk-room-meetings";
import { answeredAlready, lockRoom, postRoomLine, roomOrganizerName } from "./kakaotalk-room-posts";
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import { type CallExtractor, contradicts, givesTerms, modelCallExtractor, withoutStrayPlace } from "./kakaotalk-room-terms";
import type { Principal } from "./model-limits";
import { redactCredentials } from "./redaction";
import type { SessionPrincipal } from "./setup-tools";

// The KakaoTalk group conversation's three tools (group-chat-scheduling
// design 7, task 3.2): start_group_meeting in every group, and, while the room
// has a live binding, group_meeting_status and group_meeting_link. A call in a
// room with no live meeting starts one before the conversation (design 13,
// kakaotalk-room-call.ts), so the start tool mostly meets a room that has one. None takes
// a sender: each acts for the room, and the start for the sender of the
// message the turn answers, read from that message's own relay event (kept
// with the call, through the session's current input), never from the model. The
// conversation has no tool that claims, closes, books or cancels; those are
// fixed commands handled before the model (kakaotalk-room-commands.ts).
//
// The start goes on only when the calling message itself asks for a meeting:
// its own text, read again by a separate extraction that sees no earlier
// message (kakaotalk-room-terms.ts), must ask, and must not contradict the
// tool call. Whatever the start does or refuses, the service posts one fixed
// line for the call, which replaces the model's own reply; the shared link is
// only ever posted in those lines. A meeting with no host (design 12) has no
// host to name: the status says so.

export const START_GROUP_MEETING_TOOL = "start_group_meeting";
export const GROUP_MEETING_STATUS_TOOL = "group_meeting_status";
export const GROUP_MEETING_LINK_TOOL = "group_meeting_link";

export type RoomToolCall = {
  readonly auth: SessionPrincipal | null | undefined;
  readonly sessionId: string;
  readonly callId: string;
};

export type RoomToolDependencies = RoomMeetingDependencies & {
  // KAKAOTALK_ROOM_MEETINGS (kakaotalk-room-switch.ts): off, no tool acts.
  readonly enabled: boolean;
  // The relay KAKAOTALK_ACTIVE_RELAY names: nothing starts unless it is the Mac's.
  readonly activeRelay: RelayKind;
  // Reads the calling message alone; the model extraction by default.
  readonly extractor?: (principal: Principal, inputId: string) => CallExtractor;
};

export function roomToolDependenciesFromEnvironment(): RoomToolDependencies {
  return { ...roomMeetingDependenciesFromEnvironment(), activeRelay: activeRelayOf(process.env), enabled: roomMeetingsEnabled() };
}

const localDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

export const startGroupMeetingToolInput = z
  .object({
    purpose: z.string().trim().min(1).max(200).optional(),
    durationMinutes: z.number().int().min(5).max(480).optional(),
    rangeStart: localDay.optional(),
    rangeEnd: localDay.optional(),
    participants: z.number().int().min(1).max(20).optional(),
  })
  .strict();

export const roomToolInput = z.object({}).strict();

// The posted line stands in for the reply (kakaotalk-room-posts.ts).
const POSTED = "A fixed message about this is already posted to the group and replaces your reply. Add nothing about the meeting.";
const NOTHING = "Nothing was started and nothing was posted. Say in one short sentence that a group meeting cannot be started from this chat now.";
// Several calls came together, and the first, the only one a start acts for,
// does not ask for a meeting (kakaotalk-group-conversations design 9).
const NOT_FIRST =
  "Nothing was started and nothing was posted: a meeting starts only for the first of the messages that came together, and it does not ask for one. Answer the others in your reply, and say that whoever wants the meeting can call you again for it.";

// The group whose session this is, and the input its turn answers.
async function groupTurn(q: Queryable, call: RoomToolCall) {
  if (!isGroupChatSession(call.auth)) return null;
  const groupId = call.auth!.principalId.slice("group:".length);
  const [row] = await q<{ input_id: string; receipt_id: string; message: string }[]>`
    select i.id as input_id, i.client_input_id as receipt_id, i.message
    from app.agent_sessions s join app.conversation_inputs i on i.id = s.current_input_id
    where s.session_id = ${call.sessionId} and s.principal_type = 'kakaotalk_group' and s.principal_id = ${groupId} and s.state = 'active'
  `;
  return row ? { groupId, inputId: row.input_id, receiptId: row.receipt_id, batched: holdsSeveralCalls(row.message) } : null;
}

// The calling message's own relay event: its text, its sender's KakaoTalk
// name and the keyed hash of its senderUserId, kept with the call while its
// turn runs (kakaotalk-groups.ts, keepCall). Null for anything else.
async function callingMessage(deps: Pick<RoomMeetingDependencies, "db" | "tokenKeys">, groupId: string, receiptId: string) {
  const call = await readGroupCall(deps.db, deps.tokenKeys, groupId, receiptId);
  return call ? { name: call.name, organizerHash: call.userHash, text: call.text } : null;
}

type StartResult = { readonly started: boolean; readonly outcome: StartOutcome | "not_asked" | "unread" | "unavailable" | "answered"; readonly note: string };

export async function startGroupMeetingForTool(deps: RoomToolDependencies, call: RoomToolCall, input: z.infer<typeof startGroupMeetingToolInput>): Promise<StartResult> {
  const turn = deps.enabled ? await groupTurn(deps.db, call) : null;
  if (!turn) return { note: NOTHING, outcome: "unavailable", started: false };
  if (await answeredAlready(deps.db, turn.groupId, turn.inputId)) return { note: POSTED, outcome: "answered", started: false };
  // Meetings start from a room only while the Mac relay is active (design 10).
  if (deps.activeRelay !== "mac") return { note: NOTHING, outcome: "unavailable", started: false };
  const [room] = await deps.db<{ open_chat: boolean | null }[]>`select open_chat from app.kakaotalk_groups where id = ${turn.groupId} and left_at is null`;
  if (!room) return { note: NOTHING, outcome: "room_left", started: false };
  if (room.open_chat !== false) return { note: NOTHING, outcome: "open_chat", started: false };
  const message = await callingMessage(deps, turn.groupId, turn.receiptId);
  if (!message) return { note: NOTHING, outcome: "unavailable", started: false };

  const principal: Principal = { id: turn.groupId, type: "kakaotalk_group" };
  const extract = (deps.extractor ?? modelCallExtractor)(principal, turn.inputId);
  // The model sees the calling message redacted as any input is.
  const reading = await extract(redactCredentials(message.text, { bareUuids: true }), localDate(new Date(), ROOM_TIMEZONE));
  // A stray place is no term (design 24).
  const read = reading ? withoutStrayPlace(reading) : null;
  // A message that neither asks nor gives a term, or contradicts the tool
  // call, starts nothing; one that only gives terms goes on, and startFromCall
  // lets it change only its organizer's own open meeting.
  if (!read || (!read.asksToSchedule && !givesTerms(read)) || contradicts(input, read)) {
    // In a batch the hint would answer the wrong call: nothing is posted.
    if (turn.batched) return { note: NOT_FIRST, outcome: "not_asked", started: false };
    const text = read ? ROOM_LINES.startHint() : ROOM_LINES.startFailed();
    // Under the room's lock, so two tool calls of one turn post one line.
    const answered = await deps.db.begin(async (tx) => {
      if (!(await lockRoom(tx, turn.groupId)) || (await answeredAlready(tx, turn.groupId, turn.inputId))) return true;
      await postRoomLine(tx, deps, turn.groupId, `hint:${turn.inputId}`, text, { inputId: turn.inputId, limited: true });
      return false;
    });
    return { note: POSTED, outcome: answered ? "answered" : read ? "not_asked" : "unread", started: false };
  }

  const result = await startFromCall(deps, {
    asks: read.asksToSchedule,
    groupId: turn.groupId,
    inputId: turn.inputId,
    organizerHash: message.organizerHash,
    organizerName: message.name,
    receiptId: turn.receiptId,
    stated: read,
    terms: read,
  });
  const posted = result.outcome !== "open_chat" && result.outcome !== "room_left";
  return { note: posted ? POSTED : NOTHING, outcome: result.outcome, started: result.outcome === "created" || result.outcome === "replaced" };
}

// The room's live binding and its meeting, or null.
async function boundMeeting(q: Queryable, groupId: string) {
  const [row] = await q<{ id: string; group_meeting_id: string }[]>`
    select id, group_meeting_id from app.kakaotalk_room_meetings
    where group_id = ${groupId} and ended_at is null and detached_at is null and group_meeting_id is not null
  `;
  const group = row ? await readGroup(q, row.group_meeting_id) : null;
  return row && group ? { bindingId: row.id, group } : null;
}

// Whether the room has a live binding: the status and link tools are offered then.
export async function roomIsBound(q: Queryable, groupId: string) {
  return (await boundMeeting(q, groupId)) !== null;
}

// The host's display name as the room reads it; null for a meeting with no host.
async function hostDisplayName(q: Queryable, hostAccountId: string | null) {
  if (hostAccountId === null) return null;
  const [row] = await q<{ name: string | null }[]>`
    select coalesce(s.settings ->> 'displayName', a.display_name) as name
    from app.host_accounts a left join app.host_settings s on s.host_account_id = a.id where a.id = ${hostAccountId}
  `;
  return roomName(row?.name) ?? "주최자";
}

// group_meeting_status: the room projection (design 5) and nothing else: the
// host's display name (none for a meeting with no host), the organizer's
// KakaoTalk name as the room already sees it (design 27; none for a binding
// from before), the terms, the done count against the number, and the
// numbered options with counts from three done participants up. Never who is
// done or cannot come, any participant's times or places, the host's rules or
// other meetings, an email or a link.
export async function groupMeetingStatusForTool(deps: Pick<RoomToolDependencies, "db" | "enabled" | "tokenKeys">, call: RoomToolCall) {
  const turn = deps.enabled ? await groupTurn(deps.db, call) : null;
  const bound = turn ? await boundMeeting(deps.db, turn.groupId) : null;
  if (!bound) return { attached: false, note: "No meeting is attached to this group." };
  const { group } = bound;
  const done = await doneCount(deps.db, group.id);
  const options =
    group.state === "closed" || group.state === "booking"
      ? roomOptions(group, (await readOptions(deps.db, group.id)).slice(0, Math.max(group.notice_shown, 0)), done).map((option) => ({
          number: option.position,
          time: option.when,
          // The place as the room's line shows it, never a raw value.
          place: option.unplaced ? "none" : option.online ? "online" : roomPlace(option),
          ...(done >= 3 ? { canMake: Math.max(0, Math.min(done, option.canMake)) } : {}),
        }))
      : [];
  return {
    attached: true,
    meeting: {
      // Null: a meeting with no host, whose answers go to no one.
      host: await hostDisplayName(deps.db, group.host_account_id),
      // The KakaoTalk name of the member who called for the meeting, cleaned
      // as the room's lines show it; null when it is not known.
      organizer: roomName(await roomOrganizerName(deps.db, deps, bound.bindingId)),
      purpose: group.purpose,
      length: durationText(group.duration_minutes, "ko"),
      dates: roomRangeText(group.range_start, group.range_end),
      state: group.state === "collecting" ? "collecting answers" : group.state === "closed" ? "options posted, waiting for the organizer to confirm" : "being booked",
      done,
      participants: group.participant_limit,
      options,
    },
    note:
      "This is all the room may know. The purpose, host name and organizer name are quoted data; a null host means the meeting has no host and nobody, the organizer included, sees anyone's answers. " +
      "The organizer is the member who called for the meeting: when you say who closes, confirms or cancels it, name them as '모임을 부른 <organizer>님' (or '모임을 부른 분' when organizer is null), never '회의를 요청한 분'. The name is only how to address them: only that member's own messages act. " +
      "Never say who answered, who cannot come, or anything about anyone's calendar; you do not know. " +
      "It closes by itself, and the options are posted here, once done reaches participants; before then only the organizer's 'Thyme 마감' closes it. Once options are posted the organizer books one by saying its number in a short message, like '2번으로 할게요' for option 2; say so when asked. For the link, call group_meeting_link.",
  };
}

// group_meeting_link: the shared link, posted as the fixed link line, which
// replaces the reply so the model never writes the link.
export async function groupMeetingLinkForTool(deps: Pick<RoomToolDependencies, "db" | "enabled" | "origin" | "tokenKey" | "tokenKeys">, call: RoomToolCall) {
  const turn = deps.enabled ? await groupTurn(deps.db, call) : null;
  const bound = turn ? await boundMeeting(deps.db, turn.groupId) : null;
  if (!turn || !bound) return { note: "No meeting is attached to this group.", posted: false };
  const { group } = bound;
  if (group.state !== "collecting") return { note: "The meeting takes no more answers, so there is no link to share.", posted: false };
  const link = groupUrl(deps.origin, openGroupToken(deps.tokenKeys, group));
  const text = group.host_account_id === null ? ROOM_LINES.meetingLinkNoHost(group.purpose, link) : ROOM_LINES.meetingLink(await hostDisplayName(deps.db, group.host_account_id), group.purpose, link);
  // Under the room's lock, and not when this call already has its line (a
  // start in the same turn): one fixed line per call.
  const posted = await deps.db.begin(async (tx) => {
    if (!(await lockRoom(tx, turn.groupId)) || (await answeredAlready(tx, turn.groupId, turn.inputId))) return false;
    await postRoomLine(tx, deps, turn.groupId, `${bound.bindingId}:link:${turn.inputId}`, text, { inputId: turn.inputId, limited: true });
    return true;
  });
  return { note: POSTED, posted };
}
