import type { WeeklyWindow } from "@lib/contracts/setup";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AvailabilityCard, discardPrompt, meetingTimeZone } from "./host-settings-dialog";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const windows: WeeklyWindow[] = [{ end: "17:00", start: "09:00", weekday: "monday" }];

function card(editing: "windows" | "timezone" | null, timezone: string | null = "Etc/UTC") {
  return renderToStaticMarkup(
    <AvailabilityCard busy={false} displayWindows={windows} editing={editing} onEdit={() => {}} onSave={() => {}} timezone={timezone} windows={windows} />,
  );
}

// A host changes their meeting time zone from Settings → Availability
// (settings-timezone).
describe("AvailabilityCard", () => {
  it("shows the meeting time zone with Change beside it, and Edit times", () => {
    const markup = card(null, "America/New_York");
    expect(markup).toContain("Meeting time zone: America/New York");
    expect(markup).toContain('aria-label="Change meeting time zone"');
    expect(markup).toContain("Edit times");
    expect(markup).toContain("09:00");
    expect(markup).not.toContain("Search time zones");
  });

  it("says Not set when there is no zone yet", () => {
    expect(card(null, null)).toContain("Meeting time zone: Not set");
  });

  it("opens the time zone list in place, and hides both edit buttons while it is open", () => {
    const markup = card("timezone");
    expect(markup).toContain('aria-label="Search time zones"');
    expect(markup).toContain("Save time zone");
    expect(markup).toContain("Your available times keep their hours in the new time zone.");
    expect(markup).not.toContain('aria-label="Change meeting time zone"');
    expect(markup).not.toContain("Edit times");
    // The weekly windows are not shown, nor their editor.
    expect(markup).not.toContain('aria-label="Weekly available times"');
  });

  it("hides Change while the weekly windows are being edited", () => {
    const markup = card("windows");
    expect(markup).not.toContain('aria-label="Change meeting time zone"');
    expect(markup).not.toContain("Search time zones");
  });
});

describe("meetingTimeZone", () => {
  it("shows the confirmed zone when no change is waiting", () => {
    expect(meetingTimeZone(false, "Asia/Seoul", "Etc/UTC")).toBe("Etc/UTC");
  });

  it("shows the zone the host just chose while their change waits", () => {
    expect(meetingTimeZone(true, "Asia/Seoul", "Etc/UTC")).toBe("Asia/Seoul");
  });

  it("falls back to the draft's zone before setup is confirmed", () => {
    expect(meetingTimeZone(false, "Asia/Seoul", null)).toBe("Asia/Seoul");
    expect(meetingTimeZone(true, null, "Etc/UTC")).toBe("Etc/UTC");
    expect(meetingTimeZone(false, null, null)).toBeNull();
  });
});

describe("discardPrompt", () => {
  it("names the edit that would be lost", () => {
    expect(discardPrompt("timezone")).toBe("Discard your unsaved time zone change?");
    expect(discardPrompt("windows")).toBe("Discard your unsaved window edits?");
  });
});
