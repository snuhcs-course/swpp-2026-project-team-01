import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HostDashboard } from "./host-dashboard";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }) }));
vi.mock("./host-settings-dialog", () => ({ HostSettingsDialog: () => null }));
vi.mock("./workspace-menu", () => ({ WorkspaceMenu: () => null }));

// The first render happens twice, on the server (UTC in deployment) and in the
// visitor's browser, and React refuses to hydrate when the two differ (#526).
// The instant is Monday 02:05 in Seoul and Sunday 17:05 in UTC, so a render
// that reads the process's own zone or date draws another week and label.
const zoneBefore = process.env.TZ;

function firstRender(processZone: string) {
  process.env.TZ = processZone;
  return renderToStaticMarkup(<HostDashboard timeZone="Asia/Seoul" today="2026-11-30" />);
}

describe("HostDashboard", () => {
  afterEach(() => {
    vi.useRealTimers();
    if (zoneBefore === undefined) delete process.env.TZ;
    else process.env.TZ = zoneBefore;
  });

  it("draws the same first week in the host's saved time zone whatever zone the process runs in", () => {
    vi.useFakeTimers({ now: new Date("2026-11-29T17:05:00.000Z") });
    const server = firstRender("UTC");
    expect(server).toContain("November 30 – December 6, 2026");
    expect(server).toContain("<small>Asia/Seoul</small>");
    expect(server).toContain("Monday, November 30");
    expect(firstRender("Asia/Seoul")).toBe(server);
    expect(firstRender("America/Los_Angeles")).toBe(server);
  });
  it("shows five compact source filters with one visible control each", () => {
    const markup = renderToStaticMarkup(<HostDashboard timeZone="Asia/Seoul" today="2026-11-30" />);
    const filters = markup.match(/<div class="hd-filters">([\s\S]*?)<\/div>/)?.[1];
    expect(filters).toBeDefined();
    expect(filters?.match(/<label>/g)).toHaveLength(5);
    expect(filters?.match(/<input[^>]*type="checkbox"/g)).toHaveLength(5);
    expect(filters?.match(/<i aria-hidden="true"[^>]*hd-filter-key/g)).toHaveLength(5);
    expect(filters).toContain("Google Calendar");
    expect(filters).toContain("Bookings");
    expect(filters).toContain("Sent requests");
    expect(filters).toContain("To decide");
    expect(filters).toContain("Open times");
    expect(filters).not.toContain("Show");
    expect(filters).not.toContain("Find Me a Time meetings");
    expect(filters).not.toContain("Requests to decide");
  });

  it("shows the host's handle as their public link with an icon button that edits it", () => {
    const markup = renderToStaticMarkup(<HostDashboard handle="dohyeon" origin="https://findmeatime.com" timeZone="Asia/Seoul" today="2026-11-30" />);
    expect(markup).toContain("YOUR BOOKING LINK");
    expect(markup).toContain("https://findmeatime.com/dohyeon");
    expect(markup).toContain('aria-label="Copy booking link"');
    expect(markup).toContain('aria-label="Edit handle"');
  });
  it("shows the group guide directly after the booking link only when available", () => {
    const props = { handle: "dohyeon", origin: "https://findmeatime.com", timeZone: "Asia/Seoul", today: "2026-11-30" };
    const enabled = renderToStaticMarkup(<HostDashboard {...props} groupGuideAccountId="findmeatime" />);
    expect(enabled).toContain("PLAN WITH A GROUP");
    expect(enabled).toContain("How to invite");
    expect(enabled.indexOf("YOUR BOOKING LINK")).toBeLessThan(enabled.indexOf("PLAN WITH A GROUP"));
    expect(renderToStaticMarkup(<HostDashboard {...props} />)).not.toContain("PLAN WITH A GROUP");
  });
});
