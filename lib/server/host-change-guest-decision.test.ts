import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Transaction } from "./database";
import type { LockedRequest } from "./request-guard";
import { lockAccountRequesterRequest } from "./request-guard";
import { agreeLockedRequest } from "./request-proposals";
import { authorizedHostShare, pendingHostBookingChange } from "./host-booking-change";
import { approveCommandWith } from "./bookings";
import { checkInterval, publishEvaluation } from "./evaluation";
import { dropChange } from "./request-lifecycle";
import { enqueueAgreementEmail } from "./agreement-notice";
import { enqueueHostNotice } from "./imessage-notices";
import { sentChangeDecisionCommand } from "./sent-change-decisions";

vi.mock("./host-booking-change", () => ({ authorizedHostShare: vi.fn(), pendingHostBookingChange: vi.fn() }));
vi.mock("./bookings", async original => ({ ...await original<typeof import("./bookings")>(), approveCommandWith: vi.fn() }));
vi.mock("./evaluation", async original => ({ ...await original<typeof import("./evaluation")>(), checkInterval: vi.fn(), publishEvaluation: vi.fn() }));
vi.mock("./group-participants", () => ({ refuseGroupRequest: vi.fn() }));
vi.mock("./request-guard", async original => ({ ...await original<typeof import("./request-guard")>(), lockAccountRequesterRequest: vi.fn() }));
vi.mock("./request-lifecycle", async original => ({ ...await original<typeof import("./request-lifecycle")>(), dropChange: vi.fn() }));
vi.mock("./agreement-notice", async original => ({ ...await original<typeof import("./agreement-notice")>(), enqueueAgreementEmail: vi.fn() }));
vi.mock("./imessage-notices", () => ({ enqueueAgreementNotice: vi.fn(), enqueueHostNotice: vi.fn() }));

const request = { id: "request", host_account_id: "receiving-host", state: "negotiating", revision: 7, requester_name: "Guest", contact_email: "guest@example.test", details: {} } as LockedRequest;
const context = { actor: { kind: "requester_request", id: "request" }, correlationId: "test", expectedRevision: 7, resourceId: "request", retryKey: "accept-once", input: { version: 2 } } as const;
let tx: Transaction;
let statements: string[];
let reserve: ReturnType<typeof vi.fn>;
let latestVersion: number;
beforeEach(() => {
  vi.clearAllMocks(); latestVersion = 2; statements = [];
  vi.mocked(pendingHostBookingChange).mockResolvedValue({ phase: "awaiting_guest", proposalVersion: 2 });
  vi.mocked(authorizedHostShare).mockResolvedValue("receiving-host");
  vi.mocked(lockAccountRequesterRequest).mockResolvedValue(request);
  vi.mocked(checkInterval).mockResolvedValue({ ok: true } as never);
  reserve = vi.fn(async () => ({ bookingId: "replacement", revision: 9, state: "reserved" }));
  vi.mocked(approveCommandWith).mockReturnValue({ run: reserve } as never);
  tx = vi.fn(async (parts: TemplateStringsArray) => {
    const sql = parts.join("?").replace(/\s+/g, " ").trim(); statements.push(sql);
    if (sql.startsWith("select p.id, p.version")) return [{ id: "proposal", version: latestVersion, evaluation_revision: 7, agreed_at: null, details: { start: "2099-12-18T09:00:00Z", end: "2099-12-18T09:30:00Z", mode: "online", durationMinutes: 30, linkPlan: { kind: "google_meet" } } }];
    if (sql.startsWith("select clock_timestamp")) return [{ now: new Date("2099-12-01") }];
    return [];
  }) as unknown as Transaction;
});
const accept = () => agreeLockedRequest(tx, context, request, () => ({} as never), () => ({} as never));

describe("guest decision on a host-authorized booking change", () => {
  it("records guest agreement and reserves with the verified sharing host, with no new approval notice", async () => {
    expect(await accept()).toEqual({ outcome: "agreed", state: "booking", version: 2, revision: 9, bookingId: "replacement" });
    expect(authorizedHostShare).toHaveBeenCalledWith(tx, "request", 2);
    expect(reserve).toHaveBeenCalledOnce();
    expect(reserve).toHaveBeenCalledWith(tx, expect.objectContaining({ actor: { kind: "host_account", id: "receiving-host" }, expectedRevision: 8, input: { version: 2 } }));
    expect(statements.some(sql => sql.startsWith("insert into app.agreements"))).toBe(true);
    expect(enqueueHostNotice).not.toHaveBeenCalled();
    expect(enqueueAgreementEmail).not.toHaveBeenCalled();
  });
  it("refuses stale versions before recording agreement", async () => {
    latestVersion = 3;
    await expect(accept()).rejects.toMatchObject({ category: "stale_revision", reason: "proposal_superseded" });
    expect(reserve).not.toHaveBeenCalled();
    expect(statements.some(sql => sql.startsWith("insert"))).toBe(false);
  });
  it("does not substitute guest identity or an unverified share for host authority", async () => {
    vi.mocked(authorizedHostShare).mockResolvedValue(null);
    await expect(accept()).rejects.toMatchObject({ category: "forbidden" });
    expect(reserve).not.toHaveBeenCalled();
    expect(statements.some(sql => sql.startsWith("insert"))).toBe(false);
  });
  it("keeps initial requests awaiting host approval", async () => {
    vi.mocked(pendingHostBookingChange).mockResolvedValue(null);
    expect(await accept()).toMatchObject({ outcome: "agreed", state: "awaiting_host_approval", revision: 8 });
    expect(reserve).not.toHaveBeenCalled();
    expect(enqueueHostNotice).toHaveBeenCalled();
    expect(authorizedHostShare).not.toHaveBeenCalled();
  });
  it("drops an unavailable change while retaining the original instead of searching other times", async () => {
    vi.mocked(checkInterval).mockResolvedValue({ ok: false, problem: "busy" } as never);
    expect(await accept()).toMatchObject({ outcome: "time_unavailable", originalBookingRetained: true, evaluationId: null });
    expect(dropChange).toHaveBeenCalledWith(tx, "request", "withdrawn");
    expect(reserve).not.toHaveBeenCalled();
    expect(publishEvaluation).not.toHaveBeenCalled();
  });
  it("declines only the exact pending version using the matched account", async () => {
    expect(await sentChangeDecisionCommand(false).run(tx, { ...context, actor: { kind: "host_account", id: "matched-guest" } })).toEqual({ state: "booked", revision: 8 });
    expect(lockAccountRequesterRequest).toHaveBeenCalledWith(tx, "request", "matched-guest");
    expect(dropChange).toHaveBeenCalledWith(tx, "request", "withdrawn");
    expect(reserve).not.toHaveBeenCalled();
  });
  it("refuses stale account decisions and nonaccount actors before dropping anything", async () => {
    await expect(sentChangeDecisionCommand(false).run(tx, context)).rejects.toMatchObject({ category: "forbidden" });
    vi.mocked(pendingHostBookingChange).mockResolvedValue({ phase: "awaiting_guest", proposalVersion: 3 });
    await expect(sentChangeDecisionCommand(false).run(tx, { ...context, actor: { kind: "host_account", id: "matched-guest" } })).rejects.toMatchObject({ category: "stale_revision" });
    expect(dropChange).not.toHaveBeenCalled();
  });
});
