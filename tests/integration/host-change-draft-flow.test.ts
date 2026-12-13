import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { approveCommand } from "../../lib/server/bookings";
import { cancelBookingCommand, changeBookingCommand } from "../../lib/server/booking-cancellation";
import { readHostRequest } from "../../lib/server/host-requests";
import { agreeCommand, readCurrentProposal } from "../../lib/server/request-proposals";
import { dismissChangesCommand, shareChangesCommand, suggestChangesCommand } from "../../lib/server/shared-changes";
import { agreedRequest, asHost, bookingDeps, bookingOf, runBooking } from "./support/booking";
import { testDatabase } from "./support/database";
import { type FakeGoogle, startFakeGoogle } from "./support/fake-google";
import { testNotices } from "./support/requests";
import { asRequester, evaluationDeps, revisionOf, runEvaluation } from "./support/scheduling";

const db = testDatabase();
let google: FakeGoogle;
beforeAll(async () => { google = await startFakeGoogle(); });
afterAll(async () => { await google?.close(); await db.end(); });
async function booked() {
  const request = await agreedRequest(db, google);
  const approval = await asHost(db, request.hostAccountId, request.requestId, approveCommand, { version: 1 }, { expectedRevision: await revisionOf(db, request.requestId) });
  if (!approval.ok) throw new Error("Approval failed");
  expect(await runBooking(db, bookingDeps(db, google), approval.result.bookingId)).toBe("completed");
  return { ...request, bookingId: approval.result.bookingId };
}
type Meeting = Awaited<ReturnType<typeof booked>>;
async function draft(request: Meeting) {
  const result = await asHost(db, request.hostAccountId, request.requestId, suggestChangesCommand("host"), { changes: { durationMinutes: 45 } }, { expectedRevision: await revisionOf(db, request.requestId) });
  if (!result.ok) throw new Error(`Draft failed: ${result.error.category}`);
  return result.result.suggestionId;
}
async function discard(request: Meeting, suggestionId: string) {
  return asHost(db, request.hostAccountId, request.requestId, dismissChangesCommand, { suggestionId }, { expectedRevision: await revisionOf(db, request.requestId) });
}
async function requestSnapshot(request: Meeting) {
  const [row] = await db`select state, revision, details, closed_at, expires_at from app.requests where id=${request.requestId}`;
  return row;
}

describe("host change draft lifecycle", () => {
  it("saving and discarding are private and return to the original booking receipt", async () => {
    const request = await booked();
    const before = await requestSnapshot(request);
    const event = structuredClone(google.createdEvents(request.calendarId));
    const notices = await db`select id from app.email_deliveries where request_id=${request.requestId}`;
    const suggestionId = await draft(request);
    expect(await requestSnapshot(request)).toEqual(before);
    expect((await readHostRequest(db, request.hostAccountId, request.requestId))?.suggestion?.state).toBe("pending");
    expect(await discard(request, suggestionId)).toMatchObject({ ok: true });
    const view = (await readHostRequest(db, request.hostAccountId, request.requestId))!;
    expect(view.state).toBe("booked");
    expect(view.suggestion?.state).not.toBe("pending");
    expect(await requestSnapshot(request)).toEqual(before);
    expect(google.createdEvents(request.calendarId)).toEqual(event);
    expect(await db`select id from app.email_deliveries where request_id=${request.requestId}`).toEqual(notices);
    expect((await bookingOf(db, request.bookingId)).state).toBe("confirmed");
  });

  it("retires a private draft if the guest cancels the original meeting", async () => {
    const request = await booked();
    const suggestionId = await draft(request);
    expect(await asRequester(db, request.requestId, cancelBookingCommand(() => testNotices), {}, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: true, result: { state: "cancelled" } });
    expect(await db`select state from app.shared_change_drafts where id=${suggestionId}`).toEqual([{ state: "superseded" }]);
    const view = await readHostRequest(db, request.hostAccountId, request.requestId);
    expect(view).toMatchObject({ state: "cancelled", suggestion: null });
  });

  it("sharing reopens once and the usual agreement/approval patches the original event", async () => {
    const request = await booked();
    const before = await revisionOf(db, request.requestId);
    const suggestionId = await draft(request);
    const shared = await asHost(db, request.hostAccountId, request.requestId, shareChangesCommand, { suggestionId }, { expectedRevision: before });
    expect(shared).toMatchObject({ ok: true, result: { revision: before + 1 } });
    if (!shared.ok) throw new Error("Share failed");
    expect(await requestSnapshot(request)).toMatchObject({ state: "negotiating", closed_at: null, revision: before + 1 });
    expect((await bookingOf(db, request.bookingId)).state).toBe("confirmed");
    await runEvaluation(db, evaluationDeps(db, google), shared.result.evaluationId);
    const proposal = await readCurrentProposal(db, request.requestId);
    expect(proposal!.proposal.durationMinutes).toBe(45);
    expect(await asRequester(db, request.requestId, agreeCommand(() => evaluationDeps(db, google), () => testNotices), { version: proposal!.proposal.version }, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: true });
    const approved = await asHost(db, request.hostAccountId, request.requestId, approveCommand, { version: proposal!.proposal.version }, { expectedRevision: await revisionOf(db, request.requestId) });
    if (!approved.ok) throw new Error("Changed approval failed");
    expect(await runBooking(db, bookingDeps(db, google), approved.result.bookingId)).toBe("completed");
    expect((await bookingOf(db, approved.result.bookingId)).event_id).toBe((await bookingOf(db, request.bookingId)).event_id);
    expect(google.createdEvents(request.calendarId)).toHaveLength(1);
  });

  it("refuses a stale draft and a started original meeting before sharing", async () => {
    const request = await booked();
    const suggestionId = await draft(request);
    await db`update app.requests set revision=revision+1 where id=${request.requestId}`;
    expect(await asHost(db, request.hostAccountId, request.requestId, shareChangesCommand, { suggestionId }, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: false, error: { category: "stale_revision" } });
    expect((await requestSnapshot(request)).state).toBe("booked");
    const fresh = await draft(request);
    await db`update app.bookings set start_at=now()-interval '1 minute', reserved_start=now()-interval '1 minute' where id=${request.bookingId}`;
    expect(await asHost(db, request.hostAccountId, request.requestId, shareChangesCommand, { suggestionId: fresh }, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: false, error: { reason: "start_passed" } });
    expect((await requestSnapshot(request)).state).toBe("booked");
    expect(await discard(request, fresh)).toMatchObject({ ok: true });
  });

  it("restores an untouched legacy host opening, but preserves intervening edits", async () => {
    for (const edited of [false, true]) {
      const request = await booked();
      expect(await asHost(db, request.hostAccountId, request.requestId, changeBookingCommand, {}, { expectedRevision: await revisionOf(db, request.requestId), retryKey: randomUUID() })).toMatchObject({ ok: true });
      const suggestionId = await draft(request);
      if (edited) await db`update app.requests set revision=revision+1, details=details || '{"purpose":"Updated by guest"}'::jsonb where id=${request.requestId}`;
      expect(await discard(request, suggestionId)).toMatchObject({ ok: true });
      const snapshot = await requestSnapshot(request);
      expect(snapshot.state).toBe(edited ? "negotiating" : "booked");
      if (edited) expect(snapshot.details.purpose).toBe("Updated by guest");
      expect((await bookingOf(db, request.bookingId)).state).toBe("confirmed");
      expect(google.createdEvents(request.calendarId)).toHaveLength(1);
    }
  });
});
