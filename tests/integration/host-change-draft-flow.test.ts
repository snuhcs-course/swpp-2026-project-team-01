import { pendingHostBookingChange } from "../../lib/server/host-booking-change";
import { evaluateCommand } from "../../lib/server/request-proposals";
import { withdrawRequestCommand } from "../../lib/server/request-lifecycle";
import { sentChangeDecisionCommand } from "../../lib/server/sent-change-decisions";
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

  it("sharing reopens once and guest acceptance patches the original event without another host approval", async () => {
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
    expect((await readHostRequest(db, request.hostAccountId, request.requestId))?.waitingForGuestChange).toBe(true);
    expect(await draft(request).then(() => "unexpected", () => "blocked")).toBe("blocked");
    expect(await asRequester(db, request.requestId, evaluateCommand, {})).toMatchObject({ ok: false, error: { reason: "awaiting_guest_change_decision" } });
    const command = agreeCommand(() => evaluationDeps(db, google), () => testNotices);
    const options = { expectedRevision: await revisionOf(db, request.requestId), retryKey: randomUUID() };
    const accepted = await asRequester(db, request.requestId, command, { version: proposal!.proposal.version }, options);
    expect(accepted).toMatchObject({ ok: true, result: { outcome: "agreed", state: "booking" } });
    if (!accepted.ok || accepted.result.outcome !== "agreed" || !accepted.result.bookingId) throw new Error("Changed acceptance failed");
    const repeated = await asRequester(db, request.requestId, command, { version: proposal!.proposal.version }, options);
    expect(repeated).toMatchObject({ ok: true, replayed: true, result: { bookingId: accepted.result.bookingId } });
    expect(await db`select id from app.bookings where request_id=${request.requestId} and replaces_booking_id=${request.bookingId}`).toHaveLength(1);
    expect(await runBooking(db, bookingDeps(db, google), accepted.result.bookingId)).toBe("completed");
    expect((await bookingOf(db, accepted.result.bookingId)).event_id).toBe((await bookingOf(db, request.bookingId)).event_id);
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

describe("guest decline and account authority", () => {
  it("keeps the original event on decline and does not let old shared proposals block the next change", async () => {
    const request = await booked();
    const id = await draft(request);
    const shared = await asHost(db, request.hostAccountId, request.requestId, shareChangesCommand, { suggestionId: id }, { expectedRevision: await revisionOf(db, request.requestId) });
    if (!shared.ok) throw new Error("Share failed");
    await runEvaluation(db, evaluationDeps(db, google), shared.result.evaluationId);
    expect(await asRequester(db, request.requestId, withdrawRequestCommand, {}, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: true, result: { state: "booked" } });
    expect((await bookingOf(db, request.bookingId)).state).toBe("confirmed");
    expect(google.createdEvents(request.calendarId)).toHaveLength(1);
    expect(await pendingHostBookingChange(db, request.requestId)).toBeNull();
    const again = await draft(request);
    expect(await asHost(db, request.hostAccountId, request.requestId, shareChangesCommand, { suggestionId: again }, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: true });
  });
  it("lets only the matched guest decide after private-link expiry", async () => {
    const request = await booked();
    const guest = await agreedRequest(db, google);
    await db`insert into app.requester_host_profiles (request_id, host_account_id) values (${request.requestId}, ${guest.hostAccountId})`;
    const id = await draft(request);
    const shared = await asHost(db, request.hostAccountId, request.requestId, shareChangesCommand, { suggestionId: id }, { expectedRevision: await revisionOf(db, request.requestId) });
    if (!shared.ok) throw new Error("Share failed");
    await runEvaluation(db, evaluationDeps(db, google), shared.result.evaluationId);
    const proposal = await readCurrentProposal(db, request.requestId);
    await db`update app.booking_links set expires_at=now()-interval '1 hour' where request_id=${request.requestId}`;
    expect(await asHost(db, request.hostAccountId, request.requestId, sentChangeDecisionCommand(false), { version: proposal!.proposal.version }, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: false, error: { category: "forbidden" } });
    const outcome = await asHost(db, guest.hostAccountId, request.requestId, sentChangeDecisionCommand(false), { version: proposal!.proposal.version }, { expectedRevision: await revisionOf(db, request.requestId) });
    expect(outcome).toMatchObject({ ok: true, result: { state: "booked" } });
    expect((await bookingOf(db, request.bookingId)).state).toBe("confirmed");
  });
});
