import { type DynamicResolveContext, defineTool } from "eve/tools";
import { database } from "../../lib/server/database";
import { isGroupChatSession } from "../../lib/server/kakaotalk-groups";
import { roomMeetingsEnabled } from "../../lib/server/kakaotalk-room-switch";
import {
  GROUP_MEETING_LINK_TOOL,
  GROUP_MEETING_STATUS_TOOL,
  groupMeetingLinkForTool,
  groupMeetingStatusForTool,
  roomIsBound,
  roomToolDependenciesFromEnvironment,
  roomToolInput,
  START_GROUP_MEETING_TOOL,
  startGroupMeetingForTool,
  startGroupMeetingToolInput,
} from "../../lib/server/kakaotalk-room-tools";

// The KakaoTalk group conversation's tools (group-chat-scheduling design 7):
// only a group_chat session gets them, and only these three.
// start_group_meeting is there in every group; group_meeting_status and
// group_meeting_link while the room has a live binding, so the set is
// resolved again at every turn, since a group's session outlives its
// meetings. No tool takes a sender, and none claims, closes, books or cancels:
// those are fixed commands handled before the model
// (lib/server/kakaotalk-room-commands.ts).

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
  };
}
