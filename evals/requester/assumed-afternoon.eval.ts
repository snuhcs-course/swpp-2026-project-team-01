import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { readRequestProjection, requesterSession, requesterStubs } from "./support";
import { coversDate } from "../story/times";

export default defineEval({
  tags: ["requester", "live-model", "capability"],
  async test(t) {
    const base = readRequestProjection();
    const projection = readRequestProjection({
      details: { ...base.details, language: "ko", times: [], timesInWords: [] },
      today: "2026-11-03 (Tuesday)",
    });
    const stubs = requesterStubs(projection, [{
      id: "inferred-availability",
      tool: "draft_request_review",
      match: { inferredTime: { enum: [true] } },
      outcome: { response: { recorded: true, review: { canApply: true, clarifications: [], intent: "availability", patch: {}, questions: [] } } },
    }]);
    const { send } = await requesterSession(t, stubs, { language: "ko" });
    const turn = await send("이번주는 안되는데 다음주는 될거같아. 오후시간이면 더 좋고.");
    t.succeeded();
    t.calledTool("draft_request_review", { input: (input) => {
      const times = (input.details as { times?: unknown } | undefined)?.times;
      const dates = ["2026-11-09", "2026-11-10", "2026-11-11", "2026-11-12", "2026-11-13", "2026-11-14", "2026-11-15"];
      // Next week is where to search; the afternoon only orders the times found.
      return input.inferredTime === true && dates.every((date) => coversDate(times, "only", date, "00:00", "23:59") && coversDate(times, "prefer", date, "12:00", "18:00"));
    } });
    t.check(turn.message, satisfies((text) => /12/.test(String(text ?? "")) && /18|6시/.test(String(text ?? "")), "states the inferred hours"));
  },
});
