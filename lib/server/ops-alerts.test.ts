import { describe, expect, it, vi } from "vitest";
import {
  createFailureThrottle,
  createOpsAlertHandler,
  opsAlertJobText,
  errorSummary,
  failureAlertText,
  opsWebhookUrl,
  reportFailure,
  scheduleAlertText,
  sendOpsAlert,
} from "./ops-alerts";

// The team's Slack alerts (#702): the webhook and environment gate, the lines,
// and the failure throttle.

const WEBHOOK = "https://hooks.slack.com/services/T000/B000/secret";
const production = { SLACK_OPS_WEBHOOK_URL: WEBHOOK, VERCEL: "1", VERCEL_ENV: "production" };

function okFetch(status = 200) {
  return vi.fn(async () => new Response("ok", { status })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe("opsWebhookUrl", () => {
  it("accepts only a Slack incoming-webhook URL", () => {
    expect(opsWebhookUrl({ SLACK_OPS_WEBHOOK_URL: ` ${WEBHOOK} ` })).toBe(WEBHOOK);
    expect(opsWebhookUrl({})).toBeNull();
    expect(opsWebhookUrl({ SLACK_OPS_WEBHOOK_URL: "https://example.com/services/x" })).toBeNull();
    expect(opsWebhookUrl({ SLACK_OPS_WEBHOOK_URL: "https://hooks.slack.com/other" })).toBeNull();
    expect(opsWebhookUrl({ SLACK_OPS_WEBHOOK_URL: "not a url" })).toBeNull();
  });
});

describe("sendOpsAlert", () => {
  it("posts the text as JSON on the production deployment", async () => {
    const fetch = okFetch();
    await expect(sendOpsAlert("hello", { env: production, fetch })).resolves.toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(WEBHOOK);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ text: "hello" });
  });

  it.each([
    ["a preview", { ...production, VERCEL_ENV: "preview" }],
    ["staging", { ...production, APP_ORIGIN: "https://staging.findmeatime.com" }],
    ["a local run", { SLACK_OPS_WEBHOOK_URL: WEBHOOK }],
    ["a missing webhook", { VERCEL: "1", VERCEL_ENV: "production" }],
  ])("posts nothing from %s", async (_name, env) => {
    const fetch = okFetch();
    await expect(sendOpsAlert("hello", { env, fetch })).resolves.toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("swallows a refusal or a network failure", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(sendOpsAlert("hello", { env: production, fetch: okFetch(500) })).resolves.toBe(false);
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(sendOpsAlert("hello", { env: production, fetch: failing })).resolves.toBe(false);
    expect(warn.mock.calls.map(([line]) => JSON.parse(line as string))).toEqual([
      { event: "ops_alert_rejected", status: 500 },
      { error: "TypeError", event: "ops_alert_failed" },
    ]);
    warn.mockRestore();
  });
});

describe("scheduleAlertText", () => {
  const start = new Date("2026-12-12T06:00:00Z");
  const end = new Date("2026-12-12T06:30:00Z");

  it("names a 1:1 booking by time, mode and short ID only", () => {
    expect(scheduleAlertText({ end, id: "3f0c2a9e-6f0d-4a53-9a0b-2f1f6f0f8a11", kind: "booking", mode: "online", start })).toBe(
      ":white_check_mark: 1:1 일정이 확정됐어요 · 12월 12일 (토) 15:00–15:30 (Asia/Seoul) · 온라인 · `3f0c2a9e`",
    );
  });

  it("names a changed booking and a group meeting in its own timezone", () => {
    expect(scheduleAlertText({ changed: true, end, id: "abcdef0123", kind: "booking", mode: "in_person", start })).toContain("1:1 일정이 변경됐어요");
    expect(scheduleAlertText({ end, id: "abcdef0123", kind: "group", mode: "online", participants: 4, start, timezone: "America/New_York" })).toBe(
      ":white_check_mark: 그룹 일정 · 4명이 확정됐어요 · 12월 12일 (토) 01:00–01:30 (America/New_York) · 온라인 · `abcdef01`",
    );
  });

  it("falls back to Seoul time for an unknown timezone", () => {
    expect(scheduleAlertText({ end, id: "abcdef0123", kind: "group", mode: "online", start, timezone: "Mars/Base" })).toContain("(Asia/Seoul)");
  });
});

describe("failure alerts", () => {
  it("lets one line per key through each window, and caps the hour", () => {
    const throttle = createFailureThrottle(10_000, 3);
    expect(throttle.allow("a", 0)).toBe(true);
    expect(throttle.allow("a", 5_000)).toBe(false);
    expect(throttle.allow("a", 10_000)).toBe(true);
    expect(throttle.allow("b", 10_000)).toBe(true);
    expect(throttle.allow("c", 10_000)).toBe(false);
    expect(throttle.allow("c", 60 * 60 * 1000 + 1)).toBe(true);
  });

  it("summarizes an error by class and digest, never its message", () => {
    expect(errorSummary(Object.assign(new TypeError("secret@example.com"), { digest: "123" }))).toBe("TypeError (digest 123)");
    expect(errorSummary(new Error("token abc"))).toBe("Error");
    expect(errorSummary("boom")).toBe("string");
  });

  it("names the deployment's commit", () => {
    expect(failureAlertText({ details: ["`/api/x`", "route"], key: "k", title: "서버 오류" }, { VERCEL_GIT_COMMIT_SHA: "f9f2e68fabc" })).toBe(
      ":rotating_light: *서버 오류* · `/api/x` · route · 배포 `f9f2e68`",
    );
  });

  it("posts once per throttled key", async () => {
    const fetch = okFetch();
    const throttle = createFailureThrottle();
    const alert = { details: ["x"], key: "same", title: "서버 오류" };
    await expect(reportFailure(alert, { env: production, fetch, throttle })).resolves.toBe(true);
    await expect(reportFailure(alert, { env: production, fetch, throttle })).resolves.toBe(false);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("spends no throttle budget while no webhook is configured", async () => {
    const throttle = createFailureThrottle();
    const allow = vi.spyOn(throttle, "allow");
    await expect(reportFailure({ details: [], key: "k", title: "t" }, { env: {}, throttle })).resolves.toBe(false);
    expect(allow).not.toHaveBeenCalled();
  });
});

describe("the operator-alert job", () => {
  const id = "3f0c2a9e-6f0d-4a53-9a0b-2f1f6f0f8a11";

  it("builds a line only for a known event with a known cause or an outbox ID", () => {
    expect(opsAlertJobText({ cause: "listener_disabled", event: "kakaotalk_relay_down" })).toBe(":rotating_light: *KakaoTalk 릴레이가 멈췄어요* · listener_disabled");
    expect(opsAlertJobText({ event: "kakaotalk_given_up", id })).toBe(`:warning: *KakaoTalk 메시지를 재시도 끝에 포기했어요* · retry_expired · outbox \`${id}\``);
    expect(opsAlertJobText({ cause: "<!channel> hi", event: "kakaotalk_relay_down" })).toBeNull();
    expect(opsAlertJobText({ event: "kakaotalk_given_up", id: "room name" })).toBeNull();
    expect(opsAlertJobText({ event: "something_else" })).toBeNull();
  });

  it("posts on production, and throws on a refused post so the job retries", async () => {
    const payload = { cause: "silent", event: "kakaotalk_relay_down" };
    await expect(createOpsAlertHandler({ env: production, fetch: okFetch() })(null, { payload })).resolves.toEqual({ sent: true });
    await expect(createOpsAlertHandler({ env: {}, fetch: okFetch() })(null, { payload })).resolves.toEqual({ sent: false });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(createOpsAlertHandler({ env: production, fetch: okFetch(500) })(null, { payload })).rejects.toThrow();
    warn.mockRestore();
    expect(createOpsAlertHandler().messagingEndpoint()).toBe("https://hooks.slack.com");
  });
});
