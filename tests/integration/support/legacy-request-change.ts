import { changeBookingCommand, type ChangeBookingResult } from "../../../lib/server/booking-cancellation";
import { type CommandDefinition, assertRevision } from "../../../lib/server/commands";
import { captureChangeBaseline } from "../../../lib/server/request-change-baseline";
import { changeAgreementCommand, type ChangeAgreementResult } from "../../../lib/server/request-proposals";

// Fixture for already-open changes created before host-only reopening.
export const legacyChangeAgreement: CommandDefinition<Record<string, never>, ChangeAgreementResult> = {
  ...changeAgreementCommand,
  async run(tx, context) {
    const [request] = await tx<{ revision: number }[]>`select revision from app.requests where id = ${context.resourceId} for update`;
    assertRevision(request!.revision, context.expectedRevision);
    const restore = await captureChangeBaseline(tx, context.resourceId, "awaiting_host_approval");
    await tx`update app.requests set state = 'negotiating', revision = revision + 1, updated_at = now() where id = ${context.resourceId}`;
    return { revision: request!.revision + 1, state: "negotiating", ...(restore ? { restore } : {}) };
  },
};

export const legacyChangeBooking: CommandDefinition<Record<string, never>, ChangeBookingResult> = {
  ...changeBookingCommand,
  async run(tx, context) {
    const restore = await captureChangeBaseline(tx, context.resourceId, "booked");
    const [request] = await tx<{ revision: number; expires_at: Date }[]>`
      update app.requests set state = 'negotiating', closed_at = null, revision = revision + 1,
        expires_at = now() + interval '1 day', updated_at = now()
      where id = ${context.resourceId} returning revision, expires_at`;
    return { revision: request!.revision, expiresAt: request!.expires_at.toISOString(), state: "negotiating", ...(restore ? { restore } : {}) };
  },
};
