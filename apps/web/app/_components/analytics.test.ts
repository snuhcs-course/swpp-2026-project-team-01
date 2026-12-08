import { describe, expect, it } from "vitest";
import { posthogOptions } from "./analytics";

const options = posthogOptions({ key: "phc_test", region: "us" }, "https://findmeatime.com");

describe("the browser's PostHog options (web-analytics D6)", () => {
  it("keeps the remote configuration that starts session replay (#522)", () => {
    // posthog-js skips the project's remote configuration when
    // advanced_disable_flags is set, and replay starts only from it.
    expect(options).not.toHaveProperty("advanced_disable_flags");
    expect(options).not.toHaveProperty("advanced_disable_decide");
    expect(options.disable_session_recording).not.toBe(true);
  });

  it("turns feature flags off, since their request does not pass before_send", () => {
    expect(options.advanced_disable_feature_flags).toBe(true);
  });

  it("masks replay and sends it uncompressed so before_send can redact it", () => {
    expect(options.session_recording).toMatchObject({ compress_events: false, maskAllInputs: true, maskTextSelector: "*" });
    expect(options.mask_all_text).toBe(true);
    expect(options.mask_all_element_attributes).toBe(true);
  });

  it("never records console lines, whatever the project's remote setting says", () => {
    expect(options.enable_recording_console_log).toBe(false);
  });

  it("sends only events the contract allows, without error text", () => {
    const beforeSend = options.before_send as (event: { event: string; properties: Record<string, unknown> } | null) => unknown;
    expect(beforeSend({ event: "unnamed_custom_event", properties: {} })).toBeNull();
    expect(JSON.stringify(beforeSend({ event: "$exception", properties: { $exception_message: "jane@example.test" } }))).not.toContain("jane");
    expect(beforeSend(null)).toBeNull();
  });
});
