import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { GroupStart, GuestStart } from "./guest-start";

// The booking-link landing for a signed-in account (host-as-guest-session).
const host = { displayName: "Barbara Liskov", handle: "barbara" };

describe("GuestStart landing", () => {
  it("tells an anonymous guest no account is needed", () => {
    const html = renderToStaticMarkup(<GuestStart host={host} />);

    expect(html).toContain("No account needed.");
    expect(html).toContain("Start in iMessage");
    expect(html).toContain("Continue with web");
    expect(html).not.toContain("Continue your request");
    expect(html).not.toContain('href="/app"');
  });

  it("offers Start by text only while SMS is available (guest-imessage-first design 5)", () => {
    expect(renderToStaticMarkup(<GuestStart host={host} />)).not.toContain("Start by text");
    const html = renderToStaticMarkup(<GuestStart host={host} sms />);
    expect(html).toContain("Start by text");
    expect(html).toContain("Start in iMessage, by text, on the web");
    expect(html.indexOf("Start in iMessage")).toBeLessThan(html.indexOf("Start by text"));
  });

  it("offers Start in KakaoTalk only where KakaoTalk is configured (guest-kakaotalk-start)", () => {
    expect(renderToStaticMarkup(<GuestStart host={host} />)).not.toContain("Start in KakaoTalk");
    const html = renderToStaticMarkup(<GuestStart host={host} kakaotalk sms />);
    expect(html).toContain("Start in KakaoTalk");
    expect(html).toContain("Start in iMessage, KakaoTalk, by text, on the web");
  });

  it("recognizes a signed-in account and offers its open request first", () => {
    const html = renderToStaticMarkup(
      <GuestStart host={host} visitor={{ name: "Ada Lovelace", openRequestPath: "/booking/1234", ownLink: false }} />,
    );

    expect(html).toContain("You&#x27;re signed in as Ada Lovelace");
    expect(html.indexOf('href="/booking/1234"')).toBeGreaterThan(-1);
    expect(html.indexOf("Continue your request")).toBeLessThan(html.indexOf("Start in iMessage"));
    expect(html).not.toContain("You need no account.");
  });

  it("keeps the usual start for a signed-in account without an open request", () => {
    const html = renderToStaticMarkup(<GuestStart host={host} visitor={{ name: "Ada Lovelace", openRequestPath: null, ownLink: false }} />);

    expect(html).toContain("Continue with web");
    expect(html).not.toContain("Continue your request");
  });

  it("tells a host their own link is theirs, with the way back to /app", () => {
    const html = renderToStaticMarkup(<GuestStart host={host} visitor={{ name: "Barbara Liskov", openRequestPath: null, ownLink: true }} />);

    expect(html).toContain("Guests use this page to book a meeting with you.");
    expect(html).toContain('href="/app"');
    expect(html).not.toContain("You&#x27;re signed in as");
  });
});

// A group meeting's shared link (group-scheduling: Shared link admits
// participants until full).
// The app's root layout provides the tooltips the start chat uses.
const group = { durationMinutes: 60, hostName: "Barbara Liskov", purpose: "킥오프", range: "Dec 7 to Dec 11 (Asia/Seoul)", token: "a".repeat(43) };

describe("GroupStart landing", () => {
  it("shows a full or closed group as closed, with nothing to start", () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <GroupStart group={{ ...group, open: false }} />
      </TooltipProvider>,
    );

    expect(html).toContain('data-screen="group-closed"');
    expect(html).toContain("킥오프");
    expect(html).toContain("This group meeting is closed: it is full, or Barbara Liskov is already choosing a time.");
    expect(html).not.toContain("Continue with Google");
  });

  it("opens the start chat for an open group, not the closed screen", () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <GroupStart group={{ ...group, open: true }} />
      </TooltipProvider>,
    );

    // The start chat with the host opens; its Google card follows the opening
    // messages, which reveal in the browser.
    expect(html).toContain('aria-label="Meeting request with Barbara Liskov"');
    expect(html).not.toContain('data-screen="group-closed"');
    expect(html).not.toContain("This group meeting is closed");
  });
});
