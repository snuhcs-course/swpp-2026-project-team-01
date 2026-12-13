import { timingSafeEqual } from "node:crypto";
import { hostname } from "node:os";
import { COMMAND_ERROR_MESSAGES, type CommandErrorCategory } from "../contracts/command-errors";
import { database, type Database } from "./database";
import { type DeploymentEnvironment, deploymentEnvironment } from "./deployment";
import { JOB_BATCH_LIMITS, JOB_HANDLERS } from "./job-handlers";
import { type ClaimedJob, claimJobs, type JobHandler, type JobResult, processJob } from "./jobs";
import { messagingAdmitted } from "./messaging";
import { errorSummary, reportFailure } from "./ops-alerts";
import { captureServerEvent } from "./product-analytics";

// The one job worker. The internal route (POST /api/internal/jobs) and
// `npm run jobs:dev` both run a bounded batch through runWorkerBatch: claim due
// jobs of the registered kinds produced by one environment, then process each,
// recording its outcome before the batch answers. A kind with a batch limit is
// claimed on its own, at most that many; the other kinds share one default claim.
// A delivery kind is claimed only where messaging is admitted toward its
// transport's endpoint, so a local worker aimed at a real provider leaves its
// deliveries pending and untouched.

export type JobWorkerDependencies = {
  readonly db: Database;
  // The producer environment whose jobs this worker may claim.
  readonly environment: DeploymentEnvironment;
  readonly handlers: Readonly<Record<string, JobHandler>>;
  // Per-kind claim limits; defaults to JOB_BATCH_LIMITS.
  readonly batchLimits?: Readonly<Record<string, number>>;
  readonly leaseSeconds?: number;
  readonly owner?: string;
  // The process environment the messaging gate reads; process.env by default.
  readonly env?: Readonly<Record<string, string | undefined>>;
};

export type WorkerBatch = {
  readonly claimed: number;
  readonly results: Partial<Record<JobResult, number>>;
};

export async function runWorkerBatch(deps: JobWorkerDependencies): Promise<WorkerBatch> {
  const limits = deps.batchLimits ?? JOB_BATCH_LIMITS;
  const kinds = Object.keys(deps.handlers).filter((kind) => {
    const endpoint = deps.handlers[kind]!.messagingEndpoint;
    return !endpoint || messagingAdmitted(endpoint(), deps.env);
  });
  const claims = [
    ...kinds.filter((kind) => limits[kind] !== undefined).map((kind) => ({ kinds: [kind], limit: limits[kind] })),
    { kinds: kinds.filter((kind) => limits[kind] === undefined), limit: undefined },
  ];
  const jobs: ClaimedJob[] = [];

  for (const claim of claims) {
    jobs.push(
      ...(await claimJobs(deps.db, {
        environment: deps.environment,
        kinds: claim.kinds,
        leaseSeconds: deps.leaseSeconds,
        limit: claim.limit,
        owner: deps.owner ?? `${hostname()}:${process.pid}`,
      })),
    );
  }
  const results: Partial<Record<JobResult, number>> = {};
  const run = async (job: ClaimedJob) => {
    let result: JobResult;

    try {
      result = await processJob(deps.db, job, deps.handlers[job.kind]!);
    } catch (error) {
      // Recording the failure itself failed: the lease expires and the job is
      // reclaimed under a new fence, while the rest of the batch still runs.
      // Only the error's class: its message or cause can carry provider details.
      console.error("job worker could not record a job outcome", {
        error: error instanceof Error ? error.name : typeof error,
        jobId: job.id,
        kind: job.kind,
      });
      result = "failed";
      void reportFailure({ details: [`\`${job.kind}\``, errorSummary(error)], key: `job-record:${job.kind}`, title: "작업 결과를 기록하지 못했어요" }, { env: deps.env });
    }

    // A job that spent every attempt is left for an operator (#702).
    if (result === "exhausted") {
      void reportFailure({ details: [`\`${job.kind}\``, `${job.attempts}회 시도`, `job \`${job.id.slice(0, 8)}\``], key: `job-exhausted:${job.kind}`, title: "작업이 재시도를 모두 소진했어요" }, { env: deps.env });
    }

    results[result] = (results[result] ?? 0) + 1;
    // A job's kind and result, such as a booking written to the calendar.
    captureServerEvent({ event: "job_processed", properties: { attempt: job.attempts, kind: job.kind, result }, subject: { kind: "anonymous", scope: "job" } }, deps.env);
  };

  // A job that waits before its transaction (JobHandler.prepare) runs after
  // the rest of the batch, so its wait delays no other job, and alongside the
  // others like it, so each waits only for its own.
  for (const job of jobs.filter((job) => !deps.handlers[job.kind]!.prepare)) await run(job);
  await Promise.all(jobs.filter((job) => deps.handlers[job.kind]!.prepare).map(run));

  return { claimed: jobs.length, results };
}

// Constant-time comparison of the bearer against the shared worker secret.
export function hasWorkerSecret(request: Request, secret: string) {
  const presented = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);

  return presented.length === expected.length && timingSafeEqual(presented, expected);
}

function refusal(category: CommandErrorCategory, status: number) {
  return Response.json(
    { error: { category, message: COMMAND_ERROR_MESSAGES[category] } },
    { headers: { "cache-control": "no-store" }, status },
  );
}

export type JobRouteDependencies = Omit<JobWorkerDependencies, "environment"> & {
  readonly env: Readonly<Record<string, string | undefined>>;
  // WORKER_SECRET; at least 32 characters, as the deploy workflow requires of the
  // Vault copy.
  readonly secret: string | undefined;
};

function routeDependenciesFromEnvironment(): JobRouteDependencies {
  return { db: database(), env: process.env, handlers: JOB_HANDLERS, secret: process.env.WORKER_SECRET };
}

// POST /api/internal/jobs. Called by the pg_net wake-up and the pg_cron sweep
// with the shared secret from Vault. It runs only on the production deployment
// (VERCEL=1 with VERCEL_ENV=production) and claims only production-produced
// jobs, so a preview sharing the database leaves preview jobs unclaimed and
// visible. Every refusal happens before job state is read.
export function createJobWorkerHandler(load: () => JobRouteDependencies = routeDependenciesFromEnvironment) {
  return async (request: Request) => {
    const deps = load();

    if (deploymentEnvironment(deps.env) !== "production") {
      return refusal("unavailable_configuration", 503);
    }

    if (!deps.secret || deps.secret.length < 32) {
      return refusal("unavailable_configuration", 503);
    }

    if (!hasWorkerSecret(request, deps.secret)) {
      return refusal("unauthenticated", 401);
    }

    const batch = await runWorkerBatch({ ...deps, environment: "production" as const });
    return Response.json(batch, { headers: { "cache-control": "no-store" } });
  };
}

