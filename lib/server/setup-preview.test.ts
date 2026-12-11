import { afterEach, describe, expect, it, vi } from "vitest";
import { CalendarAccessError } from "./google-calendar";
import type { SetupRouteDependencies } from "./setup-routes";
import { createSetupPreviewHandler } from "./setup-preview";

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), proposal: vi.fn(), compose: vi.fn(), png: vi.fn() }));
vi.mock("./setup-routes", () => ({ eligibleHost: mocks.authorize, setupRouteDependenciesFromEnvironment: vi.fn() }));
vi.mock("./setup", () => ({ computeSetupProposal: mocks.proposal }));
vi.mock("./setup-channel-tools", () => ({ composeNextWeekPreview: mocks.compose }));
vi.mock("./slot-preview-image", () => ({ renderSlotPreviewPng: mocks.png }));

const deps = { db: {} } as SetupRouteDependencies;
const request = (hash = "current") => new Request(`https://findmeatime.test/api/setup/preview?proposalHash=${hash}`);
afterEach(() => vi.resetAllMocks());

function authorized() {
  mocks.authorize.mockResolvedValue({ id: "signed-in-host", kind: "host_account" });
  mocks.proposal.mockResolvedValue({ proposalHash: "current" });
}

describe("web setup preview", () => {
  it("refuses signed-out users before reading any proposal or calendar", async () => {
    mocks.authorize.mockResolvedValue(new Response(null, { status: 401 }));
    expect((await createSetupPreviewHandler(() => deps)(request())).status).toBe(401);
    expect(mocks.proposal).not.toHaveBeenCalled();
  });

  it("does not draw a changed proposal under the old review", async () => {
    authorized();
    expect((await createSetupPreviewHandler(() => deps)(request("old"))).status).toBe(409);
    expect(mocks.compose).not.toHaveBeenCalled();
  });

  it("uses the signed-in host and serves a private uncached PNG", async () => {
    authorized();
    mocks.compose.mockResolvedValue({ preview: { reviewRef: "CURRENT" } });
    mocks.png.mockResolvedValue(Buffer.from("png"));
    const response = await createSetupPreviewHandler(() => deps)(request());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(mocks.proposal).toHaveBeenCalledWith(deps.db, "signed-in-host");
    expect(mocks.compose.mock.calls[0]?.[2]).toBe("signed-in-host");
    expect(await response.text()).toBe("png");
  });

  it("does not infer open times from an incomplete draft", async () => {
    authorized();
    mocks.compose.mockResolvedValue({ preview: null, missing: ["travelMode"] });
    expect((await createSetupPreviewHandler(() => deps)(request())).status).toBe(400);
    expect(mocks.png).not.toHaveBeenCalled();
  });

  it("reports unavailable Calendar access without drawing free time", async () => {
    authorized();
    mocks.compose.mockRejectedValue(new CalendarAccessError("calendar_unavailable"));
    expect((await createSetupPreviewHandler(() => deps)(request())).status).toBe(503);
    expect(mocks.png).not.toHaveBeenCalled();
  });
});
