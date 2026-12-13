import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Database, Transaction } from "./database";
import { readSentRequestDetails } from "./workspace-requests";
import { readBookingStatus, readStandingBookingStatus } from "./bookings";
import { cancelSentBookingCommand } from "./booking-cancellation";
import type { CommandContext } from "./commands";

vi.mock("./bookings", async (original) => ({
  ...await original<typeof import("./bookings")>(),
  readBookingStatus: vi.fn(), readStandingBookingStatus: vi.fn(),
}));
beforeEach(() => vi.clearAllMocks());
const context: CommandContext<Record<string, never>> = {
  actor: { kind: "host_account", id: "guest-account" }, resourceId: "request",
  expectedRevision: 2, input: {}, retryKey: "cancel-once", correlationId: "test",
};

describe("sent receipt authority", () => {
  it("does not read booking details when the account does not match", async () => {
    const query = vi.fn().mockResolvedValue([]);
    expect(await readSentRequestDetails(query as unknown as Database, "outsider", "request")).toBeNull();
    expect(readBookingStatus).not.toHaveBeenCalled();
    expect(readStandingBookingStatus).not.toHaveBeenCalled();
  });
  it("prefers the standing meeting over a replacement in progress", async () => {
    const query = Object.assign(vi.fn().mockResolvedValueOnce([{ state: "booking", revision: 8 }]).mockResolvedValue([]), { unsafe: (value: string) => value });
    const booking = { state: "confirmed", failure: null, receipt: { start: "2099-12-15T10:00:00Z" } } as Awaited<ReturnType<typeof readStandingBookingStatus>>;
    vi.mocked(readStandingBookingStatus).mockResolvedValueOnce(booking);
    expect(await readSentRequestDetails(query as unknown as Database, "guest-account", "request")).toMatchObject({ revision: 8, state: "booking", booking, canCancel: true });
    expect(readBookingStatus).not.toHaveBeenCalled();
  });
  it("never offers cancellation for a started meeting", async () => {
    const query = Object.assign(vi.fn().mockResolvedValueOnce([{ state: "booked", revision: 8 }]).mockResolvedValue([]), { unsafe: (value: string) => value });
    vi.mocked(readStandingBookingStatus).mockResolvedValueOnce({ state: "confirmed", failure: null, receipt: { start: "2000-01-01T00:00:00Z" } } as Awaited<ReturnType<typeof readStandingBookingStatus>>);
    expect(await readSentRequestDetails(query as unknown as Database, "guest-account", "request")).toMatchObject({ canCancel: false });
  });
});

describe("sent cancellation guards", () => {
  it("rejects a link actor on the account-only command without database access", async () => {
    const query = vi.fn();
    await expect(cancelSentBookingCommand().run(query as unknown as Transaction, { ...context, actor: { kind: "requester_request", id: "request" } })).rejects.toMatchObject({ category: "forbidden" });
    expect(query).not.toHaveBeenCalled();
  });
  it("refuses an unmatched account before touching the meeting", async () => {
    const query = vi.fn().mockResolvedValue([]);
    await expect(cancelSentBookingCommand().run(query as unknown as Transaction, context)).rejects.toMatchObject({ category: "forbidden" });
    expect(query).toHaveBeenCalledTimes(1);
  });
  it("refuses a stale revision before touching the calendar or confirmed booking", async () => {
    const query = vi.fn().mockResolvedValue([{ id: "request", host_account_id: "host", state: "booked", revision: 3 }]);
    await expect(cancelSentBookingCommand().run(query as unknown as Transaction, context)).rejects.toMatchObject({ category: "stale_revision" });
    expect(query).toHaveBeenCalledTimes(1);
  });
});
