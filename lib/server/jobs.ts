import { CommandError } from "./commands";
import type { Database, Transaction } from "./database";
import { type DeploymentEnvironment, deploymentEnvironment } from "./deployment";

// Durable jobs. Publication takes the domain transaction, so a rolled-back change
// publishes nothing. A worker claims due jobs through app.claim_jobs, which
// leases them under a new fence; processJob then records the outcome, and any
// follow-up the handler publishes, in one transaction guarded by that fence.
// Redelivering a completed job is a no-op, and a stale claim records nothing.

export type JobPublication = {
  readonly kind: string;
  readonly payload?: Record<string, unknown>;
  // One logical job per (kind, dedupeKey); publishing it again does nothing.
  readonly dedupeKey?: string;
  readonly maxAttempts?: number;
  readonly runAfter?: Date;
};

export type ClaimedJob = {
  readonly attempts: number;
  readonly fence: number;
  readonly id: string;
  readonly kind: string;
  readonly maxAttempts: number;
  readonly payload: Record<string, unknown>;
};

export type JobHandler = {
  (tx: Transaction, job: ClaimedJob): Promise<unknown>;
  // Runs in the transaction that marks the job exhausted after a failed last
  // attempt, so a domain record waiting on the job can show the failure.
  onExhausted?: (tx: Transaction, job: ClaimedJob) => Promise<void>;
  // Runs before the job's transaction, holding no connection, such as to wait
  // out a short window before the handler runs (kakaotalk_group_turn). The
  // worker processes jobs with one after the rest of its batch.
  prepare?: (db: Database, job: ClaimedJob) => Promise<void>;
  // A delivery handler names the endpoint of the transport it sends through; the
  // worker claims its kind only where messaging is admitted toward it.
  messagingEndpoint?: () => string;
};

// "deferred" is a failed attempt that was not a failure: the handler threw a
// JobDeferredError because the job is not ready yet, and it runs again after the
// same backoff as any failed attempt.
export type JobResult = "completed" | "duplicate" | "fenced" | "deferred" | "failed" | "exhausted";

// Thrown by a handler whose job cannot run yet, such as a reply whose turn has
// not ended. The attempt is recorded and retried exactly as a failure, under
// the error's category, but reported as deferred, so waiting is not counted as
// failing (#583). Spent attempts still exhaust the job.
export class JobDeferredError extends Error {
  constructor(
    readonly category: string,
    message: string,
  ) {
    super(message);
    this.name = "JobDeferredError";
  }
}

export const MAX_CLAIM_BATCH = 25;
export const DEFAULT_LEASE_SECONDS = 120;

export async function publishJob(
  tx: Transaction,
  job: JobPublication,
  environment: DeploymentEnvironment = deploymentEnvironment(),
) {
  const [row] = await tx<{ id: string }[]>`
    insert into app.jobs (kind, payload, dedupe_key, producer_environment, max_attempts, run_after)
    values (
      ${job.kind}, ${tx.json((job.payload ?? {}) as Parameters<typeof tx.json>[0])}, ${job.dedupeKey ?? null},
      ${environment}, ${job.maxAttempts ?? 5}, coalesce(${job.runAfter ?? null}::timestamptz, now())
    )
    on conflict (kind, dedupe_key) do nothing
    returning id
  `;

  return row?.id ?? null;
}

export async function claimJobs(
  db: Database,
  options: {
    readonly environment: DeploymentEnvironment;
    readonly kinds: readonly string[];
    readonly owner: string;
    readonly limit?: number;
    readonly leaseSeconds?: number;
  },
): Promise<ClaimedJob[]> {
  if (options.kinds.length === 0) {
    return [];
  }

  const rows = await db<
    { attempts: number; fence: number; id: string; kind: string; max_attempts: number; payload: Record<string, unknown> }[]
  >`
    select id, kind, payload, attempts, max_attempts, fence
    from app.claim_jobs(
      ${options.environment}, ${options.kinds as string[]}, ${options.owner},
      ${Math.min(options.limit ?? MAX_CLAIM_BATCH, MAX_CLAIM_BATCH)}, ${options.leaseSeconds ?? DEFAULT_LEASE_SECONDS}
    )
  `;

  return rows.map((row) => ({
    attempts: row.attempts,
    fence: row.fence,
    id: row.id,
    kind: row.kind,
    maxAttempts: row.max_attempts,
    payload: row.payload,
  }));
}

// Runs a claimed job and records its outcome before the caller acknowledges it.
// The handler's writes, its follow-up jobs and the completion commit together.
export async function processJob(db: Database, job: ClaimedJob, handler: JobHandler): Promise<JobResult> {
  try {
    if (handler.prepare) await handler.prepare(db, job);
    return (await db.begin(async (tx) => {
      const [current] = await tx<{ fence: number; state: string }[]>`
        select state, fence from app.jobs where id = ${job.id} for update
      `;

      if (current?.state === "completed") {
        return "duplicate";
      }

      if (current?.state !== "running" || current.fence !== job.fence) {
        return "fenced";
      }

      const outcome = await handler(tx, job);

      await tx`
        update app.jobs
        set state = 'completed', outcome = ${tx.json((outcome ?? null) as Parameters<typeof tx.json>[0])},
            failure_category = null, lease_owner = null, lease_expires_at = null,
            completed_at = now(), updated_at = now()
        where id = ${job.id}
      `;

      return "completed";
    })) as JobResult;
  } catch (error) {
    if (error instanceof JobDeferredError) return failJob(db, job, error.category, handler.onExhausted, "deferred");
    if (!(error instanceof CommandError)) console.error("job failed", { jobId: job.id, kind: job.kind, attempts: job.attempts, ...unexpectedFailure(error) });
    return failJob(db, job, error instanceof CommandError ? error.category : "internal", handler.onExhausted);
  }
}

// What an unexpected job failure may log: the error's class, a Postgres
// error's code, its message cut short, and the code locations of its stack.
// Never its detail, a query's parameters or the job's payload, which can carry
// a person's message or address; a stack holds only file names and lines.
export function unexpectedFailure(error: unknown) {
  if (!(error instanceof Error)) return { error: typeof error };
  const code = (error as { code?: unknown }).code;
  const frames = (error.stack ?? "").split("\n").slice(1, 6).map((line) => line.trim().replace(/^at /, "")).filter(Boolean);
  return {
    error: error.name,
    ...(typeof code === "string" ? { code } : {}),
    message: error.message.slice(0, 200),
    stack: frames,
  };
}

// Records a failed attempt under the claim's fence: the job is retried after a
// backoff (doubling from 20 seconds, capped at an hour, computed in double
// precision so a large attempt count cannot overflow), or left exhausted and
// visible once its attempts are spent, with the handler's onExhausted in the same
// transaction. A job without runAfter is due at the database's own time, the
// clock the claim compares against.
async function failJob(
  db: Database,
  job: ClaimedJob,
  category: string,
  onExhausted?: JobHandler["onExhausted"],
  retried: "deferred" | "failed" = "failed",
): Promise<JobResult> {
  return (await db.begin(async (tx) => {
    const [row] = await tx<{ state: string }[]>`
      update app.jobs
      set state = case when attempts >= max_attempts then 'exhausted' else 'pending' end,
          failure_category = ${category}, lease_owner = null, lease_expires_at = null,
          run_after = now() + make_interval(secs => least(power(2, attempts) * 10, 3600)),
          updated_at = now()
      where id = ${job.id} and fence = ${job.fence} and state = 'running'
      returning state
    `;

    if (!row) {
      return "fenced";
    }

    if (row.state !== "exhausted") {
      return retried;
    }

    await onExhausted?.(tx, job);
    return "exhausted";
  })) as JobResult;
}
