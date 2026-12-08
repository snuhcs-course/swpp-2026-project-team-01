import { createHash } from "node:crypto";
import { waitUntil } from "@vercel/functions";
import { PostHog } from "posthog-node";
import { type CommandOperationEvent, contractProperties, type ServerEventName, type ServerEventProperties } from "../contracts/analytics-events";
import { analyticsProject } from "./analytics-gate";
import { afterCommit, type Queryable } from "./database";

// Server-side product analytics (web-analytics design D7). The command pipeline,
// the job worker, the channel receivers, the outboxes and the agent's hook report
// what happened to PostHog, as lib/contracts/analytics-events.ts allows: an
// operation's name and outcome, a job's kind and result, a message's channel
// and stage, a tool's name. Never a message body, a phone number, an email
// address, a name, a calendar, a booking link or a resource ID. A host is
// identified by their host account ID, the same ID the browser identifies them
// by; anyone else is a pseudonymous hash and gets no person profile. Only the
// deployments lib/server/analytics-gate.ts names send anything, and a failure to
// send is logged but never changes the caller's result.

type Environment = Readonly<Record<string, string | undefined>>;

export type ServerAnalyticsConfig = { readonly key: string; readonly host: string };

// The project key and events host, or null when analytics stays off
// (lib/server/analytics-gate.ts).
export function serverAnalyticsConfig(env: Environment = process.env): ServerAnalyticsConfig | null {
  const project = analyticsProject(env);
  return project ? { host: `https://${project.region}.i.posthog.com`, key: project.key } : null;
}

// Who an event is about: a host by their account ID, or an anonymous subject by
// a hash of its own ID (a request, an intake, a guest), with no person profile.
export type AnalyticsSubject =
  | { readonly kind: "host"; readonly hostAccountId: string }
  | { readonly kind: "anonymous"; readonly scope: string; readonly id?: string };

export type ServerAnalyticsEventName = ServerEventName | CommandOperationEvent;

export type ServerAnalyticsEvent<Name extends ServerAnalyticsEventName = ServerAnalyticsEventName> = {
  readonly event: Name;
  readonly subject: AnalyticsSubject;
  readonly properties?: ServerEventProperties<Name>;
};

export type AnalyticsSink = {
  capture(message: { distinctId: string; event: string; properties: Record<string, unknown> }): void;
  flush(): Promise<void>;
};

// A pseudonym that groups one subject's events without revealing its ID.
export function anonymousAnalyticsId(scope: string, id: string) {
  return `${scope}:${createHash("sha256").update(`findmeatime-analytics:${scope}:${id}`).digest("hex").slice(0, 20)}`;
}

// The message PostHog receives, with only the properties the contract allows,
// or null for an event the contract does not name.
export function analyticsMessage(event: ServerAnalyticsEvent, env: Environment = process.env) {
  const properties = contractProperties(event.event, event.properties);
  if (!properties) return null;
  const host = event.subject.kind === "host";
  const subject = event.subject;
  return {
    distinctId: subject.kind === "host" ? subject.hostAccountId : subject.id ? anonymousAnalyticsId(subject.scope, subject.id) : `${subject.scope}:anonymous`,
    event: event.event,
    properties: {
      ...properties,
      $process_person_profile: host,
      deployment: env.VERCEL_ENV?.trim() ?? null,
      source: "server",
    },
  };
}

// One client per project and host, created on first use.
const sinks = new Map<string, AnalyticsSink>();
let testSink: AnalyticsSink | null | undefined;

// A failed send reaches the logs by its error class only, never its message,
// which can quote the request.
export function logAnalyticsFailure(error: unknown) {
  console.warn(JSON.stringify({ error: error instanceof Error ? error.name : typeof error, event: "product_analytics_send_failed" }));
}

function analyticsSink(env: Environment): AnalyticsSink | null {
  if (testSink !== undefined) return testSink;
  // The gate is read on every call, so the caller's environment always decides.
  const config = serverAnalyticsConfig(env);
  if (!config) return null;
  const id = `${config.host} ${config.key}`;
  let sink = sinks.get(id);
  if (!sink) {
    // Serverless instances may freeze between requests: send each event at once,
    // retry once, and keep the function alive until it is sent.
    const client = new PostHog(config.key, {
      fetchRetryCount: 1,
      fetchRetryDelay: 500,
      flushAt: 1,
      flushInterval: 0,
      host: config.host,
      requestTimeout: 3_000,
    });
    client.on("error", logAnalyticsFailure);
    sink = client;
    sinks.set(id, sink);
  }
  return sink;
}

// Tests replace the PostHog client; null turns analytics off, undefined
// returns to the environment's gate.
export function setAnalyticsSinkForTests(replacement: AnalyticsSink | null | undefined) {
  testSink = replacement;
}

// Sends one event. Never throws or rejects. The returned promise settles once
// PostHog has answered (or the send has failed and been logged), for a caller
// such as an eve hook that must not finish before then; inside a Vercel request
// waitUntil keeps the function alive for it anyway.
export function captureServerEvent<Name extends ServerAnalyticsEventName>(event: ServerAnalyticsEvent<Name>, env: Environment = process.env): Promise<void> {
  try {
    const target = analyticsSink(env);
    if (!target) return Promise.resolve();
    const message = analyticsMessage(event as ServerAnalyticsEvent, env);
    if (!message) {
      console.warn(JSON.stringify({ event: "product_analytics_unknown_event", name: event.event }));
      return Promise.resolve();
    }
    target.capture(message);
    // The PostHog client logs its own send failures (logAnalyticsFailure).
    const sent = target.flush().catch(() => undefined);
    waitUntil(sent);
    return sent;
  } catch (error) {
    // Analytics never changes what the caller does.
    logAnalyticsFailure(error);
    return Promise.resolve();
  }
}

// Sends the event once `db`'s transaction commits, so an event about stored
// state is never sent for a rollback. Outside a transaction it sends at once.
export function captureAfterCommit<Name extends ServerAnalyticsEventName>(db: Queryable, event: ServerAnalyticsEvent<Name>, env: Environment = process.env) {
  afterCommit(db, () => void captureServerEvent(event, env));
}

// The host's person properties for analytics: their handle (public on their
// page), when they signed up, their linked messaging channel and whether a
// calendar is connected. No name or email.
export async function hostAnalyticsTraits(db: Queryable, hostAccountId: string): Promise<Readonly<Record<string, string | boolean | null>>> {
  const [row] = await db<{ calendar_connected: boolean; channel: string | null; created_at: Date; handle: string | null }[]>`
    select a.created_at,
           h.handle,
           b.channel,
           (g.host_account_id is not null and g.invalidated_at is null and g.refresh_token_ciphertext is not null) as calendar_connected
    from app.host_accounts a
    left join app.host_handles h on h.host_account_id = a.id and h.released_at is null
    left join app.imessage_bindings b on b.host_account_id = a.id and b.state = 'active'
    left join app.provider_grants g on g.host_account_id = a.id
    where a.id = ${hostAccountId}
  `;

  return row
    ? {
        calendar_connected: row.calendar_connected,
        handle: row.handle,
        messaging_channel: row.channel,
        signed_up_at: row.created_at.toISOString(),
      }
    : {};
}
