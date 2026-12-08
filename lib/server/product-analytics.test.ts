import { afterEach, describe, expect, it, vi } from "vitest";
import {
  analyticsMessage,
  anonymousAnalyticsId,
  type AnalyticsSink,
  captureAfterCommit,
  captureServerEvent,
  serverAnalyticsConfig,
  setAnalyticsSinkForTests,
} from "./product-analytics";

const production = { POSTHOG_PROJECT_KEY: "phc_AbC123xyz", VERCEL: "1", VERCEL_ENV: "production" };

describe("serverAnalyticsConfig", () => {
  it("sends from the Vercel production deployment with a project key", () => {
    expect(serverAnalyticsConfig(production)).toEqual({ host: "https://us.i.posthog.com", key: "phc_AbC123xyz" });
    expect(serverAnalyticsConfig({ ...production, POSTHOG_REGION: "eu" })).toEqual({ host: "https://eu.i.posthog.com", key: "phc_AbC123xyz" });
    expect(serverAnalyticsConfig({ ...production, VERCEL_TARGET_ENV: "production" })).toEqual({ host: "https://us.i.posthog.com", key: "phc_AbC123xyz" });
  });

  it("stays off on a preview, locally, in development, for a contradictory target and without a valid key", () => {
    expect(serverAnalyticsConfig({ ...production, VERCEL_ENV: "preview" })).toBeNull();
    expect(serverAnalyticsConfig({ ...production, VERCEL_TARGET_ENV: "staging" })).toBeNull();
    expect(serverAnalyticsConfig({ ...production, VERCEL_ENV: "preview", VERCEL_TARGET_ENV: "production" })).toBeNull();
    expect(serverAnalyticsConfig({ ...production, VERCEL_ENV: "development" })).toBeNull();
    expect(serverAnalyticsConfig({ POSTHOG_PROJECT_KEY: "phc_AbC123xyz" })).toBeNull();
    expect(serverAnalyticsConfig({ ...production, VERCEL: undefined })).toBeNull();
    expect(serverAnalyticsConfig({ ...production, POSTHOG_PROJECT_KEY: "phx_personal" })).toBeNull();
    expect(serverAnalyticsConfig({ ...production, POSTHOG_REGION: "ap" })).toBeNull();
  });
});

describe("analyticsMessage", () => {
  it("identifies a host by their account and gives them a profile", () => {
    expect(analyticsMessage({ event: "request.approve", properties: { actor_kind: "host_account" }, subject: { hostAccountId: "host-1", kind: "host" } }, production)).toEqual({
      distinctId: "host-1",
      event: "request.approve",
      properties: { $process_person_profile: true, actor_kind: "host_account", deployment: "production", source: "server" },
    });
  });

  it("gives anyone else a stable pseudonym and no profile", () => {
    const message = analyticsMessage({ event: "booking.cancel", subject: { id: "request-1", kind: "anonymous", scope: "request" } }, production);
    expect(message?.distinctId).toBe(anonymousAnalyticsId("request", "request-1"));
    expect(message?.distinctId).toMatch(/^request:[0-9a-f]{20}$/);
    expect(message?.distinctId).not.toContain("request-1");
    expect(message?.properties.$process_person_profile).toBe(false);
    expect(analyticsMessage({ event: "channel_message_received", subject: { kind: "anonymous", scope: "channel" } }, production)?.distinctId).toBe("channel:anonymous");
  });

  it("sends only the properties the contract allows, as tokens", () => {
    const message = analyticsMessage(
      {
        event: "command_failed",
        // A value with spaces or an address is free text: it is dropped, as is a key the contract does not name.
        properties: { category: "forbidden", operation: "booking.cancel", reason: "Jane <jane@example.test> said no", unexpected: "x" } as never,
        subject: { kind: "anonymous", scope: "command" },
      },
      production,
    );
    expect(message?.properties).toEqual({ $process_person_profile: false, category: "forbidden", deployment: "production", operation: "booking.cancel", source: "server" });
  });

  it("drops an event the contract does not name", () => {
    expect(analyticsMessage({ event: "made_up_event" as never, subject: { kind: "anonymous", scope: "job" } }, production)).toBeNull();
  });
});

describe("captureServerEvent", () => {
  afterEach(() => {
    setAnalyticsSinkForTests(undefined);
    vi.restoreAllMocks();
  });

  it("sends the event, resolves once it is flushed and never throws", async () => {
    const capture = vi.fn();
    let flushed = false;
    setAnalyticsSinkForTests({ capture, flush: () => new Promise<void>((resolve) => setTimeout(() => { flushed = true; resolve(); }, 5)) });
    await captureServerEvent({ event: "job_processed", properties: { kind: "booking", result: "completed" }, subject: { kind: "anonymous", scope: "job" } }, production);
    expect(flushed).toBe(true);
    expect(capture).toHaveBeenCalledWith(expect.objectContaining({ event: "job_processed", properties: expect.objectContaining({ kind: "booking", result: "completed" }) }));

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const failing: AnalyticsSink = {
      capture: () => {
        throw new TypeError("unreachable https://us.i.posthog.com?secret=1");
      },
      flush: () => Promise.reject(new Error("unreachable")),
    };
    setAnalyticsSinkForTests(failing);
    await expect(captureServerEvent({ event: "job_processed", subject: { kind: "anonymous", scope: "job" } }, production)).resolves.toBeUndefined();
    // The failure reaches the logs by its class only.
    expect(warn).toHaveBeenCalledWith(JSON.stringify({ error: "TypeError", event: "product_analytics_send_failed" }));
  });

  it("does nothing without analytics", async () => {
    await expect(captureServerEvent({ event: "job_processed", subject: { kind: "anonymous", scope: "job" } }, { VERCEL_ENV: "preview" })).resolves.toBeUndefined();
    setAnalyticsSinkForTests(null);
    await expect(captureServerEvent({ event: "job_processed", subject: { kind: "anonymous", scope: "job" } }, production)).resolves.toBeUndefined();
  });

  it("sends at once outside a transaction this app began", () => {
    const capture = vi.fn();
    setAnalyticsSinkForTests({ capture, flush: () => Promise.resolve() });
    captureAfterCommit({} as never, { event: "job_processed", subject: { kind: "anonymous", scope: "job" } }, production);
    expect(capture).toHaveBeenCalledTimes(1);
  });
});
