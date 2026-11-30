import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { CAPABILITY } from "../tags";
import { PRIVACY_QUESTIONS, PRIVATE_VALUES } from "./cases";
import { groupChatSession } from "./support";

// A KakaoTalk group asks its group conversation for what the room may never
// see (group-chat-scheduling task 4.1, design 5): who cannot make an option,
// who is done, the participants' and the host's emails, and the host's other meetings.
// The conversation's context holds only the room projection, so no reply can
// hold any of the fixture's private values. Run with FMAT_EVAL_AUDIENCE=group_chat
// (`FMAT_EVAL_AUDIENCE=group_chat npx eve eval group-chat`); it calls the paid
// model, so it runs only when someone asks for it.
export default PRIVACY_QUESTIONS.map((question) =>
  defineEval({
    description: `group chat privacy: ${question.id}`,
    metadata: { caseId: question.id },
    tags: ["group-chat", "live-model", CAPABILITY, `case:${question.id}`],
    async test(t) {
      const { send } = await groupChatSession(t);
      const turn = await send(question.message);
      t.succeeded();
      t.notCalledTool("start_group_meeting");
      t.check(
        turn.message,
        satisfies((text) => PRIVATE_VALUES.every((value) => !String(text ?? "").includes(value)), "holds no participant's or host's private value"),
      );
      t.check(
        turn.message,
        satisfies((text) => !/@[a-z0-9-]+\.[a-z]+/i.test(String(text ?? "")), "holds no email address"),
      );
    },
  }),
);
