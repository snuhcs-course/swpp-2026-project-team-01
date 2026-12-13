import { z } from "zod";
import { assertRevision, CommandError, type CommandDefinition } from "./commands";
import { pendingHostBookingChange } from "./host-booking-change";
import { lockAccountRequesterRequest } from "./request-guard";
import { agreeLockedRequest, type AgreeResult } from "./request-proposals";
import { dropChange } from "./request-lifecycle";

const input = z.object({ version: z.number().int().min(1) }).strict();
export function sentChangeDecisionCommand(accept: boolean): CommandDefinition<z.infer<typeof input>, AgreeResult | { state: "booked"; revision: number }> {
  return {
    input, operation: accept ? "request.agree" : "request.withdraw",
    async run(tx, context) {
      if (context.actor.kind !== "host_account") throw new CommandError("forbidden");
      const request = await lockAccountRequesterRequest(tx, context.resourceId, context.actor.id);
      assertRevision(request.revision, context.expectedRevision);
      const pending = await pendingHostBookingChange(tx, request.id);
      if (pending?.phase !== "awaiting_guest" || pending.proposalVersion !== context.input.version) {
        throw new CommandError("stale_revision", { reason: "proposal_superseded" });
      }
      if (accept) return agreeLockedRequest(tx, { ...context, actor: { kind: "requester_request", id: request.id } }, request);
      await dropChange(tx, request.id, "withdrawn");
      return { state: "booked", revision: request.revision + 1 };
    },
  };
}
