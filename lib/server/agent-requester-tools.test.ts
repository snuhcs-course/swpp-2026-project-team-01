import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCOUNT_REQUESTER_TOOLS } from "./agent-account-requester-tools";
import { AGREED_NEXT, agreeNext, REQUESTER_TOOLS } from "./agent-requester-tools";
import { runAsGrant, type AgentToolContext } from "./agent-tools";
import { createDatabase } from "./database";
import { readRequesterView } from "./requester-routes";
import { parseTokenKey } from "./token-encryption";

vi.mock("./agent-tools", async (importOriginal) => ({ ...(await importOriginal<typeof import("./agent-tools")>()), runAsGrant: vi.fn() }));
vi.mock("./requester-routes", () => ({ readRequesterView: vi.fn(async () => null) }));

const db = createDatabase("postgresql://postgres:postgres@127.0.0.1:9/postgres");
const key = parseTokenKey(Buffer.alloc(32).toString("base64"));
const context: AgentToolContext = {
  access: { bootstrap: false, clientId: "client", closed: false, creationRetryKey: "create-0001", grantId: "grant", hostAccountId: "host", requestId: "request", resource: "https://findmeatime.test/h/mcp", role: "requester", scopes: ["request:read", "request:write", "request:decide"], sourceHash: "source" },
  deps: { db, origin: "https://findmeatime.test", tokenKey: () => key, setup: { db, appOrigin: "https://findmeatime.test", calendar: { db, config: { apiBaseUrl: "http://127.0.0.1:9", tokenUrl: "http://127.0.0.1:9", clientId: "test", clientSecret: "test", timeoutMs: 1 }, tokenKeys: [key] } } },
};
const tool = (name: string) => REQUESTER_TOOLS.find((candidate) => candidate.name === name)!;
const succeed = (result: unknown) => vi.mocked(runAsGrant).mockResolvedValueOnce({ ok: true, correlationId: "id", replayed: false, result });
const refuse = (category: "invalid_input" | "stale_revision") => vi.mocked(runAsGrant).mockResolvedValueOnce({ ok: false, error: { category, correlationId: "id", message: "refused" } } as never);
const waitingView = { request: { state: "awaiting_host_approval" } } as unknown as Awaited<ReturnType<typeof readRequesterView>>;

afterAll(() => db.end());
beforeEach(() => {
  vi.mocked(runAsGrant).mockReset();
  vi.mocked(readRequesterView).mockReset().mockResolvedValue(null);
});

describe("host-only reopening", () => {
  it("does not expose reopening on either requester connection", () => {
    for (const tools of [REQUESTER_TOOLS, ACCOUNT_REQUESTER_TOOLS]) {
      expect(tools.map(tool => tool.name)).not.toContain("change_agreement");
      expect(tools.map(tool => tool.name)).not.toContain("change_booking");
      expect(tools.map(tool => tool.name)).not.toContain("change_sent_booking");

    }
  });
});

// While the request awaits approval the details card's command refuses; the
// agent explains withdrawal and a fresh request.
describe("changes while the agreement waits for the host", () => {
  for (const name of ["update_request_details", "find_times", "choose_time"]) {
    it(`${name} explains the host-only boundary`, async () => {
      refuse("invalid_input");
      vi.mocked(readRequesterView).mockResolvedValueOnce(waitingView);
      const result = await tool(name).run(context, { retryKey: "retry-0001" });
      expect(result).toMatchObject({ ok: false, category: "invalid_input", nextAction: expect.stringContaining("Only the receiving host") });
    });
  }

  it("keeps the command's refusal when the request cannot be read", async () => {
    refuse("invalid_input");
    vi.mocked(readRequesterView).mockRejectedValueOnce(new Error("down"));
    const result = await tool("find_times").run(context, { retryKey: "retry-0003" });
    expect(result).toMatchObject({ ok: false, category: "invalid_input", nextAction: expect.not.stringContaining("change_agreement") });
  });

  it("reads the request only for an unexplained invalid_input", async () => {
    vi.mocked(runAsGrant).mockResolvedValueOnce({ ok: false, error: { category: "invalid_input", correlationId: "id", message: "refused", reason: "start_passed" } } as never);
    const passed = await tool("choose_time").run(context, { retryKey: "retry-0004", input: { evaluationId: "e", candidateId: "c" } });
    expect(passed).toMatchObject({ ok: false, nextAction: "That time has already started. Find times again." });
    refuse("stale_revision");
    await tool("update_request_details").run(context, { retryKey: "retry-0005" });
    expect(readRequesterView).not.toHaveBeenCalled();
  });

  it("keeps the generic refusal when the request is not waiting", async () => {
    refuse("invalid_input");
    const result = await tool("update_request_details").run(context, { retryKey: "retry-0002" });
    expect(result).toMatchObject({ ok: false, nextAction: expect.not.stringContaining("change_agreement") });
  });
});

// #381: the agent reports only what the outcome records, so it never says a
// time is agreed or waiting for the host when the host was not asked.
describe("choose and agree outcomes", () => {
  it("choose_time says the chosen version is not agreed yet", async () => {
    succeed({ outcome: "proposed", version: 2 });
    const result = await tool("choose_time").run(context, { retryKey: "choose-0001", input: { evaluationId: "e", candidateId: "c" } });
    expect(result).toMatchObject({ ok: true, result: { next: expect.stringContaining("nothing is agreed and the host has not been asked") } });
    expect(result).toMatchObject({ result: { next: expect.stringContaining("agree_to_proposal with version 2") } });
  });

  it("choose_time says nothing was chosen when the online time needs a link", async () => {
    succeed({ outcome: "needs_meeting_link" });
    const result = await tool("choose_time").run(context, { retryKey: "choose-0002", input: { evaluationId: "e", candidateId: "c" } });
    expect(result).toMatchObject({ ok: true, result: { next: expect.stringMatching(/^Nothing was chosen/) } });
  });

  it("agree_to_proposal says nothing was agreed when the host's time is gone", async () => {
    succeed({ evaluationId: "e2", outcome: "time_unavailable", version: 2 });
    const result = await tool("agree_to_proposal").run(context, { retryKey: "agree-0001", input: { version: 2 } });
    expect(result).toMatchObject({ ok: true, result: { next: expect.stringMatching(/^Nothing was agreed/) } });
    expect(result).not.toMatchObject({ result: { next: AGREED_NEXT } });
  });

  it("agree_to_proposal says to find times again when no new search started", async () => {
    succeed({ evaluationId: null, outcome: "time_unavailable", version: 2 });
    const result = await tool("agree_to_proposal").run(context, { retryKey: "agree-0003", input: { version: 2 } });
    expect(result).toMatchObject({ ok: true, result: { next: expect.stringContaining("call find_times again") } });
  });

  it("agree_to_proposal tells the host must approve only after an agreement", async () => {
    succeed({ outcome: "agreed", revision: 4, state: "awaiting_host_approval", version: 2 });
    const result = await tool("agree_to_proposal").run(context, { retryKey: "agree-0002", input: { version: 2 } });
    expect(result).toMatchObject({ ok: true, result: { next: AGREED_NEXT } });
  });

  it("keeps the choosing-is-not-agreeing guidance on the account connection", () => {
    const sent = ACCOUNT_REQUESTER_TOOLS.find((candidate) => candidate.name === "choose_time")!;
    expect(sent.description).toContain("choosing is not agreeing");
  });
});

it("reports booking progress after accepting a host change, without asking for host approval", () => {
  expect(agreeNext({ outcome: "agreed", state: "booking" })).toContain("no further host approval is needed");
  expect(agreeNext({ outcome: "time_unavailable", originalBookingRetained: true })).toContain("original meeting stays booked");
  expect(agreeNext({ outcome: "agreed", state: "awaiting_host_approval" })).toBe(AGREED_NEXT);
});
