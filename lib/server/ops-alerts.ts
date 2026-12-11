import { waitUntil } from "@vercel/functions";
import { afterCommit, type Queryable } from "./database";
import { messagingAdmitted } from "./messaging";

// Operator alerts in the team's Slack channel (#702): a line when a meeting is
// confirmed, and a throttled line when the service fails broadly (an unhandled
// server error, a job that spent every attempt). The channel's incoming-webhook
// URL lives only in SLACK_OPS_WEBHOOK_URL on the production deployment; previews,
// staging and local runs post nothing, as the messaging gate decides for every
// other transport. A line never carries a name, an address, a message body, a
// request path or an error message, only kinds, times, route patterns, error
// classes and short IDs. Posting waits at most OPS_ALERT_TIMEOUT_MS, is never
// retried, and never changes the caller's result: every failure is swallowed.

type Environment = Readonly<Record<string, string | undefined>>;
type Fetch = typeof fetch;

export const OPS_ALERT_TIMEOUT_MS = 3000;
const SLACK_WEBHOOK_ORIGIN = "https://hooks.slack.com";

// The configured webhook, or null when it is missing or not a Slack
// incoming-webhook URL.
export function opsWebhookUrl(env: Environment = process.env) {
  const configured = env.SLACK_OPS_WEBHOOK_URL?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured);
    return url.origin === SLACK_WEBHOOK_ORIGIN && url.pathname.startsWith("/services/") ? url.toString() : null;
  } catch {
    return null;
  }
}

export type OpsAlertOptions = {
  readonly env?: Environment;
  readonly fetch?: Fetch;
  readonly timeoutMs?: number;
};

// Posts one line, and answers whether Slack accepted it.
export async function sendOpsAlert(text: string, options: OpsAlertOptions = {}) {
  const env = options.env ?? process.env;
  const url = opsWebhookUrl(env);
  if (!url || !messagingAdmitted(SLACK_WEBHOOK_ORIGIN, env)) return false;

  try {
    const response = await (options.fetch ?? fetch)(url, {
      body: JSON.stringify({ text }),
      headers: { "content-type": "application/json" },
      method: "POST",
      signal: AbortSignal.timeout(options.timeoutMs ?? OPS_ALERT_TIMEOUT_MS),
    });
    if (!response.ok) console.warn(JSON.stringify({ event: "ops_alert_rejected", status: response.status }));
    return response.ok;
  } catch (error) {
    console.warn(JSON.stringify({ error: error instanceof Error ? error.name : typeof error, event: "ops_alert_failed" }));
    return false;
  }
}

// Keeps a function invocation alive until the post settles, where Vercel offers
// that; elsewhere the post simply runs.
function keepAlive(task: Promise<unknown>) {
  try {
    waitUntil(task);
  } catch {
    // No request context: the promise still runs.
  }
}

// ---- Confirmed meetings ----

export type ScheduleAlert = {
  readonly kind: "booking" | "group";
  // The booking or group meeting ID; only its first eight characters are shown.
  readonly id: string;
  readonly start: Date;
  readonly end: Date;
  readonly mode: string;
  readonly timezone?: string | null;
  // A replaced booking (a changed time) rather than a new one.
  readonly changed?: boolean;
  // Counted participants of a group meeting.
  readonly participants?: number;
};

function timeText(start: Date, end: Date, timezone: string) {
  let zone = timezone;
  try {
    new Intl.DateTimeFormat("ko-KR", { timeZone: zone });
  } catch {
    zone = "Asia/Seoul";
  }
  const day = new Intl.DateTimeFormat("ko-KR", { day: "numeric", month: "long", timeZone: zone, weekday: "short" }).format(start);
  const clock = new Intl.DateTimeFormat("ko-KR", { hour: "2-digit", hourCycle: "h23", minute: "2-digit", timeZone: zone });
  return `${day} ${clock.format(start)}–${clock.format(end)} (${zone})`;
}

const MODES: Readonly<Record<string, string>> = { in_person: "대면", online: "온라인" };

export function scheduleAlertText(alert: ScheduleAlert) {
  const what = alert.kind === "group" ? `그룹 일정${alert.participants ? ` · ${alert.participants}명` : ""}` : "1:1 일정";
  const verb = alert.changed ? "변경됐어요" : "확정됐어요";
  const mode = MODES[alert.mode] ?? alert.mode;
  return `:white_check_mark: ${what}이 ${verb} · ${timeText(alert.start, alert.end, alert.timezone || "Asia/Seoul")} · ${mode} · \`${alert.id.slice(0, 8)}\``;
}

// Posts the confirmation once the transaction that recorded it commits; a
// rolled-back transaction posts nothing.
export function alertScheduleConfirmed(tx: Queryable, alert: ScheduleAlert, options: OpsAlertOptions = {}) {
  afterCommit(tx, () => keepAlive(sendOpsAlert(scheduleAlertText(alert), options)));
}

// ---- Failures ----

// One line per failure key per window, per instance, and at most
// FAILURE_ALERTS_PER_HOUR lines an hour, so an outage that fails every request
// reaches the channel as a few lines, not a flood.
export const FAILURE_WINDOW_MS = 10 * 60 * 1000;
export const FAILURE_ALERTS_PER_HOUR = 12;

export type FailureThrottle = { allow(key: string, now?: number): boolean };

export function createFailureThrottle(windowMs = FAILURE_WINDOW_MS, perHour = FAILURE_ALERTS_PER_HOUR): FailureThrottle {
  const last = new Map<string, number>();
  let sent: number[] = [];
  return {
    allow(key, now = Date.now()) {
      const previous = last.get(key);
      if (previous !== undefined && now - previous < windowMs) return false;
      sent = sent.filter((at) => now - at < 60 * 60 * 1000);
      if (sent.length >= perHour) return false;
      last.set(key, now);
      sent.push(now);
      return true;
    },
  };
}

const throttle = createFailureThrottle();

export type FailureAlert = {
  // What failed, such as "서버 오류" or "작업 소진".
  readonly title: string;
  // The throttle key; the same key within the window posts once.
  readonly key: string;
  // Short operator details: route patterns, kinds, error classes, IDs.
  readonly details: readonly string[];
};

export function failureAlertText(alert: FailureAlert, env: Environment = process.env) {
  const commit = env.VERCEL_GIT_COMMIT_SHA?.trim().slice(0, 7);
  return [`:rotating_light: *${alert.title}*`, ...alert.details, ...(commit ? [`배포 \`${commit}\``] : [])].join(" · ");
}

// Reports a failure, throttled; resolves once the post settles (or at once when
// throttled or not configured).
export function reportFailure(alert: FailureAlert, options: OpsAlertOptions & { readonly throttle?: FailureThrottle } = {}) {
  const env = options.env ?? process.env;
  if (!opsWebhookUrl(env) || !(options.throttle ?? throttle).allow(alert.key)) return Promise.resolve(false);
  const posted = sendOpsAlert(failureAlertText(alert, env), options);
  keepAlive(posted);
  return posted;
}

// The class and digest of an error, never its message, which can quote the
// request or a provider's response.
export function errorSummary(error: unknown) {
  const name = error instanceof Error ? error.name : typeof error;
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : null;
  return digest ? `${name} (digest ${digest})` : name;
}
