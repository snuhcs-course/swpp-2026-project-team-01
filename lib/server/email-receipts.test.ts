import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReceivedMessage } from "./agentmail";

// The email_receipt job's delegation routing (host-email-cc task 3.1, design
// 1), with the meeting module, the guest conversation and the reply record
// stood in for, and a database that answers by query: the switch off leaves
// today's outcomes; a host's authenticated new thread starts a meeting; a
// reply in a delegated thread goes to the meeting and is never forwarded into
// a request, even where a request binding exists.

const meetings = vi.hoisted(() => ({
  findDelegatingHost: vi.fn(),
  meetingMessage: vi.fn(),
  meetingOfThread: vi.fn(),
  startDelegation: vi.fn(),
}));
const guest = vi.hoisted(() => ({ acceptGuestMessage: vi.fn() }));
const replies = vi.hoisted(() => ({ recordReply: vi.fn() }));

vi.mock("./email-meetings", async (original) => ({ ...(await original<typeof import("./email-meetings")>()), ...meetings }));
vi.mock("./guest-conversations", async (original) => ({ ...(await original<typeof import("./guest-conversations")>()), ...guest }));
vi.mock("./email-replies", async (original) => ({ ...(await original<typeof import("./email-replies")>()), ...replies }));

const { processReceivedMessage } = await import("./email-receipts");

type Rows = Record<string, unknown>[];

// A database stand-in: each query returns the rows of the first matcher its
// text contains, else none.
function fakeDb(answers: readonly (readonly [string, Rows])[] = []) {
  const query = (strings: TemplateStringsArray) => {
    const text = strings.join("?");
    return Promise.resolve(answers.find(([match]) => text.includes(match))?.[1] ?? []);
  };
  return Object.assign(query, { begin: (operation: (tx: unknown) => unknown) => Promise.resolve(operation(query)) });
}

const INBOX = "findmeatime@agentmail.test";
const HOST = "ada@example.test";
const receipt = { id: "11111111-1111-4111-8111-111111111111", inbox_id: INBOX, message_id: "<m1@example.test>", outcome: null, thread_id: "thr_1" };

function message(overrides: Partial<ReceivedMessage> = {}): ReceivedMessage {
  return {
    authentication_results: { dkim: "pass", dmarc: "pass", spf: "pass" },
    cc: [INBOX],
    from: `Ada Lovelace <${HOST}>`,
    inbox_id: INBOX,
    labels: ["received"],
    message_id: receipt.message_id,
    subject: "Catch-up",
    text: "Find us 30 minutes next week.",
    thread_id: receipt.thread_id,
    to: ["jane@example.test"],
    ...overrides,
  } as ReceivedMessage;
}

function deps(db: ReturnType<typeof fakeDb>, delegation: boolean) {
  return {
    config: { apiKey: "k", baseUrl: "http://agentmail.test", inboxId: INBOX, timeoutMs: 1000 },
    conversation: { db, runtime: {} as never, signingKey: "s" },
    db,
    delegation,
    origin: "http://localhost:3000",
    tokenKey: { id: "test", key: Buffer.alloc(32, 7) },
  } as unknown as Parameters<typeof processReceivedMessage>[0];
}

beforeEach(() => {
  vi.clearAllMocks();
  meetings.meetingOfThread.mockResolvedValue(null);
  meetings.findDelegatingHost.mockResolvedValue({ hostAccountId: "host-1", ready: true });
  meetings.startDelegation.mockResolvedValue("started");
  meetings.meetingMessage.mockResolvedValue("forwarded");
  replies.recordReply.mockResolvedValue({ created: true, id: "reply-1" });
});

describe("delegation routing", () => {
  it("leaves today's outcome unchanged with the switch off", async () => {
    const outcome = await processReceivedMessage(deps(fakeDb(), false), receipt, message());

    // No @handle in the subject: the guest rules give the unknown-host reply.
    expect(outcome).toBe("replied");
    expect(replies.recordReply).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: "start_refusal" }));
    expect(meetings.meetingOfThread).not.toHaveBeenCalled();
    expect(meetings.findDelegatingHost).not.toHaveBeenCalled();
    expect(meetings.startDelegation).not.toHaveBeenCalled();
  });

  it("starts a meeting for a host's authenticated new thread with another recipient", async () => {
    const outcome = await processReceivedMessage(deps(fakeDb(), true), receipt, message());

    expect(outcome).toBe("started");
    expect(meetings.findDelegatingHost).toHaveBeenCalledWith(expect.anything(), expect.anything(), HOST);
    expect(meetings.startDelegation).toHaveBeenCalledWith(expect.anything(), receipt, expect.anything(), { hostAccountId: "host-1", ready: true }, HOST);
    expect(guest.acceptGuestMessage).not.toHaveBeenCalled();
  });

  it("never treats an unauthenticated message as a host's delegation", async () => {
    const outcome = await processReceivedMessage(deps(fakeDb(), true), receipt, message({ authentication_results: { dmarc: "fail" } }));

    expect(outcome).toBe("ignored");
    expect(meetings.findDelegatingHost).not.toHaveBeenCalled();
    expect(meetings.startDelegation).not.toHaveBeenCalled();
  });

  it("follows the guest rules for a sender who is no host", async () => {
    meetings.findDelegatingHost.mockResolvedValue(null);
    const outcome = await processReceivedMessage(deps(fakeDb(), true), receipt, message());

    expect(outcome).toBe("replied");
    expect(meetings.startDelegation).not.toHaveBeenCalled();
    expect(replies.recordReply).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ kind: "start_refusal" }));
  });

  it("sends a reply in a delegated thread to the meeting and never forwards it into a request", async () => {
    const meeting = { host_account_id: "host-1", id: "meeting-1", language: "en", latest_message_id: "<m0@example.test>", state: "offering" };
    meetings.meetingOfThread.mockResolvedValue(meeting);
    // A request binding for the same thread would forward it on the guest path.
    const db = fakeDb([["from app.email_threads", [{ bound_by_receipt_id: "other", id: "b1", origin: "started", request_id: "r1", sender_hash: "x" }]]]);
    const reply = message({ in_reply_to: "<m0@example.test>", references: ["<m0@example.test>"] });

    const outcome = await processReceivedMessage(deps(db, true), receipt, reply);

    expect(outcome).toBe("forwarded");
    expect(meetings.meetingMessage).toHaveBeenCalledWith(expect.anything(), receipt, reply, meeting, HOST, true);
    expect(guest.acceptGuestMessage).not.toHaveBeenCalled();
    expect(meetings.startDelegation).not.toHaveBeenCalled();
  });
});
