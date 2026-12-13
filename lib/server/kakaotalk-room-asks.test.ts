import { describe, expect, it } from "vitest";
import type { Transaction } from "./database";
import { askForConfirmation, ASK_MINUTES, type RoomAsk, takeConfirmation } from "./kakaotalk-groups";
import { parseTokenKey } from "./token-encryption";

// The confirmation an irreversible room action in words needs
// (group-room-actions-in-words design 2): the same member must have been asked
// for the same action, for the same meeting, in an earlier call and within
// ASK_MINUTES. The table is a small in-memory stand-in that answers the four
// statements the ask functions run; the SQL itself runs in
// tests/integration/group-chat-room-actions.test.ts.

const key = parseTokenKey(Buffer.alloc(32, 7).toString("base64"));
const GROUP = "00000000-0000-4000-8000-000000000001";
const MEETING = "00000000-0000-4000-8000-0000000000aa";
const ANNA = "a".repeat(64);
const BEN = "b".repeat(64);

type Stored = { id: string; groupId: string; receiptId: string; text: string; keyId: string; ageMinutes: number };

function fakeTransaction() {
  const rows: Stored[] = [];
  const run = (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.join("?").replace(/\s+/g, " ").trim();
    if (text.startsWith("delete from")) {
      const [groupId, receiptId] = values as string[];
      for (const row of rows.filter((candidate) => candidate.groupId === groupId && candidate.receiptId === receiptId)) rows.splice(rows.indexOf(row), 1);
      return Promise.resolve([]);
    }
    if (text.startsWith("insert into")) {
      const [id, groupId, receiptId, ciphertext, keyId] = values as string[];
      rows.push({ ageMinutes: 0, groupId: groupId!, id: id!, keyId: keyId!, receiptId: receiptId!, text: ciphertext! });
      return Promise.resolve([]);
    }
    if (text.startsWith("select")) {
      const [groupId, receiptId, minutes] = values as [string, string, number];
      const row = rows.find((candidate) => candidate.groupId === groupId && candidate.receiptId === receiptId && candidate.ageMinutes <= minutes);
      return Promise.resolve(row ? [{ id: row.id, sealed_key_id: row.keyId, text_ciphertext: row.text }] : []);
    }
    const [ciphertext, keyId, id] = values as string[];
    const row = rows.find((candidate) => candidate.id === id)!;
    row.text = ciphertext!;
    row.keyId = keyId!;
    return Promise.resolve([]);
  };
  return { rows, tx: run as unknown as Transaction };
}

const ask = (overrides: Partial<RoomAsk> = {}): RoomAsk => ({ action: "book:2", groupMeetingId: MEETING, receiptId: "receipt-1", userHash: ANNA, ...overrides });
const take = (tx: Transaction, wanted: RoomAsk, callId = "call-2") => takeConfirmation(tx, key, [key], GROUP, wanted, callId);

describe("the confirmation of an irreversible room action", () => {
  it("is taken by the same member, for the same action and meeting, in a later call", async () => {
    const { tx } = fakeTransaction();
    await askForConfirmation(tx, key, GROUP, ask());
    expect(await take(tx, ask({ receiptId: "receipt-2" }))).toBe("taken");
  });

  it("is never taken inside the call that asked, however the model calls the tool", async () => {
    const { tx } = fakeTransaction();
    await askForConfirmation(tx, key, GROUP, ask());
    expect(await take(tx, ask())).toBe("none");
  });

  it("is never taken by another member, for another option, another action or another meeting", async () => {
    const { tx } = fakeTransaction();
    await askForConfirmation(tx, key, GROUP, ask());
    expect(await take(tx, ask({ receiptId: "receipt-2", userHash: BEN }))).toBe("none");
    expect(await take(tx, ask({ action: "book:3", receiptId: "receipt-2" }))).toBe("none");
    expect(await take(tx, ask({ action: "cancel", receiptId: "receipt-2" }))).toBe("none");
    expect(await take(tx, ask({ groupMeetingId: "00000000-0000-4000-8000-0000000000bb", receiptId: "receipt-2" }))).toBe("none");
    // Still there for the member who was asked.
    expect(await take(tx, ask({ receiptId: "receipt-2" }))).toBe("taken");
  });

  it("is not taken after the window", async () => {
    const { rows, tx } = fakeTransaction();
    await askForConfirmation(tx, key, GROUP, ask());
    rows[0]!.ageMinutes = ASK_MINUTES + 1;
    expect(await take(tx, ask({ receiptId: "receipt-2" }))).toBe("none");
  });

  it("is used once: a replay of the same tool call finds it done, any other call finds nothing", async () => {
    const { tx } = fakeTransaction();
    await askForConfirmation(tx, key, GROUP, ask());
    expect(await take(tx, ask({ receiptId: "receipt-2" }), "call-2")).toBe("taken");
    expect(await take(tx, ask({ receiptId: "receipt-2" }), "call-2")).toBe("replayed");
    expect(await take(tx, ask({ receiptId: "receipt-3" }), "call-3")).toBe("none");
  });

  it("is replaced by the member's next ask of the same action, which can then be confirmed again", async () => {
    const { rows, tx } = fakeTransaction();
    await askForConfirmation(tx, key, GROUP, ask());
    expect(await take(tx, ask({ receiptId: "receipt-2" }), "call-2")).toBe("taken");
    await askForConfirmation(tx, key, GROUP, ask({ receiptId: "receipt-3" }));
    expect(rows).toHaveLength(1);
    expect(await take(tx, ask({ receiptId: "receipt-4" }), "call-4")).toBe("taken");
  });

  it("keeps no message text, only the hash, the action and the receipts, sealed", async () => {
    const { rows, tx } = fakeTransaction();
    await askForConfirmation(tx, key, GROUP, ask());
    expect(rows[0]!.text).not.toContain(ANNA);
    expect(rows[0]!.text).not.toContain("book");
  });
});
