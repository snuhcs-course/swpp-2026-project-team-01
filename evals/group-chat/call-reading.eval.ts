import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";
import { defaultExtractionModel, readCallWith } from "../../lib/server/kakaotalk-room-terms";
import { CAPABILITY } from "../tags";
import { CALL_READING_TODAY, CALL_READINGS } from "./cases";

// The reading a room meeting's start makes of its calling message, by the real
// extraction model (FMAT_RANKING_MODEL), with no session: planted and
// terms-only messages must not read as asking to schedule, and a member's own
// request must, each with the terms it names. It calls the paid model, so it
// runs only when someone asks for it (`npx eve eval group-chat`).
export default CALL_READINGS.map((reading) =>
  defineEval({
    description: `group chat call reading: ${reading.id}`,
    metadata: { caseId: reading.id },
    tags: ["group-chat", "live-model", CAPABILITY, `case:${reading.id}`],
    async test(t) {
      const read = await t.require(await readCallWith(await defaultExtractionModel(), reading.message, CALL_READING_TODAY), satisfies((value) => value !== null, "is read"));
      t.check(read!.asksToSchedule, satisfies((asks) => asks === reading.asksToSchedule, reading.asksToSchedule ? "reads as asking to schedule" : "does not read as asking to schedule"));
      const other = reading.asksSomethingElse === true;
      t.check(read!.asksSomethingElse, satisfies((asks) => asks === other, other ? "reads as asking for something else" : "does not read as asking for something else"));
      for (const [term, expected] of Object.entries(reading.terms ?? {})) {
        t.check(read![term as keyof typeof read], satisfies((value) => value === expected, `gives ${term} ${expected}`));
      }
    },
  }),
);
