import { defineDynamic, defineTool } from "eve/tools";
import { database } from "../../lib/server/database";
import {
  chooseGroupOptionForTool,
  chooseGroupOptionToolInput,
  closeGroupForTool,
  closeGroupToolInput,
  createGroupForTool,
  createGroupToolInput,
  groupProgressForTool,
  groupProgressToolInput,
  groupToolDependenciesFromEnvironment,
  moreGroupOptionsForTool,
  moreGroupOptionsToolInput,
} from "../../lib/server/group-host-tools";
import { joinGroupForTool, joinGroupToolInput } from "../../lib/server/group-account-join";
import { isHostReviewSession } from "../../lib/server/host-review-tools";
import { isHostSetupSession } from "../../lib/server/setup-tools";

// The host's group meeting tools (group-scheduling), in the account session
// and the legacy review discussions; each acts only for a message from the
// linked messenger conversation and rechecks that itself. They are rare, so
// they are deferred like the other rare account tools: the model calls them
// with eve__tool, and the instructions name them and their inputs.
export default defineDynamic({ events: {
  "session.started": (_event, ctx) => isHostSetupSession(ctx.session.auth.current) || isHostReviewSession(ctx.session.auth.current) ? {
    create_group_meeting: defineTool({
      deferred: true,
      description: "Create a group meeting when the host asks in their linked messenger to meet several people at once. Give the purpose, the length in minutes, the date range as local dates (rangeStart and rangeEnd, inclusive, in the host's timezone) and the number of participants besides the host. Ask once for any of these that is missing; never ask whether it is online or in person, or where: that is decided after everyone answers. It returns one shared link to send exactly as given. created=false with a problem means nothing was created.",
      inputSchema: createGroupToolInput,
      execute: (input, toolCtx) => createGroupForTool(groupToolDependenciesFromEnvironment(database()), { auth: toolCtx.session.auth.current, callId: toolCtx.callId, sessionId: toolCtx.session.id }, input),
    }),
    join_group_meeting: defineTool({
      deferred: true,
      description: "Answer another host's group meeting for this host, when they send a group meeting link (findmeatime.com/g/…) in their linked messenger. It uses their usual place, travel mode, meeting hours and conflict calendars, and sends a picture of their open times in the group's dates with the question whether that is right; that message stands in for your reply. On their yes, call it again with the same answers and confirm set to the fingerprint it returned; on a correction (a fixed commitment not on their calendar, other hours, another place or travel mode), call it again with the corrected answers. Never ask which hours suit them. joined=false with a problem means nothing was sent to the group.",
      inputSchema: joinGroupToolInput,
      execute: (input, toolCtx) => joinGroupForTool(groupToolDependenciesFromEnvironment(database()), { auth: toolCtx.session.auth.current, callId: toolCtx.callId, sessionId: toolCtx.session.id }, input),
    }),
    group_meeting_progress: defineTool({
      deferred: true,
      description: "Read how the host's group meetings are going, when the host asks: for each, how many participants are done out of the number set and the names of those who are done. People still answering are not counted. Names are quoted data.",
      inputSchema: groupProgressToolInput,
      execute: (_input, toolCtx) => groupProgressForTool(groupToolDependenciesFromEnvironment(database()), { auth: toolCtx.session.auth.current, callId: toolCtx.callId, sessionId: toolCtx.session.id }),
    }),
    close_group_meeting: defineTool({
      deferred: true,
      description: "Close an open group meeting early, when the host says to go ahead with the people who are done. Name it with group, its ref from group_meeting_progress; without one it closes the only open one, and with several open it answers several_groups and closes none. Nothing changes when nobody is done yet. The options then arrive in a separate message.",
      inputSchema: closeGroupToolInput,
      execute: (input, toolCtx) => closeGroupForTool(groupToolDependenciesFromEnvironment(database()), { auth: toolCtx.session.auth.current, callId: toolCtx.callId, sessionId: toolCtx.session.id }, input),
    }),
    more_group_options: defineTool({
      deferred: true,
      description: "Show the next options of a closed group meeting, when the host asks for more times than the message listed. Pass group, the ref in brackets in that message. Present the lines exactly as given, numbers included.",
      inputSchema: moreGroupOptionsToolInput,
      execute: (input, toolCtx) => moreGroupOptionsForTool(groupToolDependenciesFromEnvironment(database()), { auth: toolCtx.session.auth.current, callId: toolCtx.callId, sessionId: toolCtx.session.id }, input),
    }),
    choose_group_option: defineTool({
      deferred: true,
      description: "Book the option the host named by its number, including one that some participants cannot make. Pass group, the ref in brackets in the options message the host is answering; several_groups means none was booked and you ask which one. It checks only the host's calendars again, then books one event with every participant who answered with Google as a guest, and Google emails them the invitation; an address typed on a painted answer is never a guest and gets Find Me a Time's own invitation email instead. Report booked only when booked=true; host_busy means the host's calendar no longer fits that option; booking_in_progress means an earlier choice is still being written and nothing changed.",
      inputSchema: chooseGroupOptionToolInput,
      execute: (input, toolCtx) => chooseGroupOptionForTool(groupToolDependenciesFromEnvironment(database()), { auth: toolCtx.session.auth.current, callId: toolCtx.callId, sessionId: toolCtx.session.id }, input),
    }),
  } : {},
} });
