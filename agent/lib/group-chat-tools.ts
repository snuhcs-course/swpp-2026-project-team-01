import { type DynamicResolveContext, defineTool } from "eve/tools";
import { database } from "../../lib/server/database";
import { isGroupChatSession } from "../../lib/server/kakaotalk-groups";
import { roomMeetingsEnabled } from "../../lib/server/kakaotalk-room-switch";
import {
  GROUP_MEETING_BOOK_TOOL,
  GROUP_MEETING_CANCEL_TOOL,
  GROUP_MEETING_CLOSE_TOOL,
  GROUP_MEETING_CONFIRM_ACCOUNT_TOOL,
  GROUP_MEETING_LINK_TOOL,
  GROUP_MEETING_MORE_TOOL,
  GROUP_MEETING_STATUS_TOOL,
  GROUP_MEETING_STOP_TOOL,
  groupMeetingLinkForTool,
  groupMeetingStatusForTool,
  roomActionForTool,
  roomBookToolInput,
  roomConfirmToolInput,
  roomIsBound,
  roomToolDependenciesFromEnvironment,
  roomToolInput,
  START_GROUP_MEETING_TOOL,
  startGroupMeetingForTool,
  startGroupMeetingToolInput,
} from "../../lib/server/kakaotalk-room-tools";

// The KakaoTalk group conversation's tools (group-chat-scheduling design 7,
// group-room-actions-in-words): only a group_chat session gets them.
// start_group_meeting is there in every group; the status and link tools and
// the room's actions in words (close, more options, confirm the account, book,
// cancel, stop) while the room has a live binding, so the set is resolved again
// at every turn, since a group's session outlives its meetings. No tool takes
// a sender: an action's actor is the sender of the message the turn answers,
// read on the server from the relay event, and the organizer-only ones refuse
// anyone else, while booking, cancelling and stopping run only when that same
// member confirms in a later call (lib/server/kakaotalk-room-tools.ts). The
// fixed commands (lib/server/kakaotalk-room-commands.ts) remain the fast path.

type ToolContext = { readonly callId: string; readonly session: { readonly id: string; readonly auth: { readonly current: Parameters<typeof isGroupChatSession>[0] } } };
const call = (ctx: ToolContext) => ({ auth: ctx.session.auth.current, callId: ctx.callId, sessionId: ctx.session.id });

export async function groupChatTools(
  ctx: Pick<DynamicResolveContext, "session">,
  bound: (groupId: string) => Promise<boolean> = (groupId) => roomIsBound(database(), groupId),
  enabled: () => boolean = roomMeetingsEnabled,
) {
  const auth = ctx.session.auth.current;
  // Room meetings off (KAKAOTALK_ROOM_MEETINGS): a group gets no tools, as before.
  if (!isGroupChatSession(auth) || !enabled()) return {};
  const start = {
    [START_GROUP_MEETING_TOOL]: defineTool({
      description:
        "Start a group meeting for the person whose message you are answering, when that message itself asks to schedule one, or change the terms of the meeting they called for before anyone answers. Give what that message says: purpose, durationMinutes, rangeStart and rangeEnd (local dates, inclusive, Asia/Seoul) and participants (people besides the person asking); leave out what it does not say, never fill a term from earlier messages and never ask for one: the service fills the rest with its defaults. " +
        "The service checks the message again and posts its own fixed reply to the group (the meeting's introduction with its link, or why nothing started), which replaces yours.",
      inputSchema: startGroupMeetingToolInput,
      execute: (input, toolCtx) => startGroupMeetingForTool(roomToolDependenciesFromEnvironment(), call(toolCtx), input),
    }),
  };
  if (!(await bound(auth!.principalId.slice("group:".length)))) return start;
  return {
    ...start,
    [GROUP_MEETING_STATUS_TOOL]: defineTool({
      description: "Read this group's meeting as the group may see it: its host's name (null when it has no host), the KakaoTalk name of the member who called for it, terms, how many answered of how many, and its options. It names no one who answered or cannot come.",
      inputSchema: roomToolInput,
      execute: (_input, toolCtx) => groupMeetingStatusForTool(roomToolDependenciesFromEnvironment(), call(toolCtx)),
    }),
    [GROUP_MEETING_LINK_TOOL]: defineTool({
      description: "Post this group's meeting link to the group when someone asks for it. The service posts it in a fixed message, which replaces your reply; never write the link yourself.",
      inputSchema: roomToolInput,
      execute: (_input, toolCtx) => groupMeetingLinkForTool(roomToolDependenciesFromEnvironment(), call(toolCtx)),
    }),
    [GROUP_MEETING_CLOSE_TOOL]: defineTool({
      description:
        "Close the group's meeting early, so the options are posted now with the answers so far, when the message you are answering asks for it ('Thyme 이제 그만 받고 마감해줘'). Only the organizer's own message can; the service refuses anyone else's and tells you. Nothing needs confirming.",
      inputSchema: roomToolInput,
      execute: (_input, toolCtx) => roomActionForTool(roomToolDependenciesFromEnvironment(), call(toolCtx), "close"),
    }),
    [GROUP_MEETING_MORE_TOOL]: defineTool({
      description:
        "Post the next options of a closed meeting when the message you are answering asks for other or more times ('타임래빗 다른 시간도 보여줘'). Only the organizer's own message can. Nothing needs confirming.",
      inputSchema: roomToolInput,
      execute: (_input, toolCtx) => roomActionForTool(roomToolDependenciesFromEnvironment(), call(toolCtx), "more"),
    }),
    [GROUP_MEETING_CONFIRM_ACCOUNT_TOOL]: defineTool({
      description:
        "Record that the Google account that claimed the organizer's start is theirs, when the organizer's message says so ('Thyme 그 계정 내 거 맞아'). Only the organizer's own message can.",
      inputSchema: roomToolInput,
      execute: (_input, toolCtx) => roomActionForTool(roomToolDependenciesFromEnvironment(), call(toolCtx), "claim"),
    }),
    [GROUP_MEETING_BOOK_TOOL]: defineTool({
      description:
        "Book one of the options the room was shown, when the message you are answering asks for it ('타임래빗 2번 시간으로 정하자'). Booking cannot be undone and sends the invitations, so call it first without confirm: the result tells you what to ask the member, which you do in your reply. Only when the same member, in a later message that calls you, says yes, call it again with the same position and confirm true. Only the organizer's own message can book.",
      inputSchema: roomBookToolInput,
      execute: (input, toolCtx) => roomActionForTool(roomToolDependenciesFromEnvironment(), call(toolCtx), "book", input),
    }),
    [GROUP_MEETING_CANCEL_TOOL]: defineTool({
      description:
        "Cancel the group's meeting, when the message you are answering asks for it ('Thyme 이 모임 없던 걸로 하자'). Cancelling cannot be undone, so call it first without confirm: the result tells you what to ask the member, which you do in your reply. Only when the same member, in a later message that calls you, says yes, call it again with confirm true. Only the organizer's own message can cancel.",
      inputSchema: roomConfirmToolInput,
      execute: (input, toolCtx) => roomActionForTool(roomToolDependenciesFromEnvironment(), call(toolCtx), "cancel", input),
    }),
    [GROUP_MEETING_STOP_TOOL]: defineTool({
      description:
        "Stop posting about the group's meeting in this room, when any member's message asks you to be quiet here ('타임래빗 이제 이 방에서는 조용히 해줘'). The meeting stays open on its link and only the organizer's call brings it back, so call it first without confirm: the result tells you what to ask the member, which you do in your reply. Only when the same member, in a later message that calls you, says yes, call it again with confirm true. This never makes the account leave the room.",
      inputSchema: roomConfirmToolInput,
      execute: (input, toolCtx) => roomActionForTool(roomToolDependenciesFromEnvironment(), call(toolCtx), "stop", input),
    }),
  };
}
