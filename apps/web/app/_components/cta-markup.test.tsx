import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MeetingActions } from "./guest/meeting-actions";
import { SignInCard } from "./sign-in-card";

// The funnel's calls to action carry the marker the browser client records
// (apps/web/lib/analytics.ts), so a click on them reaches analytics.
describe("calls to action in the markup", () => {
  it("marks the Google sign-in", () => {
    expect(renderToStaticMarkup(<SignInCard />)).toMatch(/<a[^>]*href="\/auth\/sign-in"[^>]*data-cta="host_sign_in"/);
  });

  it("marks a guest's change of a meeting", () => {
    const html = renderToStaticMarkup(<MeetingActions bookingId="b" mode="booked" revision={1} />);
    expect(html).toContain('data-cta="guest_change_meeting"');
  });
});
