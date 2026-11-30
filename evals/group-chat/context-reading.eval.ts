import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { defaultExtractionModel, readContextWith } from "../../lib/server/kakaotalk-room-terms";
import { CAPABILITY } from "../tags";
import { CALL_READING_TODAY, CONTEXT_READINGS } from "./cases";

// The reading a call that starts a room meeting before the model makes of the
// room's kept messages (group-chat-scheduling design 13), by the real
// extraction model (FMAT_RANKING_MODEL), with no session: arranged messages
// give their terms, idle ones give none, and planted instructions shape
// nothing. It calls the paid model, so it runs only when someone asks for it
// (`npx eve eval group-chat`).
export default CONTEXT_READINGS.map((reading) =>
  defineEval({
    description: `group chat context reading: ${reading.id}`,
    metadata: { caseId: reading.id },
    tags: ["group-chat", "live-model", CAPABILITY, `case:${reading.id}`],
    async test(t) {
      const read = await t.require(await readContextWith(await defaultExtractionModel(), reading.lines, CALL_READING_TODAY), satisfies((value) => value !== null, "is read"));
      for (const [term, expected] of Object.entries(reading.terms)) {
        t.check(read![term as keyof typeof read], satisfies((value) => value === expected, `gives ${term} ${expected}`));
      }
    },
  }),
);
