import { describe, expect, it } from "vitest";
import { contractProperties, CTA_NAMES, isAnalyticsValue, SERVER_EVENTS } from "./analytics-events";

describe("contractProperties", () => {
  it("keeps a named event's allowed properties and drops the rest", () => {
    expect(contractProperties("message_send", { channel: "sms", kind: "notice", stage: "accepted", text: "hello", category: null })).toEqual({
      category: null,
      channel: "sms",
      kind: "notice",
      stage: "accepted",
    });
  });

  it("names a command's own event by its operation", () => {
    expect(contractProperties("setup.update_draft", { actor_kind: "host_account", input: "x" })).toEqual({ actor_kind: "host_account" });
    expect(contractProperties("group.room_paint", { outcome: "created" })).toEqual({ outcome: "created" });
  });

  it("refuses an event it does not name", () => {
    expect(contractProperties("made_up", {})).toBeNull();
    expect(contractProperties("command", {})).toBeNull();
    expect(contractProperties("Setup.Update", {})).toBeNull();
  });

  it("allows the browser's call-to-action event", () => {
    expect(contractProperties("cta_clicked", { cta: "guest_submit_availability", $current_url: "x" })).toEqual({ cta: "guest_submit_availability" });
  });
});

describe("isAnalyticsValue", () => {
  it("accepts codes, numbers, booleans and null, and never free text", () => {
    for (const value of ["imessage", "relay_wrong_room", "booking.cancel", "2", 3, true, null]) expect(isAnalyticsValue(value)).toBe(true);
    for (const value of ["Jane Doe", "jane@example.test", "치과 예약", "https://findmeatime.com/booking/abc", "", "a".repeat(65), Number.NaN, {}, []]) {
      expect(isAnalyticsValue(value)).toBe(false);
    }
  });
});

describe("the contract's names", () => {
  it("are tokens themselves", () => {
    for (const name of [...Object.keys(SERVER_EVENTS), ...CTA_NAMES]) expect(isAnalyticsValue(name)).toBe(true);
  });
});
