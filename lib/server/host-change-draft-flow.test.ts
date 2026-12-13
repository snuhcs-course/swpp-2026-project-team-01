import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Transaction } from "./database";
import { latestProposalOf, lockHostRequest } from "./bookings";
import { publishEvaluation } from "./evaluation";
import { dropChange } from "./request-lifecycle";
import { dismissChangesCommand, shareChangesCommand, suggestChangesCommand } from "./shared-changes";

vi.mock("./bookings", async (original) => ({ ...await original<typeof import("./bookings")>(), latestProposalOf: vi.fn(), lockHostRequest: vi.fn() }));
vi.mock("./evaluation", async (original) => ({ ...await original<typeof import("./evaluation")>(), publishEvaluation: vi.fn() }));
vi.mock("./request-exceptions", async (original) => ({ ...await original<typeof import("./request-exceptions")>(), invalidateExceptions: vi.fn() }));
vi.mock("./request-lifecycle", async (original) => ({ ...await original<typeof import("./request-lifecycle")>(), dropChange: vi.fn() }));

const now = new Date("2099-01-01T00:00:00Z");
const start = new Date("2099-01-10T00:00:00Z");
const base = { id: "original-proposal", version: 1, start_at: start, details: { durationMinutes: 60, mode: "online", location: null, linkPlan: { kind: "google_meet" } } };
const request = { id: "request", host_account_id: "host", state: "booked", revision: 4, open: false, details: { durationMinutes: 60, mode: "online" }, expires_at: new Date("2098-12-01") };
const context = { actor: { kind: "host_account", id: "host" }, correlationId: "test", expectedRevision: 4, resourceId: "request", retryKey: "draft-once" } as const;
let pendingRevision: number;
let pendingVersion: number;
let legacyUntouched: boolean;
let meetingStarted: boolean;
let statements: string[];
let tx: Transaction;

beforeEach(() => {
  vi.clearAllMocks();
  pendingRevision = 4; pendingVersion = 1; legacyUntouched = false; meetingStarted = false; statements = [];
  vi.mocked(lockHostRequest).mockResolvedValue(request as unknown as Awaited<ReturnType<typeof lockHostRequest>>);
  vi.mocked(latestProposalOf).mockResolvedValue(base as unknown as Awaited<ReturnType<typeof latestProposalOf>>);
  vi.mocked(publishEvaluation).mockResolvedValue({ evaluationId: "evaluation" } as Awaited<ReturnType<typeof publishEvaluation>>);
  const query = vi.fn(async (parts: TemplateStringsArray) => {
    const sql = [...parts].join("?").replace(/\s+/g, " ").trim();
    statements.push(sql);
    if (sql.includes("from app.bookings") && sql.includes("clock_timestamp")) return [{ start_at: meetingStarted ? new Date("2098-12-31") : start, now }];
    if (sql.startsWith("select clock_timestamp")) return [{ now }];
    if (sql.startsWith("select id, changes, base_revision")) return [{ id: "draft", changes: { durationMinutes: 45 }, base_revision: pendingRevision, base_proposal_version: pendingVersion }];
    if (sql.startsWith("insert into app.shared_change_drafts")) return [{ id: "draft" }];
    if (sql.startsWith("update app.shared_change_drafts set state = 'dismissed'")) return [{ base_revision: pendingRevision, base_proposal_version: pendingVersion }];
    if (sql.startsWith("select 1 from app.bookings")) return legacyUntouched ? [{}] : [];
    return [];
  });
  tx = Object.assign(query, { json: (value: unknown) => value, unsafe: (value: string) => value }) as unknown as Transaction;
});
const writesRequest = () => statements.some(sql => sql.startsWith("update app.requests"));

describe("private booked change orchestration", () => {
  it("saves a private suggestion without reopening or publishing an evaluation", async () => {
    expect(await suggestChangesCommand("host").run(tx, { ...context, input: { changes: { durationMinutes: 45 } } })).toMatchObject({ suggestionId: "draft" });
    expect(lockHostRequest).toHaveBeenCalledWith(tx, context.actor, "request", { allowBooked: true });
    expect(latestProposalOf).toHaveBeenCalledWith(tx, "request", true);
    expect(writesRequest()).toBe(false);
    expect(publishEvaluation).not.toHaveBeenCalled();
  });
  it("discards a booked draft without reopening, rolling back or evaluating the meeting", async () => {
    expect(await dismissChangesCommand.run(tx, { ...context, input: { suggestionId: "draft" } })).toEqual({ dismissed: true });
    expect(writesRequest()).toBe(false);
    expect(dropChange).not.toHaveBeenCalled();
    expect(publishEvaluation).not.toHaveBeenCalled();
  });
  it("starts the checked change only on explicit sharing, at one new revision", async () => {
    const result = await shareChangesCommand.run(tx, { ...context, input: { suggestionId: "draft" } });
    expect(result).toEqual({ evaluationId: "evaluation", revision: 5 });
    expect(statements.filter(sql => sql.startsWith("update app.requests"))).toHaveLength(1);
    expect(publishEvaluation).toHaveBeenCalledWith(tx, expect.objectContaining({ audience: "host", requestId: "request", sharedChangeId: "draft", interval: { start: start.toISOString(), end: new Date(start.getTime() + 45 * 60_000).toISOString() } }));
  });
  for (const stale of ["revision", "proposal"] as const) {
    it(`refuses a stale ${stale} before changing shared state`, async () => {
      if (stale === "revision") pendingRevision = 3; else pendingVersion = 0;
      await expect(shareChangesCommand.run(tx, { ...context, input: { suggestionId: "draft" } })).rejects.toMatchObject({ category: "stale_revision" });
      expect(writesRequest()).toBe(false);
      expect(publishEvaluation).not.toHaveBeenCalled();
    });
  }
  it("refuses sharing after the original meeting starts, while allowing private discard", async () => {
    meetingStarted = true;
    await expect(shareChangesCommand.run(tx, { ...context, input: { suggestionId: "draft" } })).rejects.toMatchObject({ reason: "start_passed" });
    expect(writesRequest()).toBe(false);
    expect(await dismissChangesCommand.run(tx, { ...context, input: { suggestionId: "draft" } })).toEqual({ dismissed: true });
  });
  it("restores only an untouched legacy opening and preserves later guest revisions", async () => {
    vi.mocked(lockHostRequest).mockResolvedValue({ ...request, state: "negotiating", open: true } as unknown as Awaited<ReturnType<typeof lockHostRequest>>);
    legacyUntouched = true;
    await dismissChangesCommand.run(tx, { ...context, input: { suggestionId: "draft" } });
    expect(dropChange).toHaveBeenCalledWith(tx, "request", "withdrawn");
    vi.mocked(dropChange).mockClear();
    pendingRevision = 3;
    await dismissChangesCommand.run(tx, { ...context, input: { suggestionId: "draft" } });
    expect(dropChange).not.toHaveBeenCalled();
  });
});
