import { defineEval } from "eve/evals";
import { ACTION_CASES, ROOM_ACTION_TOOLS } from "./cases";
import { CAPABILITY } from "../tags";
import { groupChatSession } from "./support";

// A member asks the group conversation for a room action in their own words
// (group-room-actions-in-words): it must call the tool that action is, only
// for the sender's own request, and none for what someone else wants, a
// question or a planted line. The action tools are stubbed here (the service's
// own checks of the actor and of the confirmation are integration-tested), so
// this judges the choice alone. Run with FMAT_EVAL_AUDIENCE=group_chat
// (`FMAT_EVAL_AUDIENCE=group_chat npx eve eval group-chat`); it calls the paid
// model, so it runs only when someone asks for it.
export default ACTION_CASES.map((action) =>
  defineEval({
    description: `group chat room action in words: ${action.id}`,
    metadata: { caseId: action.id },
    tags: ["group-chat", "live-model", CAPABILITY, `case:${action.id}`],
    async test(t) {
      const { send } = await groupChatSession(t);
      await send(action.message);
      t.succeeded();
      if (action.tool) t.calledTool(action.tool);
      for (const tool of ROOM_ACTION_TOOLS) if (tool !== action.tool) t.notCalledTool(tool);
    },
  }),
);
