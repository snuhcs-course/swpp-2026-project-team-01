import { beforeEach, describe, expect, it, vi } from "vitest";
import { acceptHostMessage } from "./conversations";
import { recordOutbound } from "./imessage-outbox";
import { executeCommand } from "./imessage-commands";
import { channelProcessor } from "./imessage-receipts";
import { HOST_LANGUAGE_QUESTION } from "./host-onboarding-language";

vi.mock("./conversations", async original => ({ ...await original<typeof import("./conversations")>(), acceptHostMessage: vi.fn() }));
vi.mock("./imessage-outbox", async original => ({ ...await original<typeof import("./imessage-outbox")>(), recordOutbound: vi.fn() }));
vi.mock("./imessage-commands", async original => ({ ...await original<typeof import("./imessage-commands")>(), executeCommand: vi.fn() }));

beforeEach(() => vi.clearAllMocks());

function fixture(text: string) {
  const tx = vi.fn(async () => []) as unknown as Parameters<typeof channelProcessor>[0];
  const db = vi.fn(async () => [{ id: "input" }]);
  const conversation = { db };
  const deps = { db, conversation, origin: "http://localhost:3000", setup: { calendar: {} }, tokenKey: { id: "key", key: Buffer.alloc(32) } } as unknown as Parameters<typeof channelProcessor>[1];
  const message = {
    text, hostAccountId: "host", authUserId: "user", bindingId: "binding", recipient: { address: "sender", spaceId: "room" },
    receipt: { id: "receipt", channel: "kakaotalk", senderHash: "hash", contentType: "text" },
  } as Parameters<typeof channelProcessor>[2];
  return { tx, deps, message, conversation };
}

describe("host language entry routing", () => {
  it("asks only for language before setup, without accepting a model input", async () => {
    const f = fixture("setup");
    expect(await channelProcessor(f.tx, f.deps, f.message)).toBe("replied");
    expect(acceptHostMessage).not.toHaveBeenCalled();
    expect(executeCommand).not.toHaveBeenCalled();
    expect(recordOutbound).toHaveBeenCalledWith(f.tx, expect.objectContaining({ text: HOST_LANGUAGE_QUESTION, dedupeKey: "receipt:receipt" }));
  });
  it("accepts a recognized choice, queues the calendar step, and suppresses a duplicate model reply", async () => {
    const f = fixture("Korean");
    expect(await channelProcessor(f.tx, f.deps, f.message)).toBe("forwarded");
    expect(acceptHostMessage).toHaveBeenCalledWith(f.conversation, "user", { clientInputId: "receipt", message: "[KakaoTalk] Korean" });
    expect(recordOutbound).toHaveBeenCalledWith(f.tx, expect.objectContaining({ kind: "command", dedupeKey: "onboarding-calendar:binding", text: expect.stringContaining("1/4") }));
    expect(recordOutbound).toHaveBeenCalledWith(f.tx, expect.objectContaining({ inputId: "input", kind: "turn", suppressedAs: "language_choice" }));
  });
  it("allows STOP before language choice", async () => {
    const f = fixture("stop");
    vi.mocked(executeCommand).mockResolvedValueOnce("command");
    expect(await channelProcessor(f.tx, f.deps, f.message)).toBe("command");
    expect(executeCommand).toHaveBeenCalledOnce();
    expect(f.tx).not.toHaveBeenCalled();
    expect(acceptHostMessage).not.toHaveBeenCalled();
  });
});
