import type { SetupState } from "@/lib/setup/client";
import type { SetupContextValue } from "./setup/setup-context";
import { SETUP_FIELD_NAMES, STARTER_DEFAULTS } from "@lib/contracts/setup";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { HostWorkspace } from "./host-workspace";
import { reviewConfirmationSteps } from "./setup/review-card";

const fixture = vi.hoisted(() => ({ value: null as SetupContextValue | null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock("./workspace-menu", () => ({ WorkspaceMenu: () => null }));
vi.mock("./imessage/imessage-card", () => ({
  IMESSAGE_CARD_ID: "messaging", ImessageCard: () => <p>Messaging connection</p>, rememberedLater: () => false, rememberLater: () => {},
}));
vi.mock("./setup/setup-context", async (original) => ({
  ...await original<typeof import("./setup/setup-context")>(),
  useSetupController: () => ({ loadError: null, reload: vi.fn(), state: fixture.value?.state, value: fixture.value }),
}));

function state(): SetupState {
  const values = {
    ...STARTER_DEFAULTS, timezone: "Asia/Seoul", meetingMode: "either", travelMode: "transit",
    location: { kind: "places", areas: ["Gangnam"], venue: null }, displayName: "Ada", handle: "ada713",
  };
  return {
    account: { googleEmail: null }, analysis: null, analysisSkipped: true, assistantNotes: null,
    calendar: { connected: true, invalid: false, calendars: null, recommendations: null, error: null, destinationLost: false },
    confirmedAt: null, draft: { revision: 12 },
    fields: Object.fromEntries(SETUP_FIELD_NAMES.map(field => [field, {
      confirmed: null, draft: null, suggestion: null,
      proposed: { value: values[field as keyof typeof values], source: ["meetingMode", "location", "travelMode"].includes(field) ? "stated" : "starter_default", accepted: false },
    }])),
    handleAvailability: "available", links: null, missingFields: ["meetingMode"], nextAction: "review_suggestions",
    pendingChanges: false, placeHint: null, proposalHash: "review-713", readiness: { ready: false, handle: null, displayName: null },
    roles: { conflictCalendars: [{ summary: "Work" }], bookingCalendar: { summary: "Work" } },
    tutorialOffered: false, webReview: { missingFields: [] },
  } as unknown as SetupState;
}

function render(snapshot = state()) {
  fixture.value = { state: snapshot, busy: null, notice: null, editing: null, skipped: new Map(), early: false,
    editingCalendars: false, run: vi.fn(), reload: vi.fn(), setEditing: vi.fn(), setSkipped: vi.fn(),
    setEarly: vi.fn(), setEditingCalendars: vi.fn(), retry: vi.fn(), dismissNotice: vi.fn(),
  };
  return renderToStaticMarkup(<HostWorkspace />);
}

describe("KakaoTalk web setup handoff (#713)", () => {
  it("opens the actual review and preview without replaying optional wizard questions", () => {
    const html = render();
    expect(html).toContain("Review your booking settings");
    expect(html).toContain("Confirm and save proposed settings");
    expect(html).toContain("Gangnam");
    expect(html).toContain("/api/setup/preview?proposalHash=review-713");
    expect(html).not.toContain("Finish setup with Thyme in your messaging app");
    expect(html).not.toContain("Messaging connection");
    expect(html).not.toContain("What time zone");
    expect(html).not.toMatch(/<button[^>]* disabled=""[^>]*>Confirm and save/);
  });

  it("keeps other messengers in their existing chat setup", () => {
    const html = render({ ...state(), webReview: null });
    expect(html).toContain("Finish setup with Thyme in your messaging app");
    expect(html).not.toContain("Confirm and save proposed settings");
  });

  it("names missing answers, disables confirmation and offers an editor", () => {
    const html = render({ ...state(), webReview: { missingFields: ["travelMode"] } });
    expect(html).toContain("Still needed:");
    expect(html).toMatch(/<button[^>]* disabled=""[^>]*>Confirm and save/);
    expect(html).not.toContain("/api/setup/preview");
  });

  it("keeps calendar connection prerequisites ahead of the review", () => {
    const html = render({ ...state(), nextAction: "connect_calendar" });
    expect(html).not.toContain("Confirm and save proposed settings");
    expect(html).toContain("Connect Google Calendar");
  });

  it("accepts exactly the displayed stated answers before confirming the same hash with chained revisions", () => {
    const steps = reviewConfirmationSteps(state());
    expect(steps.slice(0, -1).map(step => step.input.field)).toEqual(["meetingMode", "location", "travelMode"]);
    expect(steps[0]).toMatchObject({ expectedRevision: 12, input: { action: "use_suggestion", shown: "either" } });
    expect(steps.slice(1).every(step => step.expectedRevision === "previous")).toBe(true);
    expect(steps.at(-1)).toMatchObject({ operation: "setup.confirm_settings", input: { proposalHash: "review-713" } });
    expect(reviewConfirmationSteps({ ...state(), webReview: null })).toEqual([
      { expectedRevision: 12, input: { proposalHash: "review-713" }, operation: "setup.confirm_settings" },
    ]);
  });
});
