import { describe, expect, it } from "vitest";
import { notSavedMessage } from "./host-handle";

// A new handle that could not go live (#673): the host learns why the old link
// still works and what to answer.
describe("a handle change that is recorded but not live", () => {
  it("names the settings the change still waits on", () => {
    expect(notSavedMessage("incomplete", ["meetingMode", "location"])).toBe(
      "Your change is recorded, but your old link still works until you finish Online or in person, Where you meet. Open Settings to finish it.",
    );
  });

  it("keeps the calendar reasons and falls back when nothing is named", () => {
    expect(notSavedMessage("calendar_unavailable", ["meetingMode"])).toMatch(/Google Calendar could not be read/);
    expect(notSavedMessage("incomplete")).toBe("Your change is recorded, but your old link still works. Review and confirm the changes in Settings.");
  });
});
