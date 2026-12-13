import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSentRequestCommandHandler, createSentRequestDetailsHandler } from "./host-request-routes";
import { readSentRequestDetails } from "./workspace-requests";
import { verifiedUserId } from "./supabase-auth";
import { readHostStanding } from "./host-eligibility";
import { runCommand } from "./commands";
import type { ChatRouteDependencies } from "./chat-routes";

vi.mock("./supabase-auth", async (original) => ({ ...await original<typeof import("./supabase-auth")>(), verifiedUserId: vi.fn() }));
vi.mock("./host-eligibility", async (original) => ({ ...await original<typeof import("./host-eligibility")>(), readHostStanding: vi.fn() }));
vi.mock("./workspace-requests", async (original) => ({ ...await original<typeof import("./workspace-requests")>(), readSentRequestDetails: vi.fn() }));
vi.mock("./commands", async (original) => ({ ...await original<typeof import("./commands")>(), runCommand: vi.fn() }));

const origin = "https://findmeatime.test";
const deps = () => ({ appOrigin: origin, db: {}, auth: {} } as ChatRouteDependencies);
const id = "00000000-0000-4000-8000-000000000001";
const context = { params: Promise.resolve({ requestId: id }) };
const post = (operation: string, requestOrigin = origin) => new Request(`${origin}/api/host/workspace-requests/${id}/commands`, {
  method: "POST", headers: { origin: requestOrigin, "content-type": "application/json" },
  body: JSON.stringify({ operation, expectedRevision: 2, retryKey: "cancel-once", input: {} }),
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(verifiedUserId).mockResolvedValue("verified-user");
  vi.mocked(readHostStanding).mockResolvedValue({ hostAccountId: "guest-account", eligible: true, ready: true, nextAction: null });
});

describe("sent meeting routes", () => {
  it("requires sign-in before reading receipt data", async () => {
    vi.mocked(verifiedUserId).mockResolvedValue(null);
    expect((await createSentRequestDetailsHandler(deps)(new Request(origin), context)).status).toBe(401);
    expect(readSentRequestDetails).not.toHaveBeenCalled();
  });
  it("uses the verified account and conceals an unmatched request", async () => {
    vi.mocked(readSentRequestDetails).mockResolvedValue(null);
    expect((await createSentRequestDetailsHandler(deps)(new Request(origin), context)).status).toBe(404);
    expect(readSentRequestDetails).toHaveBeenCalledWith(expect.anything(), "guest-account", id);
  });
  it("rejects change commands and cross-origin cancellation", async () => {
    expect((await createSentRequestCommandHandler(deps)(post("booking.change"), context)).status).toBe(400);
    expect((await createSentRequestCommandHandler(deps)(post("booking.cancel", "https://outsider.test"), context)).status).toBe(403);
    expect(runCommand).not.toHaveBeenCalled();
  });
  it("passes cancellation revision and retry identity through the command pipeline", async () => {
    vi.mocked(runCommand).mockResolvedValueOnce({ ok: true, correlationId: "test", replayed: false, result: { state: "cancelled" } });
    vi.mocked(readSentRequestDetails).mockResolvedValue(null);
    expect((await createSentRequestCommandHandler(deps)(post("booking.cancel"), context)).status).toBe(201);
    const [commandDeps, command, input] = vi.mocked(runCommand).mock.calls[0]!;
    expect(await commandDeps.authenticate()).toEqual({ kind: "host_account", id: "guest-account" });
    expect(command.operation).toBe("booking.cancel");
    expect(input).toEqual({ expectedRevision: 2, input: {}, resourceId: id, retryKey: "cancel-once" });
  });
});
