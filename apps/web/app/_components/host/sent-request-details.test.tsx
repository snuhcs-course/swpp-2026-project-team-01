import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SentRequestDetails } from "@lib/contracts/workspace-request";
import type { WorkspaceRequestItem } from "@lib/contracts/workspace-request";
import { SentMeetingDetails } from "./sent-request-details";
import { opensSentRequestPage } from "./host-requests";

const view: SentRequestDetails = {
  requestId: "request", revision: 4, state: "booked", canCancel: true,
  booking: { state: "confirmed", failure: null, receipt: {
    title: "Eat pizza", start: "2099-12-15T10:00:00Z", end: "2099-12-15T11:00:00Z", durationMinutes: 60,
    mode: "in_person", location: "SNU", linkPlan: null, joinUrl: null, calendarUrl: null,
    organizer: { name: "Host", email: "host@example.test" }, requester: { name: "Guest", email: "guest@example.test" },
  } },
};
const render = (data = view) => renderToStaticMarkup(<SentMeetingDetails onCancel={async () => true} view={data} />);

describe("sent meeting details", () => {
  it("shows the confirmed receipt and guest cancellation without chat or change controls", () => {
    const html = render();
    expect(html).toMatch(/<h3[^>]*>Eat pizza<\/h3>/);
    expect(html).not.toMatch(/<dt[^>]*>What<\/dt>/);
    expect(html).not.toMatch(/>Meeting<\/p>/);
    expect(html).not.toMatch(/<h3[^>]*>Booked<\/h3>/);
    for (const text of ["Eat pizza", "SNU", "60 minutes", "host@example.test", "guest@example.test", "Cancel meeting"]) expect(html).toContain(text);
    for (const text of ["Change meeting", "Open the request page", "read only", "Open in Google Calendar", "Apply these details"]) expect(html).not.toContain(text);
  });
  it("hides cancellation when the server refuses it or the meeting has started", () => {
    expect(render({ ...view, canCancel: false })).not.toContain("Cancel meeting");
    expect(render({ ...view, booking: { ...view.booking!, receipt: { ...view.booking!.receipt!, start: "2000-01-01T00:00:00Z" } } })).not.toContain("Cancel meeting");
  });
  it("keeps a standing meeting visible during a host change", () => {
    const html = render({ ...view, state: "negotiating" });
    expect(html).toContain("Eat pizza");
    expect(html).toMatch(/<h3[^>]*>Eat pizza<\/h3>/);
    expect(html).not.toContain("Change meeting");
  });
  it("does not send booked or standing sent meetings to the old request page", () => {
    const item = { direction: "sent", state: "booked", active: false, bookingPath: "/booking/private" } as WorkspaceRequestItem;
    expect(opensSentRequestPage(item)).toBe(false);
    expect(opensSentRequestPage({ ...item, active: true, state: "negotiating", hasBooking: true })).toBe(false);
    expect(opensSentRequestPage({ ...item, active: true, state: "negotiating", hasBooking: false })).toBe(true);
  });
});

it("shows proposed terms and only accept/decline choices while preserving the current receipt", () => {
  const html = render({ ...view, state: "negotiating", pendingChange: {
    version: 2, start: "2099-12-16T10:00:00Z", end: "2099-12-16T10:30:00Z", durationMinutes: 30,
    mode: "in_person", location: "New cafe", linkPlan: null, displayTimezones: ["Asia/Seoul"], participants: [],
  } });
  for (const text of ["Accept changes", "Decline changes", "New cafe", "30 minutes", "Current meeting", "SNU", "60 minutes"]) expect(html).toContain(text);
  for (const text of ["Cancel meeting", "Choose another time", "Approve this proposal"]) expect(html).not.toContain(text);
});
