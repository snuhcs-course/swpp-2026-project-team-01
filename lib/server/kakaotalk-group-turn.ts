import { agentUrlFromEnvironment, ConversationClosedError, type ConversationDependencies, eveRuntime } from "./conversations";
import { database } from "./database";
import { internalSigningKey } from "./internal-bearer";
import type { JobHandler } from "./jobs";
import { GROUP_TURN_JOB, groupSettings, startGroupTurn } from "./kakaotalk-groups";

// kakaotalk_group_turn (kakaotalk-group-conversations design 9): a group's
// new input waits KAKAOTALK_GROUP_BATCH_SECONDS after its first call, and the
// calls that come meanwhile join it, so a burst of calls gets one reply. The
// transaction that records the input queues this job, which the worker is
// woken for at once. Before the job's transaction (prepare), holding no
// connection, it waits out what is left of the window; the worker runs it
// after the rest of its batch, so the wait delays no other job. Then it starts
// the input's turn (startGroupTurn), or leaves it waiting behind a turn in
// flight, whose end delivers it. The window is waited out here rather than
// with a later run_after because a job that is not yet due runs only at the
// next wake-up, which can be the minute sweep. An input already delivered, by
// a turn's end or another call, is left alone.

export { GROUP_TURN_JOB };

export type GroupTurnDependencies = {
  readonly conversation: ConversationDependencies;
  readonly batchSeconds: number;
  readonly sleep?: (milliseconds: number) => Promise<void>;
};

function groupTurnDependenciesFromEnvironment(): GroupTurnDependencies {
  return {
    batchSeconds: groupSettings().batchSeconds,
    conversation: { db: database(), runtime: eveRuntime(agentUrlFromEnvironment()), signingKey: internalSigningKey() },
  };
}

const wait = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

export function createGroupTurnHandler(load: () => GroupTurnDependencies = groupTurnDependenciesFromEnvironment): JobHandler {
  const handler: JobHandler = async (tx, job) => {
    const groupId = typeof job.payload.groupId === "string" ? job.payload.groupId : null;
    const inputId = typeof job.payload.inputId === "string" ? job.payload.inputId : null;
    if (!groupId || !inputId) return { started: false };
    const deps = load();
    const [input] = await tx<{ discussion_id: string; state: string }[]>`
      select i.discussion_id, i.state from app.conversation_inputs i join app.discussions d on d.id = i.discussion_id
      where i.id = ${inputId} and d.principal_type = 'kakaotalk_group' and d.principal_id = ${groupId}
    `;
    if (!input || input.state !== "accepted") return { started: false };
    try {
      await startGroupTurn(deps.conversation, groupId, input.discussion_id);
    } catch (error) {
      // The account left the group meanwhile: nothing more is answered there.
      if (error instanceof ConversationClosedError) return { started: false };
      throw error;
    }
    return { started: true };
  };

  // What is left of the input's window, waited out before the transaction.
  handler.prepare = async (db, job) => {
    const inputId = typeof job.payload.inputId === "string" ? job.payload.inputId : null;
    if (!inputId) return;
    const deps = load();
    const [input] = await db<{ left_ms: number }[]>`
      select greatest(0, ceil(extract(epoch from accepted_at + make_interval(secs => ${deps.batchSeconds}) - clock_timestamp()) * 1000))::int as left_ms
      from app.conversation_inputs where id = ${inputId} and state = 'accepted'
    `;
    if (input && input.left_ms > 0) await (deps.sleep ?? wait)(Math.min(input.left_ms, deps.batchSeconds * 1000));
  };
  return handler;
}
