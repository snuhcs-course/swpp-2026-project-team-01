import { enqueueHostNotice } from "../../lib/server/imessage-notices";
import { recordOutbound } from "../../lib/server/imessage-outbox";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { imessageHarness } from "./support/imessage";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agreeCommand, chooseCandidateCommand, evaluateCommand, readCurrentEvaluation } from "../../lib/server/request-proposals";
import { hostEvaluateCommand } from "../../lib/server/request-exceptions";
import { listHostRequests, readHostRequest } from "../../lib/server/host-requests";
import { readHostDashboard } from "../../lib/server/host-dashboard";
import { shareChangesCommand, suggestChangesCommand } from "../../lib/server/shared-changes";
import { asHost } from "./support/booking";
import { fakeGoogleConfig } from "./support/calendar-host";
import { testDatabase } from "./support/database";
import { type FakeGoogle, startFakeGoogle } from "./support/fake-google";
import { testNotices, testTokenKey } from "./support/requests";
import { asRequester, evaluationDeps, revisionOf, runEvaluation, seedSchedulingRequest } from "./support/scheduling";

const db = testDatabase();
let google: FakeGoogle;
let photon: FakePhoton;
const im = imessageHarness(db, () => photon);
beforeAll(async () => { google = await startFakeGoogle(); photon = await startFakePhoton(); });
afterAll(async () => { await google?.close(); await photon?.close(); await db.end(); });

async function selected() {
  const request = await seedSchedulingRequest(db, google);
  const evaluated = await asRequester(db, request.requestId, evaluateCommand, {});
  if (!evaluated.ok) throw new Error("Evaluation failed");
  await runEvaluation(db, evaluationDeps(db, google), evaluated.result.evaluationId);
  const view = await readCurrentEvaluation(db, request.requestId);
  const candidate = view?.candidates[0];
  if (!candidate || !view) throw new Error("No candidate");
  const chosen = await asRequester(db, request.requestId, chooseCandidateCommand, { candidateId: candidate.id, evaluationId: view.id }, { expectedRevision: await revisionOf(db, request.requestId) });
  if (!chosen.ok || chosen.result.outcome !== "proposed") throw new Error("Choice failed");
  return { ...request, version: chosen.result.version, candidate };
}

describe("receiving host submission boundary", () => {
  it("hides selected-but-unagreed intake and exposes it only after explicit agreement", async () => {
    const request = await selected();
    expect((await listHostRequests(db, request.hostAccountId)).map(row => row.requestId)).not.toContain(request.requestId);
    expect(await readHostRequest(db, request.hostAccountId, request.requestId)).toBeNull();
    expect(await asHost(db, request.hostAccountId, request.requestId, hostEvaluateCommand(), {}, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: false, error: { category: "forbidden" } });
    const dashboard = await readHostDashboard(db, { db, config: fakeGoogleConfig(google), tokenKeys: [testTokenKey] }, request.hostAccountId, { start: new Date(request.candidate.start), end: new Date(request.candidate.end) });
    expect(dashboard.events.some(event => event.received?.requestId === request.requestId)).toBe(false);
    // The guest can still read and finish the same request.
    expect((await readCurrentEvaluation(db, request.requestId))?.id).toBeTruthy();
    expect(await asRequester(db, request.requestId, agreeCommand(() => evaluationDeps(db, google), () => testNotices), { version: request.version }, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: true, result: { outcome: "agreed" } });
    expect((await listHostRequests(db, request.hostAccountId)).map(row => row.requestId)).toContain(request.requestId);
    expect(await readHostRequest(db, request.hostAccountId, request.requestId)).toMatchObject({ state: "awaiting_host_approval" });

    const suggestion = await asHost(db, request.hostAccountId, request.requestId, suggestChangesCommand("host"), { changes: { start: request.candidate.start } }, { expectedRevision: await revisionOf(db, request.requestId) });
    if (!suggestion.ok) throw new Error("Suggestion failed");
    expect(await asHost(db, request.hostAccountId, request.requestId, shareChangesCommand, { suggestionId: suggestion.result.suggestionId }, { expectedRevision: await revisionOf(db, request.requestId) })).toMatchObject({ ok: true });
    expect((await listHostRequests(db, request.hostAccountId)).map(row => row.requestId)).toContain(request.requestId);
    expect(await readHostRequest(db, request.hostAccountId, request.requestId)).toMatchObject({ state: "negotiating" });
  });
  it("suppresses new and already-frozen host notices for unfinished intake", async () => {
    const request = await selected();
    const linked = await im.link(request.hostAccountId);
    expect(await db.begin(tx => enqueueHostNotice(tx, request.requestId, { kind: "new_request" }))).toBe(false);
    const [binding] = await db<{ id: string; sender_hash: string }[]>`select id, sender_hash from app.imessage_bindings where host_account_id=${request.hostAccountId} and state='active'`;
    for (const kind of ["notice", "template"] as const) {
      const old = await db.begin(tx => recordOutbound(tx, {
        bindingId: binding!.id, hostAccountId: request.hostAccountId, requestId: request.requestId,
        dedupeKey: `${kind === "template" ? "template:" : ""}notice:new_request:${request.requestId}`, kind,
        ...(kind === "template" ? { channel: "whatsapp" as const, templateName: "fmat_request_received" } : {}),
        recipient: { address: linked.sender, spaceId: linked.sender }, recipientHash: binding!.sender_hash,
        tokenKey: testTokenKey, text: "Old request notice",
      }));
      const result = await im.send(old.id);
      expect(result.sent).toHaveLength(0);
      expect(await db`select state, failure_category from app.imessage_outbox where id=${old.id}`).toEqual([{ state: "suppressed", failure_category: "request_unsubmitted" }]);
    }

  });

});
