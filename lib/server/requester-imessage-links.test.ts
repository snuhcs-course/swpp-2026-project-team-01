import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Queryable, Transaction } from "./database";

// Switching from Email updates only to a messenger (#652): the card's code is
// made for an email-only request, and shows while the choice stays saved. The
// transaction is faked here: each query is answered by what it reads, and the
// request lock is mocked. tests/integration/requester-imessage-links.test.ts
// covers the whole switch, the code's arrival included, against the database.

const mocks = vi.hoisted(() => ({
  lockOpenRequest: vi.fn(async () => ({ details: {} as Record<string, unknown>, host_account_id: "host-1", id: REQUEST_ID, state: "awaiting_host_approval" })),
}));
const REQUEST_ID = vi.hoisted(() => "22222222-2222-4222-8222-222222222222");

vi.mock("./request-guard", () => ({ assertIdentified: vi.fn(), lockOpenRequest: mocks.lockOpenRequest }));
vi.mock("./imessage-outbox", () => ({ recordOutbound: vi.fn(async () => ({ created: true, id: "outbox" })) }));
vi.mock("./imessage-notices", () => ({ awaitingAgreementVersion: vi.fn(async () => null), enqueueAgreementNotice: vi.fn() }));

const { createRequesterImessageLinkCommand, readRequesterImessageStatus } = await import("./requester-imessage-links");
const { codeContext } = await import("./imessage-links");
const { sealToken } = await import("./token-encryption");
const { bindRequester } = await import("./requester-imessage-bindings");

const tokenKey = { id: "k1", key: Buffer.alloc(32, 7) };
const LINK_ID = "11111111-1111-4111-8111-111111111111";
const CODE = "FMAT-7KQ2M9XD3A";

// A tagged-template stand-in that records each query's text and answers it.
function fakeTx(answer: (sql: string) => unknown[]) {
  const queries: string[] = [];
  const tx = (strings: TemplateStringsArray | unknown) => {
    if (!Array.isArray(strings) || !("raw" in strings)) return strings;
    const sql = (strings as TemplateStringsArray).join("?");
    queries.push(sql);
    return Promise.resolve(answer(sql));
  };
  return { queries, tx: tx as unknown as Transaction & Queryable };
}

function linkingAnswers(sql: string): unknown[] {
  if (sql.includes("count(*)::int")) return [{ count: 0 }];
  if (sql.includes("gen_random_uuid()")) return [{ id: LINK_ID }];
  return [];
}

function create(tx: Transaction) {
  const command = createRequesterImessageLinkCommand({
    lineNumber: "",
    registrar: { endpoint: "test", send: () => Promise.resolve({ lineNumber: "+15550001111", status: "registered" }) },
    tokenKey,
    tokenKeys: [tokenKey],
    whatsappNumber: "15550002222",
  });
  return command.run(tx, {
    actor: { id: REQUEST_ID, kind: "requester_request" },
    input: { channel: "whatsapp", number: "+821012345678" },
    resourceId: REQUEST_ID,
    retryKey: "retry",
  } as never);
}

beforeEach(() => {
  mocks.lockOpenRequest.mockClear();
});

describe("createRequesterImessageLinkCommand for an email-only guest", () => {
  it("makes the code instead of refusing it, and leaves the saved choice alone", async () => {
    mocks.lockOpenRequest.mockResolvedValueOnce({ details: { notificationPreference: "email_only" }, host_account_id: "host-1", id: REQUEST_ID, state: "awaiting_host_approval" });
    const { queries, tx } = fakeTx(linkingAnswers);

    await expect(create(tx)).resolves.toEqual({ linkId: LINK_ID });
    expect(queries.some((sql) => sql.includes("insert into app.imessage_links"))).toBe(true);
    // The choice ends only when the code arrives (bindRequester), not here.
    expect(queries.some((sql) => sql.includes("notificationPreference"))).toBe(false);
  });
});

describe("readRequesterImessageStatus for an email-only guest", () => {
  function statusAnswers(link: boolean) {
    return (sql: string): unknown[] => {
      if (sql.includes("notificationPreference")) return [{ email_only: true }];
      if (sql.includes("from app.imessage_links") && link) {
        const sealed = sealToken(tokenKey, CODE, codeContext(LINK_ID));
        return [{ channel: "imessage", code_ciphertext: sealed.ciphertext, expires_at: new Date("2026-12-08T10:15:00Z"), id: LINK_ID, line_number: "+15550001111", sealed_key_id: sealed.keyId, state: "pending" }];
      }
      return [];
    };
  }

  it("shows the code while they switch to a messenger", async () => {
    const { tx } = fakeTx(statusAnswers(true));
    expect(await readRequesterImessageStatus(tx, [tokenKey], REQUEST_ID, "+15550001111", "15550002222")).toMatchObject({
      channel: "imessage",
      code: CODE,
      state: "pending",
    });
  });

  it("shows the email-only receipt, with the channels to switch to, when no code is open", async () => {
    const { tx } = fakeTx(statusAnswers(false));
    expect(await readRequesterImessageStatus(tx, [tokenKey], REQUEST_ID, "+15550001111", "15550002222")).toEqual({
      emailOnly: true,
      lineNumber: "+15550001111",
      state: "none",
      whatsappNumber: "15550002222",
    });
  });

  it("keeps the receipt where no messenger is configured", async () => {
    const { tx } = fakeTx(statusAnswers(false));
    expect(await readRequesterImessageStatus(tx, [tokenKey], REQUEST_ID, "")).toMatchObject({ emailOnly: true, state: "none" });
  });
});

describe("bindRequester", () => {
  it("ends an earlier Email updates only choice once the code has arrived", async () => {
    const { queries, tx } = fakeTx((sql) => (sql.includes("gen_random_uuid()") ? [{ id: LINK_ID }] : []));

    await bindRequester(tx, tokenKey, { channel: "whatsapp", hostName: "Haesung", linkId: LINK_ID, requestId: REQUEST_ID, sender: "+821012345678", senderHash: "hash", spaceId: null });
    const cleared = queries.find((sql) => sql.includes("details - 'notificationPreference'"));
    expect(cleared).toBeDefined();
    expect(cleared).toContain("= 'email_only'");
  });
});
