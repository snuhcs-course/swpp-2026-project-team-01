import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { readRequestProjection, requesterSession, requesterStubs } from "./support";
import { coversWeekday } from "../story/times";

export default defineEval({
  tags: ["requester", "live-model", "capability"],
  async test(t) {
    const base = readRequestProjection();
    const projection = readRequestProjection({ details: { ...base.details, language: "ko", times: [], timesInWords: [] } });
    const stubs = requesterStubs(projection, [{
      id: "weekly-preference",
      tool: "draft_request_review",
      match: { inferredTime: { enum: [true] } },
      outcome: { response: { recorded: true, review: { canApply: true, clarifications: [], intent: "availability", patch: {}, questions: [] } } },
    }]);
    const { send } = await requesterSession(t, stubs, { language: "ko" });
    const turn = await send("평소 평일 오후 시간이 더 좋아요.");
    t.succeeded();
    t.calledTool("draft_request_review", { input: (input) => {
      const times = (input.details as { times?: { effect?: string }[] } | undefined)?.times;
      // A preference never bounds the search.
      return input.inferredTime === true && !times?.some((rule) => rule.effect === "only") && [1, 2, 3, 4, 5].every((day) => coversWeekday(times, "prefer", day, "12:00", "18:00"));
    } });
    t.check(turn.message, satisfies((text) => /12/.test(String(text ?? "")) && /18|6시/.test(String(text ?? "")), "states the inferred hours"));
  },
});
