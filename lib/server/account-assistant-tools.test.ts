import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDatabase } from "./database";
import { accountRequestCall, accountSentCall, assertSentAnswer, decideAccountRequests, needsPendingQuestion, pendingQuestionMatches, unqualifiedAnswer } from "./account-assistant-tools";
import { authorizeSetupTool } from "./setup-tools";
import { channelOfTurn, linkedMessagingTurn } from "./channel-selection";
import { listHostRequests } from "./host-requests";
import { listSentRequests } from "./host-sent-requests";
import { runCommand } from "./commands";
import { requestRef } from "./request-ref";
import type { HostRequestItem } from "../contracts/host-request";
import type { Database } from "./database";

vi.mock("./setup-tools", async importOriginal => ({ ...await importOriginal<typeof import("./setup-tools")>(), authorizeSetupTool: vi.fn() }));
vi.mock("./channel-selection", async importOriginal => ({ ...await importOriginal<typeof import("./channel-selection")>(), channelOfTurn: vi.fn(), linkedMessagingTurn: vi.fn(), smsReferenceProblem: vi.fn(async () => null) }));
vi.mock("./host-requests", () => ({ listHostRequests: vi.fn(), readHostRequest: vi.fn() }));
vi.mock("./host-sent-requests", () => ({ listSentRequests: vi.fn() }));
vi.mock("./commands", async importOriginal => ({ ...await importOriginal<typeof import("./commands")>(), runCommand: vi.fn() }));
const db = createDatabase("postgres://unused:unused@127.0.0.1:1/unused");
const owner = "ed498360-13dd-47b6-bde4-cf8efa687ea8";
const call = { auth: { principalType: "user", principalId: owner, attributes: { audience: "host_setup" } }, callId: "turn-call", sessionId: "account-session" };
const a = "cd498360-13dd-47b6-bde4-cf8efa687ea8";
const b = "bd498360-13dd-47b6-bde4-cf8efa687ea8";
const item = (id: string, name: string): HostRequestItem => ({ requestId: id, requesterName: name, purpose: null, state: "awaiting_host_approval", sample: false, needsDecision: true, bookedStart: null, proposalStart: null, updatedAt: "2026-11-26T00:00:00Z" });
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(authorizeSetupTool).mockResolvedValue({ id: owner, kind: "host_account" });
  vi.mocked(channelOfTurn).mockResolvedValue("whatsapp");
  vi.mocked(listHostRequests).mockResolvedValue([item(a, "Eunwoo"), item(b, "Dohyeon")]);
  vi.mocked(runCommand).mockResolvedValue({ ok: true, result: { state: "reserved" }, replayed: false, correlationId: "test" });
});

describe("account assistant refs and independent decisions", () => {
  it("treats a sample decision result as a completed tutorial without directing another finish/status call", async () => {
    vi.mocked(runCommand).mockResolvedValueOnce({ ok: true, result: { sample: true, action: "approve", finished: true, message: "Tutorial complete" }, replayed: false, correlationId: "sample" });
    const output = await decideAccountRequests(db, call, { items: [{ ref: "Eunwoo", action: "approve", version: 1, expectedRevision: 2 }] });
    expect(output.results[0]!.result).toMatchObject({ result: { sample: true, finished: true, message: "Tutorial complete" } });
    expect(output.note).toContain("do not call another finish or booking-status tool");
    expect(runCommand).toHaveBeenCalledTimes(1);
  });
  it("resolves any owned ref without changing session authority", async () => {
    expect(await accountRequestCall(db, call, requestRef(b))).toEqual({ ...call, requestId: b });
    expect(listHostRequests).toHaveBeenCalledWith(db, owner, { limit: null, includeFinishedSamples: true });
    await expect(accountRequestCall(db, call, "Woo")).rejects.toThrow("ambiguous");
    await expect(accountRequestCall(db, call, "foreign-ref")).rejects.toThrow("unavailable");
    vi.mocked(channelOfTurn).mockResolvedValue(null);
    await expect(accountRequestCall(db, call, requestRef(a))).rejects.toThrow();
  });
  it("executes clear siblings in one call and returns a result even for an ambiguous item", async () => {
    vi.mocked(listHostRequests).mockResolvedValue([item(a, "Eunwoo"), item(b, "Dohyeon"), item(owner, "Dohyeon")]);
    const output = await decideAccountRequests(db, call, { items: [
      { ref: "Dohyeon", action: "decline", version: 1, expectedRevision: 2 },
      { ref: "Eunwoo", action: "approve", version: 1, expectedRevision: 2 },
    ] });
    expect(output.results).toHaveLength(2);
    expect(output.results[0]!.result).toMatchObject({ problem: expect.stringContaining("ambiguous") });
    expect(output.results[1]!.result).toMatchObject({ ok: true });
    expect(runCommand).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ operation: "account.decide_request" }), expect.objectContaining({ resourceId: a, expectedRevision: 2, retryKey: "tool:turn-call:1" }));
  });
  it("retains the unique awaiting-approval match among several requests with the exact same name", async () => {
    vi.mocked(listHostRequests).mockResolvedValue([item(a, "Eunwoo"), { ...item(b, "Eunwoo"), state: "gathering" }]);
    expect(await accountRequestCall(db, call, "Eunwoo", "approve")).toMatchObject({ requestId: a });
    await expect(accountRequestCall(db, call, "Eunwoo", "decline")).rejects.toThrow("ambiguous");
  });
  it("keeps stale/failed item results independent and retains stable retry identities", async () => {
    const input = { items: [{ ref: "Eunwoo", action: "approve", version: 1, expectedRevision: 2 }, { ref: "Dohyeon", action: "cancel", version: 3, expectedRevision: 7 }] } satisfies Parameters<typeof decideAccountRequests>[2];
    vi.mocked(runCommand).mockResolvedValueOnce({ ok: false, error: { category: "stale_revision", message: "changed", correlationId: "stale" } });
    const output = await decideAccountRequests(db, call, input);
    expect(output.results[0]!.result).toMatchObject({ ok: false, error: { category: "stale_revision" } });
    expect(output.results[1]!.result).toMatchObject({ ok: true });
    await decideAccountRequests(db, call, input);
    expect(vi.mocked(runCommand).mock.calls.map(args => args[2].retryKey)).toEqual(["tool:turn-call:0", "tool:turn-call:1", "tool:turn-call:0", "tool:turn-call:1"]);
    expect(output.note).toContain("not confirmed booked");
  });
  it("resolves sent refs only from verified account associations", async () => {
    vi.mocked(listSentRequests).mockResolvedValue([{ requestId: a, hostName: "Other host", purpose: null, state: "negotiating", proposalStart: null, bookedStart: null, updatedAt: "now" }]);
    expect(await accountSentCall(db, call, requestRef(a))).toEqual({ ...call, requesterRequestId: a });
    await expect(accountSentCall(db, call, b)).rejects.toThrow("unavailable");
    expect(listSentRequests).toHaveBeenCalledWith(db, owner, null);
  });
  it("binds yes to the ledger's direction, ref, action and current version/revision", () => {
    const question = { question: "Approve Eunwoo's?", direction: "received", ref: requestRef(a), version: 2, expectedRevision: 3, decision: "approve" };
    expect(pendingQuestionMatches(question, "received", requestRef(a), 2, 3, "approve")).toBe(true);
    expect(pendingQuestionMatches(question, "received", requestRef(b), 2, 3, "approve")).toBe(false);
    expect(pendingQuestionMatches(question, "received", requestRef(a), 3, 3, "approve")).toBe(false);
    expect(pendingQuestionMatches(question, "received", requestRef(a), 2, 4, "approve")).toBe(false);
    expect(pendingQuestionMatches(question, "received", requestRef(a), 2, 3, "decline")).toBe(false);
    expect(pendingQuestionMatches(question, "sent", requestRef(a), 2, 3)).toBe(false);
    expect(pendingQuestionMatches(null, "received", requestRef(a), 2, 3)).toBe(false);
  });
  it("recognizes an unqualified yes but never a conditional answer", () => {
    for (const message of ["[WhatsApp] yes", "네", "[WhatsApp] 👍", "[KakaoTalk] 네", "[iMessage] ok", "yep", "Go ahead!", "그래", "ㅇㅋ"]) expect(unqualifiedAnswer(message)).toBe(true);
    for (const message of ["yes, but at 11", "네 근데 내일로", "approve Eunwoo's", "what next?"]) expect(unqualifiedAnswer(message)).toBe(false);
  });

  // Only a bare answer is held to the pending question; anything that says
  // more is the assistant's to resolve with the request tools (#623).
  it("sends only a bare answer through the pending question", () => {
    for (const message of ["[KakaoTalk] 네", "[KakaoTalk] 그래", "ㅇㅋ", "[WhatsApp] go ahead", "approve it", "응 승인할게", "[KakaoTalk] 거절", "aprove", "decline it.", "yes, cancel it", "승인해 줘"]) {
      expect(needsPendingQuestion(message)).toBe(true);
    }
    for (const message of [
      "[KakaoTalk] 6adsrv 승인", "approve Eunwoo's", "[WhatsApp] 6ADSRV yes", "yes, but at 11",
      "[KakaoTalk] 둘다 거절해줘", "dohyon 거 승인해줘", "응, Minji Lee한테 보낸 거 취소해줘",
      "@handle한테 다음 주 화요일 오후 30분 온라인 미팅 요청 보내줘", "방금 보낸 포트폴리오 미팅 취소해줘", "", "[iMessage]",
    ]) {
      expect(needsPendingQuestion(message)).toBe(false);
    }
  });
});

describe("answers about a sent request", () => {
  const sentCall = { ...call, requesterRequestId: a };
  // No ledger question and no request state: a bare answer has nothing to answer.
  const empty = (async () => []) as unknown as Database;
  const turn = (channel: "kakaotalk" | "whatsapp" | "sms", message: string) => vi.mocked(linkedMessagingTurn).mockResolvedValue({ channel, inputId: "input", message });

  it("lets a message that says what to do through without a pending question", async () => {
    turn("kakaotalk", "[KakaoTalk] 응, Minji Lee한테 보낸 거 취소해줘");
    await expect(assertSentAnswer(empty, sentCall, "cancel")).resolves.toBeUndefined();
    turn("whatsapp", "[WhatsApp] @handle한테 다음 주 화요일 오후 30분 온라인 미팅 요청 보내줘");
    await expect(assertSentAnswer(empty, sentCall, "details")).resolves.toBeUndefined();
  });

  it("holds a bare answer to the pending question and SMS to its reference", async () => {
    turn("kakaotalk", "[KakaoTalk] 응");
    await expect(assertSentAnswer(empty, sentCall, "cancel")).rejects.toThrow("The pending question is absent, stale or for another target");
    turn("sms", "응, Minji Lee한테 보낸 거 취소해줘");
    await expect(assertSentAnswer(empty, sentCall, "cancel")).rejects.toThrow(`with ${requestRef(a)} in it`);
  });
});
