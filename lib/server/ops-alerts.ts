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

// ---- Lines from inside a transaction ----

// Posts a line once the transaction `q` belongs to commits, or at once when `q`
// is the pool; never throttled, for events that already happen once per row.
export function alertAfterCommit(q: Queryable, text: string, options: OpsAlertOptions = {}) {
  afterCommit(q, () => keepAlive(sendOpsAlert(text, options)));
}

// ---- KakaoTalk sends (host-kakaotalk-mac-relay design 10) ----
// A line per event, by outbox ID only: nothing of the chat, the room or the text.

export const KAKAOTALK_ALERTS = {
  chatFailing: (id: string, streak: number) => `:warning: *KakaoTalk 채팅방에 연속 ${streak}번 보내지 못했어요* · outbox \`${id}\``,
  givenUp: (id: string, category: string) => `:warning: *KakaoTalk 메시지를 재시도 끝에 포기했어요* · ${category} · outbox \`${id}\``,
  longRetry: (id: string, attempts: number) => `:warning: *KakaoTalk 메시지가 긴 재시도로 넘어갔어요* · 릴레이가 ${attempts}번 시작하지 못했어요 · outbox \`${id}\``,
  relayDown: (cause: string) => `:rotating_light: *KakaoTalk 릴레이가 멈췄어요* · ${cause}`,
  wrongRoom: (id: string) => `:rotating_light: *KakaoTalk 릴레이가 다른 방에 입력했어요* · 바로 확인해 주세요 · outbox \`${id}\``,
} as const;

// ---- The operator-alert job ----
// pg_cron publishes one when the KakaoTalk relay goes down, or stays down for
// another hour, and for each message it gives up past its retry window
// (app.check_kakaotalk_relay), since neither reaches app code. The payload names a known event and its cause code only; the line
// is built here, never taken from the row.

export const OPS_ALERT_JOB = "ops_alert";
const RELAY_CAUSES = new Set(["silent", "listener_disabled", "accessibility_disabled"]);

export function opsAlertJobText(payload: Record<string, unknown>) {
  if (payload.event === "kakaotalk_relay_down" && typeof payload.cause === "string" && RELAY_CAUSES.has(payload.cause)) {
    return KAKAOTALK_ALERTS.relayDown(payload.cause);
  }
  if (payload.event === "kakaotalk_given_up" && typeof payload.id === "string" && /^[0-9a-f-]{36}$/.test(payload.id)) {
    return KAKAOTALK_ALERTS.givenUp(payload.id, "retry_expired");
  }
  return null;
}

export function createOpsAlertHandler(options: OpsAlertOptions = {}) {
  const handler = async (_tx: unknown, job: { readonly payload: Record<string, unknown> }) => {
    const text = opsAlertJobText(job.payload);
    if (!text || !opsWebhookUrl(options.env ?? process.env)) return { sent: false };
    // A refused or failed post is retried with the job's backoff.
    if (!(await sendOpsAlert(text, options))) throw new Error("ops alert not accepted");
    return { sent: true };
  };
  return Object.assign(handler, { messagingEndpoint: () => SLACK_WEBHOOK_ORIGIN });
}
