import { describe, expect, it, vi } from "vitest";
import { changeBookingCommand } from "./booking-cancellation";
import { changeAgreementCommand } from "./request-proposals";
import type { CommandContext } from "./commands";
import type { Transaction } from "./database";

const context: CommandContext<Record<string, never>> = {
  actor: { kind: "requester_request", id: "request" }, correlationId: "test",
  expectedRevision: 1, input: {}, resourceId: "request", retryKey: "test-retry",
};

describe("host-only meeting changes", () => {
  for (const command of [changeAgreementCommand, changeBookingCommand]) {
    it(`${command.operation} refuses a guest before any database access`, async () => {
      const query = vi.fn(() => { throw new Error("Unexpected database access"); });
      await expect(command.run(query as unknown as Transaction, context)).rejects.toMatchObject({ category: "forbidden" });
      expect(query).not.toHaveBeenCalled();
    });
  }
});
