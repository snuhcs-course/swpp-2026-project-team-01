import type { EmailMeetingItem, EmailMeetingState } from "@lib/contracts/email-meeting";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmailMeetingCard } from "./email-meeting-card";

// The Email card in /app (host-email-cc task 5.3): the tag, each state, its
// buttons, and never an address.
const item = (state: EmailMeetingState, overrides: Partial<EmailMeetingItem> = {}): EmailMeetingItem => ({
  attendees: ["Jane Kim", "Sam Lee"],
  booked: state === "booked" ? { end: "2026-12-15T01:30:00.000Z", start: "2026-12-15T01:00:00.000Z" } : null,
  createdAt: "2026-12-11T00:00:00.000Z",
  id: "00000000-0000-4000-8000-000000000001",
  settled: state === "awaiting_host" ? { end: "2026-12-16T05:30:00.000Z", start: "2026-12-16T05:00:00.000Z" } : null,
  state,
  subject: "Quarterly sync",
  timezone: "Asia/Seoul",
  ...overrides,
});
const render = (entry: EmailMeetingItem) => renderToStaticMarkup(<EmailMeetingCard item={entry} onAction={async () => null} />);

describe("the Email card", () => {
  it.each([
    ["offering", "Finding a time", false, true],
    ["awaiting_host", "Waiting for you", true, true],
    ["booked", "Booked", false, true],
    ["stopped", "Stopped", false, false],
    ["expired", "Expired", false, false],
    ["cancelled", "Cancelled", false, false],
  ] as const)("shows %s with its label and buttons", (state, label, nameTime, cancel) => {
    const html = render(item(state));
    expect(html).toContain(">Email<");
    expect(html).toContain(label);
    expect(html).toContain("Jane Kim, Sam Lee");
    expect(html.includes("Name this time")).toBe(nameTime);
    expect(html.includes(">Cancel<")).toBe(cancel);
    expect(html).not.toContain("@");
  });

  it("shows the booked time and the agreed time", () => {
    expect(render(item("booked"))).toMatch(/Dec.*15|15.*Dec|12\/15/);
    expect(render(item("awaiting_host"))).toContain("Everyone agreed");
    expect(render(item("offering"))).toContain("Time not set yet");
  });
});
