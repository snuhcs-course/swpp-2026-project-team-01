import { setIntakeForTool } from "../../lib/server/host-intake-tools";
import { readHostIntake } from "../../lib/server/host-intake";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { accountRequestCall, decideAccountRequests } from "../../lib/server/account-assistant-tools";
import { changeBookingForHostTool, resolveChangesForTool } from "../../lib/server/host-review-tools";
import type { SetupToolCall } from "../../lib/server/setup-tools";
import { approveCommand } from "../../lib/server/bookings";
import { chooseTutorialCommand } from "../../lib/server/host-tutorial";
import { revisionOf } from "./support/scheduling";
import { requestRef } from "../../lib/server/imessage-commands";
import { sessionIdHash } from "../../lib/server/model-limits";
import { readSetupState } from "../../lib/server/setup";
import { confirmSettingsForTool, previewNextWeekForTool, listHostRequestsForSetupTool } from "../../lib/server/setup-channel-tools";
import { settingsRef } from "../../lib/server/request-ref";
import { suggestChangesCommand } from "../../lib/server/shared-changes";
import { agreedRequest, asHost, bookingDeps, runBooking } from "./support/booking";
import { testDatabase } from "./support/database";
import { type FakeGoogle, startFakeGoogle } from "./support/fake-google";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { imessageHarness } from "./support/imessage";
import { createTestRequest, testNotices, testTokenKey } from "./support/requests";
import { prepareReviewableHost, seedHost, setupDependencies } from "./support/setup-host";

// The host's actions in their own words from the linked conversation
// (channel-actions-in-words D1, issue #148): decline_request, share_changes,
// dismiss_changes and confirm_settings act only while the turn answers a
// message from the linked iMessage or WhatsApp, only on what the
// host was shown (the current version, the pending suggestion, the current
// settings review), only on an open request, and once. list_host_requests
// answers in setup on the web too (#138).

const db = testDatabase();
let photon: FakePhoton;
let google: FakeGoogle;
let setupDeps: ReturnType<typeof setupDependencies>;
const im = imessageHarness(db, () => photon, { receipt: () => ({ setup: setupDeps }) });

beforeAll(async () => {
  // The account's decisions send their notices as the web and MCP do, from the environment.
  vi.stubEnv("APP_ORIGIN", testNotices.origin);
  vi.stubEnv("TOKEN_ENCRYPTION_KEY", testTokenKey.key.toString("base64"));
  photon = await startFakePhoton();
  google = await startFakeGoogle();
  const setup = setupDependencies(db, google);
  setupDeps = { ...setup, calendar: { ...setup.calendar, tokenKeys: [testTokenKey, setup.tokenKey] } };
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await photon.close();
  await google.close();
  await db.end();
});

// The session answering the latest input of the host's discussion, as the
// runtime would have started it, and the tool call it makes.
async function sessionFor(hostAccountId: string, audience: "host_review" | "host_setup", requestId: string | null) {
  const [discussion] = await db<{ id: string }[]>`
    select id from app.discussions
    where principal_type = 'host_account' and principal_id = ${hostAccountId} and audience = ${audience}
      and request_id is not distinct from ${requestId}
  `;
  const [input] = await db<{ id: string }[]>`
    select id from app.conversation_inputs where discussion_id = ${discussion!.id} order by accepted_at desc limit 1
  `;
  const [existing] = await db<{ session_id: string }[]>`
    select session_id from app.agent_sessions where discussion_id = ${discussion!.id} and state = 'active' order by generation desc limit 1
  `;
  let sessionId = existing?.session_id;
  if (sessionId) {
    await db`update app.agent_sessions set current_input_id = ${input!.id} where session_id = ${sessionId}`;
  } else {
    sessionId = `session_${randomUUID()}`;
    await db`
      insert into app.agent_sessions (session_id, session_id_hash, discussion_id, principal_type, principal_id, generation, agent_version, current_input_id)
      values (${sessionId}, ${sessionIdHash(sessionId)}, ${discussion!.id}, 'host_account', ${hostAccountId}, 1, 'test', ${input!.id})
    `;
  }
  const attributes: Record<string, string> = { audience, discussionId: discussion!.id, generation: "1" };
  if (requestId) attributes.requestId = requestId;
  return {
    call: { auth: { attributes, principalId: hostAccountId, principalType: "user" as const }, callId: randomUUID(), sessionId },
    inputId: input!.id,
  };
}

// A linked host with an agreed proposal who wrote `text` from iMessage in the
// one account discussion. `{ref}` in `text` stands for the request's ref, so a
// decision names its target. `call` is the account tool call addressed to that
// request by ref, as the account tools resolve it.
async function reviewerWrote(text: string) {
  const request = await agreedRequest(db, google);
  const { sender } = await im.link(request.hostAccountId);
  const ref = requestRef(request.requestId);
  expect((await im.deliver({ sender, text: text.replaceAll("{ref}", ref) })).outcome).toBe("forwarded");
  // No per-request host discussion exists: the request is data addressed by ref.
  expect(await db`select id from app.discussions where request_id = ${request.requestId}`).toEqual([]);
  const session = await sessionFor(request.hostAccountId, "host_setup", null);
  const call = await accountRequestCall(db, session.call, ref);
  return { ...session, account: session.call, call, ref, request, sender };
}

// One decision through the account's batch decision tool.
async function decide(account: SetupToolCall, ref: string, action: "approve" | "decline" | "cancel", version: number | null, requestId: string) {
  const { results } = await decideAccountRequests(db, account, {
    items: [{ action, excludedDates: [], expectedRevision: await revisionOf(db, requestId), ref, version }],
  });
  expect(results).toHaveLength(1);
  return results[0]!.result as { ok?: boolean; problem?: string; error?: { category: string } };
}

async function typedOnTheWeb(inputId: string, text: string) {
  await db`update app.conversation_inputs set message = ${text} where id = ${inputId}`;
}

async function stateOf(requestId: string) {
  const [row] = await db<{ state: string }[]>`select state from app.requests where id = ${requestId}`;
  return row!.state;
}

async function suggest(hostAccountId: string, requestId: string, start: string) {
  const later = new Date(new Date(start).getTime() + 60 * 60_000).toISOString();
  const outcome = await asHost(db, hostAccountId, requestId, suggestChangesCommand("assistant"), { changes: { start: later } });
  expect(outcome.ok).toBe(true);
  const [draft] = await db<{ id: string }[]>`select id from app.shared_change_drafts where request_id = ${requestId} and state = 'pending'`;
  return draft!.id;
}

async function suggestionState(id: string) {
  const [row] = await db<{ state: string }[]>`select state from app.shared_change_drafts where id = ${id}`;
  return row!.state;
}

// A decision in words that names no request decides the one received request
// awaiting approval, with no ledger question (bare-approve-decline); a bare yes
// and two waiting requests decide nothing.
describe("an untargeted decision word", () => {
  it("approves the one waiting request, typo and all", async () => {
    const { account, ref, request } = await reviewerWrote("aprove");
    expect(await decide(account, ref, "approve", 1, request.requestId)).toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).not.toBe("awaiting_host_approval");
  });

  it("declines the one waiting request on 거절", async () => {
    const { account, ref, request } = await reviewerWrote("[KakaoTalk] 거절");
    expect(await decide(account, ref, "decline", 1, request.requestId)).toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("declined");
  });

  it("decides nothing on a bare yes", async () => {
    const { account, ref, request } = await reviewerWrote("yes");
    expect(await decide(account, ref, "approve", 1, request.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("awaiting_host_approval");
  });

  it.each(["yes please", "네 좋아요", "go ahead please"])("decides nothing on assent in several words: %s", async words => {
    const { account, ref, request } = await reviewerWrote(words);
    expect(await decide(account, ref, "approve", 1, request.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("awaiting_host_approval");
  });

  it("approves on assent with a decision word", async () => {
    const { account, ref, request } = await reviewerWrote("응 승인할게");
    expect(await decide(account, ref, "approve", 1, request.requestId)).toMatchObject({ ok: true });
  });

  it("decides nothing while two requests wait", async () => {
    const first = await agreedRequest(db, google);
    const second = await agreedRequest(db, google, { requesterName: "Minji Kim", sameHostAs: first });
    const { sender } = await im.link(first.hostAccountId);
    expect((await im.deliver({ sender, text: "approve" })).outcome).toBe("forwarded");
    const session = await sessionFor(first.hostAccountId, "host_setup", null);
    expect(await decide(session.call, requestRef(second.requestId), "approve", 1, second.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(second.requestId)).toBe("awaiting_host_approval");
  });
});

describe("declining in words", () => {
  it("declines the request for a message from iMessage, once", async () => {
    const { account, ref, request } = await reviewerWrote("I can't take {ref}, decline it");

    const items = [{ action: "decline" as const, excludedDates: [], expectedRevision: await revisionOf(db, request.requestId), ref, version: 1 }];
    const first = await decideAccountRequests(db, account, { items });
    expect(first.results[0]!.result).toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("declined");

    // The same call retried returns its saved outcome; a new call changes nothing.
    const replay = await decideAccountRequests(db, account, { items });
    expect(replay.results[0]!.result).toMatchObject({ ok: true, replayed: true, result: (first.results[0]!.result as { result: unknown }).result });
    expect(await decide({ ...account, callId: randomUUID() }, ref, "decline", 1, request.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("declined");
  });

  it("declines nothing for a message typed on the web", async () => {
    const { account, inputId, ref, request } = await reviewerWrote("Please decline {ref}, I can't make it");
    await typedOnTheWeb(inputId, `Please decline ${ref}, I can't make it`);

    expect(await decide(account, ref, "decline", 1, request.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("awaiting_host_approval");
  });

  it("declines nothing for a web message that starts with a channel prefix", async () => {
    const { account, inputId, ref, request } = await reviewerWrote("Please decline {ref}, I can't make it");
    // Typed in /app: no receipt carries this input.
    await db`update app.conversation_inputs set message = ${`[iMessage] Please decline ${ref}, I can't make it`}, client_input_id = ${randomUUID()} where id = ${inputId}`;

    expect(await decide(account, ref, "decline", 1, request.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("awaiting_host_approval");
  });

  it("declines nothing for a version that is not the current proposal", async () => {
    const { account, ref, request } = await reviewerWrote("Please decline {ref}, I can't make it");

    expect(await decide(account, ref, "decline", 2, request.requestId)).toMatchObject({ ok: false, error: { category: "stale_revision" } });
    expect(await decide({ ...account, callId: randomUUID() }, ref, "decline", null, request.requestId)).toMatchObject({ ok: false });
    expect(await stateOf(request.requestId)).toBe("awaiting_host_approval");
  });

  it("declines nothing once the request is closed", async () => {
    const { account, ref, request } = await reviewerWrote("Please decline {ref}, I can't make it");
    await db`update app.requests set state = 'withdrawn', closed_at = now() where id = ${request.requestId}`;

    expect(await decide(account, ref, "decline", 1, request.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("withdrawn");
  });
});

describe("the sample tutorial in words", () => {
  // The sample books nothing, so "approve the sample" needs neither its ref
  // nor the sample requester's exact name. Which request the words mean is the
  // assistant's to resolve (#623), so the real request is not decided here.
  it("finishes the sample for a message that names neither its ref nor its requester", async () => {
    const { request, sender } = await reviewerWrote("I can't take {ref}, decline it");
    await db`update app.host_settings set tutorial_offered = true where host_account_id = ${request.hostAccountId}`;
    const started = await asHost(db, request.hostAccountId, request.hostAccountId, chooseTutorialCommand("ko"), { start: true });
    expect(started).toMatchObject({ ok: true });
    const sampleId = (started as { result: { requestId: string } }).result.requestId;
    expect((await im.deliver({ sender, text: "샘플 요청 승인해줘" })).outcome).toBe("forwarded");
    const session = await sessionFor(request.hostAccountId, "host_setup", null);

    expect(await decide({ ...session.call, callId: randomUUID() }, requestRef(sampleId), "approve", 1, sampleId))
      .toMatchObject({ ok: true, result: { sample: true, finished: true } });
    const [sample] = await db<{ closed: boolean }[]>`select closed_at is not null as closed from app.requests where id = ${sampleId}`;
    expect(sample!.closed).toBe(true);
    expect(await db`select id from app.bookings where request_id = ${sampleId}`).toEqual([]);
    expect(await stateOf(request.requestId)).toBe("awaiting_host_approval");
  });
});

describe("cancelling a booked meeting in words (post-booking-changes)", () => {
  async function bookedAndWrote(text: string) {
    const wrote = await reviewerWrote(text);
    const approved = await asHost(db, wrote.request.hostAccountId, wrote.request.requestId, approveCommand, { version: 1 }, {
      expectedRevision: await revisionOf(db, wrote.request.requestId),
    });
    if (!approved.ok) throw new Error("approve failed");
    expect(await runBooking(db, bookingDeps(db, google), approved.result.bookingId)).toBe("completed");
    return wrote;
  }

  it("cancels the booked meeting for a message from iMessage, once", async () => {
    const { account, ref, request } = await bookedAndWrote("Please cancel the meeting {ref}");

    expect(await decide(account, ref, "cancel", 1, request.requestId)).toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("cancelled");

    expect(await decide({ ...account, callId: randomUUID() }, ref, "cancel", 1, request.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(request.requestId)).toBe("cancelled");
  });

  it("cancels nothing for a message typed on the web, or before anything is booked", async () => {
    const booked = await bookedAndWrote("Please cancel {ref}, something came up");
    await typedOnTheWeb(booked.inputId, `Please cancel ${booked.ref}, something came up`);
    expect(await decide(booked.account, booked.ref, "cancel", 1, booked.request.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(booked.request.requestId)).toBe("booked");

    const open = await reviewerWrote("Please cancel {ref}, something came up");
    expect(await decide(open.account, open.ref, "cancel", 1, open.request.requestId)).not.toMatchObject({ ok: true });
    expect(await stateOf(open.request.requestId)).toBe("awaiting_host_approval");
  });
});

describe("changing a booked meeting in words (post-booking-changes)", () => {
  it("reopens the booked meeting for a message from iMessage, keeping it booked", async () => {
    const { call, request } = await reviewerWrote("Can we move the meeting?");
    const approved = await asHost(db, request.hostAccountId, request.requestId, approveCommand, { version: 1 }, {
      expectedRevision: await revisionOf(db, request.requestId),
    });
    if (!approved.ok) throw new Error("approve failed");
    expect(await runBooking(db, bookingDeps(db, google), approved.result.bookingId)).toBe("completed");

    expect(await changeBookingForHostTool(db, call)).toMatchObject({ opened: true, message: expect.stringContaining("propose_shared_changes") });
    expect(await stateOf(request.requestId)).toBe("negotiating");
    const [booking] = await db<{ state: string }[]>`select state from app.bookings where id = ${approved.result.bookingId}`;
    expect(booking!.state).toBe("confirmed");
  });
});

describe("sharing or dismissing suggested changes in words", () => {
  it("shares the pending suggestion for a message from iMessage, once", async () => {
    const { call, request } = await reviewerWrote("Yes, send them the new time");
    const id = await suggest(request.hostAccountId, request.requestId, request.start);

    expect(await resolveChangesForTool(db, call, "share", { suggestionId: id })).toMatchObject({ done: true, message: expect.stringContaining("Submitted for checking") });
    expect(await suggestionState(id)).toBe("checking");

    const again = await resolveChangesForTool(db, { ...call, callId: randomUUID() }, "share", { suggestionId: id });
    expect(again).toMatchObject({ done: true, message: expect.stringContaining("already submitted for checking") });
    expect(await suggestionState(id)).toBe("checking");
  });

  it("dismisses the pending suggestion for a message from iMessage, once", async () => {
    const { call, request } = await reviewerWrote("Never mind, drop those");
    const id = await suggest(request.hostAccountId, request.requestId, request.start);

    expect(await resolveChangesForTool(db, call, "dismiss", { suggestionId: id })).toMatchObject({ done: true });
    expect(await suggestionState(id)).toBe("dismissed");
    expect(await resolveChangesForTool(db, { ...call, callId: randomUUID() }, "dismiss", { suggestionId: id })).toMatchObject({
      done: true,
      message: expect.stringContaining("already dismissed"),
    });
  });

  it("shares nothing for a message typed on the web", async () => {
    const { call, inputId, request } = await reviewerWrote("Send it");
    const id = await suggest(request.hostAccountId, request.requestId, request.start);
    await typedOnTheWeb(inputId, "Send it");

    expect(await resolveChangesForTool(db, call, "share", { suggestionId: id })).toMatchObject({ done: false, problem: expect.stringContaining("Share revised details") });
    expect(await resolveChangesForTool(db, call, "dismiss", { suggestionId: id })).toMatchObject({ done: false });
    expect(await suggestionState(id)).toBe("pending");
  });

  it("shares nothing for a suggestion that is not the current one", async () => {
    const { call, request } = await reviewerWrote("Send it");
    await suggest(request.hostAccountId, request.requestId, request.start);

    expect(await resolveChangesForTool(db, call, "share", { suggestionId: randomUUID() })).toMatchObject({
      done: false,
      problem: expect.stringContaining("not the current suggested changes"),
    });
  });

  it("shares nothing once the request is closed", async () => {
    const { call, request } = await reviewerWrote("Send it");
    const id = await suggest(request.hostAccountId, request.requestId, request.start);
    await db`update app.requests set state = 'withdrawn', closed_at = now() where id = ${request.requestId}`;

    expect(await resolveChangesForTool(db, call, "share", { suggestionId: id })).toMatchObject({ done: false, problem: expect.stringContaining("closed") });
    expect(await resolveChangesForTool(db, call, "dismiss", { suggestionId: id })).toMatchObject({ done: false });
    expect(await suggestionState(id)).toBe("pending");
  });
});

describe("intake in words", () => {
  it("pauses beside an open request, replays once, and preserves the request and binding", async () => {
    const { account: call, request } = await reviewerWrote("Pause new requests for now");
    const before = await readHostIntake(db, request.hostAccountId);
    const input = { accepting: false, expectedRevision: before!.revision };
    expect(await setIntakeForTool(db, call, input)).toMatchObject({ saved: true, accepting: false, revision: before!.revision + 1 });
    expect(await setIntakeForTool(db, call, input)).toMatchObject({ saved: true, accepting: false, revision: before!.revision + 1 });
    expect(await stateOf(request.requestId)).toBe("awaiting_host_approval");
    const [binding] = await db`select state from app.imessage_bindings where host_account_id = ${request.hostAccountId} and state = 'active'`;
    expect(binding).toBeDefined();
    expect(await setIntakeForTool(db, { ...call, callId: randomUUID() }, { accepting: true, expectedRevision: before!.revision })).toMatchObject({ saved: false, problem: "stale_revision" });
  });
});

describe("setup in words", () => {
  async function setupHostWrote(text: string) {
    const host = await seedHost(db, setupDeps, google);
    await prepareReviewableHost(db, host);
    const { sender } = await im.link(host.hostAccountId);
    expect((await im.deliver({ sender, text })).outcome).toBe("forwarded");
    const session = await sessionFor(host.hostAccountId, "host_setup", null);
    const state = await readSetupState(setupDeps, host.hostAccountId);
    return { ...session, host, reviewRef: settingsRef(state!.proposalHash) };
  }

  it("pauses from setup but refuses a message typed on the web", async () => {
    const { call, host, inputId } = await setupHostWrote("Pause new requests");
    expect(await setIntakeForTool(db, call, { accepting: false, expectedRevision: 0 })).toMatchObject({ saved: true, accepting: false });
    await typedOnTheWeb(inputId, "Resume new requests");
    expect(await setIntakeForTool(db, { ...call, callId: randomUUID() }, { accepting: true, expectedRevision: 1 })).toMatchObject({ saved: false });
    expect(await readHostIntake(db, host.hostAccountId)).toMatchObject({ accepting: false });
  });

  // A new host's preview of this week is their settings review, not an
  // informational image (host-onboarding-in-chat D9): the host may confirm it.
  it("accepts a new host's image of this week as first setup confirmation", async () => {
    const { call, host, reviewRef } = await setupHostWrote("Show this week");
    expect(await previewNextWeekForTool(setupDeps, { ...call, callId: randomUUID() }, { week: "this_week" })).toMatchObject({ queued: true });
    const [image] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "image" });
    await im.send(image!.id);
    expect(await confirmSettingsForTool(setupDeps, { ...call, callId: randomUUID() }, { reviewRef })).toMatchObject({ saved: true });
    expect(await saved(host.hostAccountId)).toBe(1);
  });

  async function saved(hostAccountId: string) {
    return (await db`select 1 from app.host_settings where host_account_id = ${hostAccountId}`).length;
  }

  it("saves the current settings review for a message from iMessage, once", async () => {
    const { call, host, reviewRef } = await setupHostWrote("Looks right, save it");

    expect(await previewNextWeekForTool(setupDeps, { ...call, callId: randomUUID() })).toMatchObject({ queued: true });
    const [image] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "image" });
    await im.send(image!.id);
    const confirmed = await confirmSettingsForTool(setupDeps, call, { reviewRef });
    expect(confirmed).toMatchObject({ saved: true, links: { booking: expect.stringMatching(/^https:\/\/findmeatime\.test\//) } });
    expect(await saved(host.hostAccountId)).toBe(1);

    const again = await confirmSettingsForTool(setupDeps, { ...call, callId: randomUUID() }, { reviewRef });
    expect(again).toMatchObject({ message: "These settings are already saved.", saved: true });
  });

  // KakaoTalk shows no picture, so its host confirms on /app (host-kakaotalk-channel
  // Q5). The tool says so at once, so the model does not read setup and retry (#704).
  it("saves nothing for a message from KakaoTalk and points to the web", async () => {
    const { call, host, inputId, reviewRef } = await setupHostWrote("Show this week");
    expect(await previewNextWeekForTool(setupDeps, { ...call, callId: randomUUID() }, { week: "this_week" })).toMatchObject({ queued: true });
    const [image] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "image" });
    await im.send(image!.id);
    await db`update app.imessage_bindings set channel = 'kakaotalk' where host_account_id = ${host.hostAccountId} and state = 'active'`;
    await db`
      update app.imessage_receipts set channel = 'kakaotalk'
      where id = (select client_input_id::uuid from app.conversation_inputs where id = ${inputId})
    `;
    await db`update app.conversation_inputs set message = '[KakaoTalk] 응' where id = ${inputId}`;

    const refused = await confirmSettingsForTool(setupDeps, { ...call, callId: randomUUID() }, { reviewRef });
    expect(refused).toMatchObject({ problem: expect.stringContaining("Do not call confirm_settings again"), saved: false });
    expect(refused.problem).toContain(`${setupDeps.appOrigin.replace(/\/+$/, "")}/app`);
    expect(await saved(host.hostAccountId)).toBe(0);
  });

  it("saves nothing for a message typed on the web", async () => {
    const { call, host, inputId, reviewRef } = await setupHostWrote("Save it");
    await typedOnTheWeb(inputId, "Save it");

    expect(await confirmSettingsForTool(setupDeps, call, { reviewRef })).toMatchObject({ problem: expect.stringContaining("Confirm and save"), saved: false });
    expect(await saved(host.hostAccountId)).toBe(0);
  });

  it("saves nothing for a review that is not the current one", async () => {
    const { call, host, reviewRef } = await setupHostWrote("Save it");

    expect(await confirmSettingsForTool(setupDeps, call, { reviewRef: "00000000" })).toMatchObject({
      problem: expect.stringContaining(`the current one is ${reviewRef}`),
      saved: false,
    });
    expect(await saved(host.hostAccountId)).toBe(0);
  });

  it("lists the host's requests in setup, on the web too (#138)", async () => {
    const { call, host, inputId } = await setupHostWrote("Do I have any requests?");
    await typedOnTheWeb(inputId, "Do I have any requests?");
    const request = await createTestRequest(db, { submitted: true, hostAccountId: host.hostAccountId });

    const listed = await listHostRequestsForSetupTool(setupDeps, call);
    expect(listed.requests).toEqual([expect.objectContaining({ ref: requestRef(request.requestId), state: expect.any(String) })]);
  });
});
