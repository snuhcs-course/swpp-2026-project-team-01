import { describe, expect, it } from "vitest";
import { agentMailTransport, classifyReplyResponse, type ReceivedMessage, recipientEntries, senderAddress, senderAuthenticated, senderName, startsThread } from "./agentmail";
import { carriesLinkCode, messageLanguage, subjectHandles } from "./email-receipts";
import { turnReplyText, withFooter } from "./email-replies";

// What a received message proves (requester-email-channel D5), how a reply's
// answer is classified (D8), and the text a turn reply carries.

function message(overrides: Partial<ReceivedMessage> = {}): ReceivedMessage {
  return {
    authentication_results: { dmarc: "pass" },
    from: "Grace Hopper <grace@example.com>",
    inbox_id: "findmeatime@agentmail.to",
    labels: ["received"],
    message_id: "<m@example.com>",
    thread_id: "thr_1",
    ...overrides,
  };
}

describe("sender evidence", () => {
  it("reads the address and name of a From value", () => {
    expect(senderAddress("Grace Hopper <Grace@Example.com>")).toBe("grace@example.com");
    expect(senderAddress("grace@example.com")).toBe("grace@example.com");
    expect(senderAddress("Two <a@x.com>, <b@y.com>")).toBe("b@y.com");
    expect(senderAddress("not an address")).toBeNull();
    expect(senderName('"Hopper, Grace" <grace@example.com>')).toBe("Hopper, Grace");
    expect(senderName("grace@example.com")).toBeNull();
  });

  it("accepts DMARC, or DKIM aligned with the From domain", () => {
    expect(senderAuthenticated(message())).toBe(true);
    expect(senderAuthenticated(message({ authentication_results: { dkim: "pass", dkim_domain: "example.com" } }))).toBe(true);
  });

  it("refuses unaligned DKIM, SPF alone, failures and AgentMail's refusal labels", () => {
    expect(senderAuthenticated(message({ authentication_results: { dkim: "pass", dkim_domain: "mailer.example.net" } }))).toBe(false);
    expect(senderAuthenticated(message({ authentication_results: { dmarc: "pass", dmarc_domain: "elsewhere.example" } }))).toBe(false);
    expect(senderAuthenticated(message({ authentication_results: { dmarc: "pass", dmarc_domain: "Example.com" } }))).toBe(true);
    expect(senderAuthenticated(message({ authentication_results: { spf: "pass" } }))).toBe(false);
    expect(senderAuthenticated(message({ authentication_results: { dmarc: "fail" } }))).toBe(false);
    expect(senderAuthenticated(message({ authentication_results: null }))).toBe(false);
    expect(senderAuthenticated(message({ labels: ["received", "unauthenticated"] }))).toBe(false);
    expect(senderAuthenticated(message({ labels: ["spam"] }))).toBe(false);
  });

  it("tells a new thread from a reply", () => {
    expect(startsThread(message())).toBe(true);
    expect(startsThread(message({ in_reply_to: "<a@b>" }))).toBe(false);
    expect(startsThread(message({ references: ["<a@b>"] }))).toBe(false);
  });
});

describe("subjects and text", () => {
  it("finds host handles in a subject", () => {
    expect(subjectHandles("Meeting with @Alice-Kim about the launch")).toEqual(["alice-kim"]);
    expect(subjectHandles("Re: (@bob) and @carol")).toEqual(["bob", "carol"]);
    expect(subjectHandles("mail me at someone@alice.com")).toEqual([]);
    expect(subjectHandles(null)).toEqual([]);
  });

  it("finds link codes and the message language", () => {
    expect(carriesLinkCode("Linking FMAT-0123456789 thanks")).toBe(true);
    expect(carriesLinkCode("fmat-abcdefghjk")).toBe(true);
    expect(carriesLinkCode("FMAT-ILOU000000")).toBe(false);
    expect(messageLanguage("다음 주에 만날 수 있을까요?")).toBe("ko");
    expect(messageLanguage("Next week?")).toBe("en");
  });
});

describe("reply answers", () => {
  it("accepts only a message ID, and never claims a refusal or a conflict as sent", () => {
    expect(classifyReplyResponse(200, { message_id: "<r@x>", thread_id: "thr" })).toEqual({ messageId: "<r@x>", status: "accepted", threadId: "thr" });
    expect(classifyReplyResponse(200, {})).toMatchObject({ reason: "missing_evidence", status: "uncertain" });
    expect(classifyReplyResponse(403, {})).toEqual({ httpStatus: 403, status: "rejected" });
    expect(classifyReplyResponse(409, {})).toMatchObject({ reason: "conflict", status: "uncertain" });
    expect(classifyReplyResponse(429, {})).toMatchObject({ reason: "busy", status: "uncertain" });
    expect(classifyReplyResponse(502, null)).toMatchObject({ reason: "server_error", status: "uncertain" });
  });
});

describe("recipients (host-email-cc)", () => {
  const config = { apiKey: "am_key", baseUrl: "http://127.0.0.1:9", inboxId: "findmeatime@agentmail.to", timeoutMs: 1000 };
  const env = { FMAT_DEPLOYMENT_ENVIRONMENT: "local", VERCEL_ENV: undefined };

  it("reads to and cc from a received message, as lists of addresses with names", async () => {
    const fetchImpl = async () =>
      Response.json({
        ...message(),
        cc: ["\"Kim, Jane\" <Jane@Example.com>", "boss@example.com"],
        to: "Ada <ada@example.com>, findmeatime@agentmail.to",
      });
    const read = await agentMailTransport(config, env, fetchImpl as typeof fetch).getMessage("findmeatime@agentmail.to", "<m@example.com>");
    expect(read.status).toBe("found");
    if (read.status !== "found") return;
    expect(read.message.to).toEqual(["Ada <ada@example.com>, findmeatime@agentmail.to"]);
    expect(recipientEntries(read.message.to)).toEqual([
      { address: "ada@example.com", name: "Ada" },
      { address: "findmeatime@agentmail.to", name: null },
    ]);
    expect(recipientEntries(read.message.cc)).toEqual([
      { address: "jane@example.com", name: "Kim, Jane" },
      { address: "boss@example.com", name: null },
    ]);
  });

  it("reads a missing or malformed list as none, and skips entries that are not one address", async () => {
    const fetchImpl = async () => Response.json({ ...message(), cc: null, to: [42, "not an address", "a@example.com", "A@example.com"] });
    const read = await agentMailTransport(config, env, fetchImpl as typeof fetch).getMessage("findmeatime@agentmail.to", "<m@example.com>");
    if (read.status !== "found") throw new Error("expected a message");
    expect(read.message.cc).toEqual([]);
    expect(recipientEntries(read.message.to)).toEqual([{ address: "a@example.com", name: null }]);
  });

  it("posts a reply with explicit to and cc, never reply_all, under the caller's key", async () => {
    const calls: { url: string; body: unknown; key: string | null }[] = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      calls.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get("idempotency-key"), url });
      return Response.json({ message_id: "<r@x>", thread_id: "thr_1" });
    };
    const transport = agentMailTransport(config, env, fetchImpl as unknown as typeof fetch);
    const outcome = await transport.reply("findmeatime@agentmail.to", "<m@example.com>", "Hello", "key-1", {
      cc: ["boss@example.com"],
      to: ["host@example.com", "ada@example.com"],
    });
    expect(outcome).toEqual({ messageId: "<r@x>", status: "accepted", threadId: "thr_1" });
    expect(calls).toEqual([
      {
        body: { cc: ["boss@example.com"], text: "Hello", to: ["host@example.com", "ada@example.com"] },
        key: "key-1",
        url: "http://127.0.0.1:9/v0/inboxes/findmeatime%40agentmail.to/messages/%3Cm%40example.com%3E/reply",
      },
    ]);
    await transport.reply("findmeatime@agentmail.to", "<m@example.com>", "Hi", "key-2");
    expect(calls[1]!.body).toEqual({ text: "Hi" });
  });
});

describe("turn reply text", () => {
  const event = (deliveryIds: string[], message: string, finishReason = "stop") =>
    ({ data: { finishReason, message }, meta: { at: "", deliveryIds }, type: "message.completed" }) as never;

  it("joins the final texts of the input's own turn", () => {
    const events = [
      event(["d0"], "An earlier turn."),
      event(["d1"], "Checking.", "tool-calls"),
      event(["d1"], "Here are three times."),
      event(["d1", "d2"], "Pick one on your booking page."),
      { data: {}, meta: { at: "", deliveryIds: ["d1"] }, type: "turn.completed" } as never,
    ];
    expect(turnReplyText(events, ["d1"])).toBe("Here are three times.\n\nPick one on your booking page.");
    expect(turnReplyText(events, ["d9"])).toBeNull();
  });

  it("drops Markdown marks, which plain-text email and iMessage would show", () => {
    const events = [event(["d1"], "## Times\n1. **Fri 13 Nov 15:00–15:30** with `Ada`\n__Reply__ with a number; 3 * 4 stays.")];
    expect(turnReplyText(events, ["d1"])).toBe("Times\n1. Fri 13 Nov 15:00–15:30 with Ada\nReply with a number; 3 * 4 stays.");
  });

  it("drops a leading channel marker the model copied, on every channel (#410)", () => {
    const events = [
      event(["d1"], "[iMessage] [iMessage] Booked for Friday."),
      event(["d1"], "**[WhatsApp]** See you then."),
      event(["d1"], "[SMS]"),
      event(["d1"], "[Email] Thanks."),
    ];
    expect(turnReplyText(events, ["d1"])).toBe("Booked for Friday.\n\nSee you then.\n\nThanks.");
    expect(turnReplyText([event(["d1"], "[iMessage] ")], ["d1"])).toBeNull();
  });

  it("carries nothing of show_cat, whose step ends in a tool call and writes no text (thyme-mood-cats)", () => {
    const events = [
      event(["d1"], "", "tool-calls"),
      { data: { input: { cat: "sorry" }, toolName: "show_cat" }, meta: { at: "", deliveryIds: ["d1"] }, type: "tool.called" } as never,
      event(["d1"], "Sorry, that was 14:00 KST, not UTC."),
    ];
    expect(turnReplyText(events, ["d1"])).toBe("Sorry, that was 14:00 KST, not UTC.");
  });

  it("adds the footer in the request's language", () => {
    expect(withFooter("Hi", "en")).toMatch(/^Hi\n\n--\nTo pick a time/);
    expect(withFooter("안녕하세요", "ko")).toContain("예약 링크");
  });
});
