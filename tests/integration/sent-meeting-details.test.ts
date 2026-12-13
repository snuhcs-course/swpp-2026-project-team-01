import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approveCommand } from "../../lib/server/bookings";
import { cancelSentBookingCommand, changeBookingCommand } from "../../lib/server/booking-cancellation";
import { readSentRequestDetails } from "../../lib/server/workspace-requests";
import { agreedRequest, asHost, bookingDeps, bookingOf, runBooking } from "./support/booking";
import { testDatabase } from "./support/database";
import { type FakeGoogle, startFakeGoogle } from "./support/fake-google";
import { testNotices } from "./support/requests";
import { revisionOf } from "./support/scheduling";

const db = testDatabase();
let google: FakeGoogle;
beforeAll(async () => { google = await startFakeGoogle(); });
afterAll(async () => { await google?.close(); await db.end(); });

async function meeting() {
  const request = await agreedRequest(db, google);
  const approved = await asHost(db, request.hostAccountId, request.requestId, approveCommand, { version: 1 }, { expectedRevision: await revisionOf(db, request.requestId) });
  if (!approved.ok) throw new Error("Approval failed");
  expect(await runBooking(db, bookingDeps(db, google), approved.result.bookingId)).toBe("completed");
  const [guest] = await db<{ id: string }[]>`insert into app.host_accounts default values returning id`;
  await db`insert into app.requester_host_profiles (request_id, host_account_id) values (${request.requestId}, ${guest!.id})`;
  return { ...request, bookingId: approved.result.bookingId, guestId: guest!.id };
}

describe("account-authorized sent meeting details", () => {
  it("allows receipt and requester cancellation after the private link expires, with retry safety", async () => {
    const request = await meeting();
    await db`update app.booking_links set expires_at = now() - interval '1 minute' where request_id = ${request.requestId}`;
    const view = await readSentRequestDetails(db, request.guestId, request.requestId);
    expect(view).toMatchObject({ state: "booked", canCancel: true, booking: { state: "confirmed", receipt: { calendarUrl: null } } });
    expect(view!.booking!.receipt!.start).toBe(new Date(request.start).toISOString());
    expect(await readSentRequestDetails(db, request.hostAccountId, request.requestId)).toBeNull();
    expect(await readSentRequestDetails(db, randomUUID(), request.requestId)).toBeNull();

    const options = { expectedRevision: view!.revision, retryKey: randomUUID() };
    const command = cancelSentBookingCommand(() => testNotices);
    const first = await asHost(db, request.guestId, request.requestId, command, {}, options);
    expect(first).toMatchObject({ ok: true, result: { state: "cancelled" } });
    expect(await asHost(db, request.guestId, request.requestId, command, {}, options)).toMatchObject({ ok: true, replayed: true });
    expect(await bookingOf(db, request.bookingId)).toMatchObject({ state: "cancelled", failure_category: "requester_cancelled" });
    expect(await db`select id from app.jobs where kind = 'booking_cancel' and payload->>'bookingId' = ${request.bookingId}`).toHaveLength(1);
    expect(await readSentRequestDetails(db, request.guestId, request.requestId)).toMatchObject({ state: "cancelled", canCancel: false });
  });

  it("preserves the standing receipt during a host-initiated change", async () => {
    const request = await meeting();
    const changed = await asHost(db, request.hostAccountId, request.requestId, changeBookingCommand, {}, { expectedRevision: await revisionOf(db, request.requestId) });
    expect(changed.ok).toBe(true);
    expect(await readSentRequestDetails(db, request.guestId, request.requestId)).toMatchObject({ state: "negotiating", canCancel: true, booking: { state: "confirmed", receipt: { start: new Date(request.start).toISOString(), calendarUrl: null } } });
    expect(await asHost(db, request.hostAccountId, request.requestId, cancelSentBookingCommand(() => testNotices), {}, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: false, error: { category: "forbidden" } });
    expect((await bookingOf(db, request.bookingId)).state).toBe("confirmed");
  });
});
