import { defineDynamic } from "eve/tools";
import { groupChatTools } from "../lib/group-chat-tools";

// The KakaoTalk group conversation's tools (group-chat-scheduling design 7),
// defined in agent/lib/group-chat-tools.ts: a group_chat session's set is
// resolved at its start and again at every turn, since the status and link
// tools come and go with the room's live binding.
export default defineDynamic({
  events: {
    "session.started": (_event, ctx) => groupChatTools(ctx),
    "turn.started": (_event, ctx) => groupChatTools(ctx),
  },
});
