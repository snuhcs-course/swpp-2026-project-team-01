import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { changeAgreementCommand } from "../../lib/server/request-proposals";
import { changeBookingCommand } from "../../lib/server/booking-cancellation";
import { agreedRequest } from "./support/booking";
import { testDatabase } from "./support/database";
import { type FakeGoogle, startFakeGoogle } from "./support/fake-google";
import { asRequester, revisionOf } from "./support/scheduling";

const db = testDatabase();
let google: FakeGoogle;
beforeAll(async () => { google = await startFakeGoogle(); });
afterAll(async () => { await google?.close(); await db.end(); });

describe("guest reopening is refused", () => {
  for (const command of [changeAgreementCommand, changeBookingCommand]) {
    it(`${command.operation} leaves the agreed request and agreement intact`, async () => {
      const request = await agreedRequest(db, google);
      const revision = await revisionOf(db, request.requestId);
      const before = await db`select * from app.requests where id = ${request.requestId}`;
      const outcome = await asRequester(db, request.requestId, command, {}, { expectedRevision: revision });
      expect(outcome).toMatchObject({ ok: false, error: { category: "forbidden" } });
      expect(await db`select * from app.requests where id = ${request.requestId}`).toEqual(before);
      expect(await db`select 1 from app.agreements a join app.proposals p on p.id = a.proposal_id where p.request_id = ${request.requestId}`).toHaveLength(1);
    });
  }
});
