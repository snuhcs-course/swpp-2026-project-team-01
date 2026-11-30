import { describe, expect, it } from "vitest";
import { TurnNotEndedError as EmailTurnNotEnded } from "./email-replies";
import { TurnNotEndedError as ChatTurnNotEnded } from "./imessage-outbox";
import { JobDeferredError } from "./jobs";

describe("a reply waiting for its turn (#583)", () => {
  it("is a deferral under turn_not_ended, not a failure, for chat and email replies", () => {
    for (const error of [new ChatTurnNotEnded(), new EmailTurnNotEnded()]) {
      expect(error).toBeInstanceOf(JobDeferredError);
      expect(error.category).toBe("turn_not_ended");
      expect(error.name).toBe("TurnNotEndedError");
    }
  });
});
