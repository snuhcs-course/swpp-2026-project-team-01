import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Transaction } from "./database";
import { requestRef } from "./imessage-commands";
import { activeBindingOfSender, lockActiveBindingOfSender } from "./imessage-links";
import { channelReplies } from "./channel-texts";
import { recordOutbound } from "./imessage-outbox";
import { processReceipt, type ImessageReceiptDependencies, type OpenedReceipt } from "./imessage-receipts";
import { parseTokenKey } from "./token-encryption";

vi.mock("./imessage-links", async (original) => ({
  ...await original<typeof import("./imessage-links")>(),
  activeBindingOfSender: vi.fn(),
  lockActiveBindingOfSender: vi.fn(),
  refusalSentRecently: vi.fn(async () => false),
}));
vi.mock("./imessage-outbox", async (original) => ({
  ...await original<typeof import("./imessage-outbox")>(),
  recordOutbound: vi.fn(),
}));

const key = parseTokenKey(Buffer.alloc(32, 7).toString("base64"));
const binding = {
  id: "host-binding", channel: "imessage" as const, host_account_id: "old-host", sender_hash: "sender-hash",
  sender_ciphertext: "sealed", sender_name_ciphertext: null, space_ciphertext: null, sealed_key_id: key.id, linked_at: new Date(),
};
const receipt: OpenedReceipt = {
  id: "name-receipt", messageId: "name-message", channel: "imessage", senderHash: "sender-hash", spaceHash: "space-hash",
  spaceType: "dm", contentType: "text", text: "조유진", sender: "+15550000001", spaceId: "direct-chat",
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(activeBindingOfSender).mockResolvedValue(binding);
  vi.mocked(lockActiveBindingOfSender).mockResolvedValue(binding);
});

describe("a linked guest with an old host binding", () => {
  it.each([
    { label: "suspended host", account: { status: "suspended", auth_user_id: "auth-user" } },
    { label: "host without a Google identity", account: { status: "active", auth_user_id: null } },
    { label: "missing host account", account: null },
  ])("keeps the name reply in the guest route for a $label", async ({ account }) => {
    const tx = vi.fn(async (parts: TemplateStringsArray) => {
      const sql = parts.join("?");
      if (sql.includes("from app.requester_imessage_bindings b")) return [{ id: "guest-binding", request_id: "guest-request", state: "active", link_id: "guest-link", channel: "imessage", host_name: "Ada" }];
      if (sql.includes("select a.status")) return account ? [account] : [];
      return [];
    }) as unknown as Transaction;
    const deps = { tokenKey: key, tokenKeys: [key] } as unknown as ImessageReceiptDependencies;
    // A null processor stops at the chosen route without starting a model turn.
    expect(await processReceipt(tx, deps, receipt, null)).toBe("ignored");
    expect(lockActiveBindingOfSender).not.toHaveBeenCalled();
    expect(recordOutbound).not.toHaveBeenCalled();
  });

  it("does not use an account-bound sent request to bypass a suspended host", async () => {
    const tx = vi.fn(async (parts: TemplateStringsArray) => {
      const sql = parts.join("?");
      if (sql.includes("from app.requester_imessage_bindings b")) return [{ id: "guest-binding", request_id: "guest-request", state: "active", link_id: null, channel: "imessage", host_name: "Ada" }];
      if (sql.includes("select a.status")) return [{ status: "suspended", auth_user_id: "auth-user" }];
      return [];
    }) as unknown as Transaction;
    const deps = { tokenKey: key, tokenKeys: [key] } as unknown as ImessageReceiptDependencies;
    expect(await processReceipt(tx, deps, receipt, null)).toBe("unlinked_reply");
    expect(recordOutbound).toHaveBeenCalledWith(tx, expect.objectContaining({ kind: "unlinked_sender" }));
  });

  it("offers only the guest requests when several remain and the host is suspended", async () => {
    const guests = [
      { id: "first-binding", request_id: "7b0e0a7e-0d5f-4b7e-9d0f-3c1b2a4d5e6f", state: "active", link_id: "first-link", channel: "imessage", host_name: "Ada" },
      { id: "second-binding", request_id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f", state: "active", link_id: "second-link", channel: "imessage", host_name: "Grace" },
    ];
    const tx = vi.fn(async (parts: TemplateStringsArray) => {
      const sql = parts.join("?");
      if (sql.includes("from app.requester_imessage_bindings b")) return guests;
      if (sql.includes("select a.status")) return [{ status: "suspended", auth_user_id: "auth-user" }];
      return [];
    }) as unknown as Transaction;
    const deps = { tokenKey: key, tokenKeys: [key] } as unknown as ImessageReceiptDependencies;
    expect(await processReceipt(tx, deps, receipt, null)).toBe("replied");
    expect(recordOutbound).toHaveBeenCalledWith(tx, expect.objectContaining({
      kind: "command",
      text: channelReplies("ko").picker(guests.map(guest => ({ name: guest.host_name, ref: requestRef(guest.request_id) })), false),
    }));
  });

  it("keeps an eligible account holder in the account conversation", async () => {
    const tx = vi.fn(async (parts: TemplateStringsArray) => {
      const sql = parts.join("?");
      if (sql.includes("from app.requester_imessage_bindings b")) return [{ id: "guest-binding", request_id: "guest-request", state: "active", link_id: "guest-link", channel: "imessage", host_name: "Ada" }];
      if (sql.includes("select a.status")) return [{ status: "active", auth_user_id: "auth-user" }];
      return [];
    }) as unknown as Transaction;
    const deps = { tokenKey: key, tokenKeys: [key] } as unknown as ImessageReceiptDependencies;
    expect(await processReceipt(tx, deps, receipt, null)).toBe("ignored");
    expect(lockActiveBindingOfSender).toHaveBeenCalledWith(tx, receipt.senderHash);
    expect(recordOutbound).not.toHaveBeenCalled();
  });
});
