import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { requestRef } from "../../lib/server/imessage-commands";
import { approveProposalForTool, declineRequestForTool } from "../../lib/server/host-review-tools";
import { sessionIdHash } from "../../lib/server/model-limits";
import { settingsRef } from "../../lib/server/request-ref";
import { readSetupState } from "../../lib/server/setup";
import { confirmSettingsForTool, disconnectCalendarForTool, previewNextWeekForTool, sendScheduleImageForTool } from "../../lib/server/setup-channel-tools";
import { setIntakeForTool } from "../../lib/server/host-intake-tools";
import { readHostIntake } from "../../lib/server/host-intake";
import { type AgreedRequest, agreedRequest } from "./support/booking";
import { testDatabase } from "./support/database";
import { type FakeGoogle, startFakeGoogle } from "./support/fake-google";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { smsGateEvents } from "./support/fake-sms-gate";
import { imessageHarness } from "./support/imessage";
import { testNotices, testTokenKey } from "./support/requests";
import { newSmsNumber, setGatewaySeen, smsSenderHash } from "./support/sms";
import { prepareReviewableHost, seedHost, setupDependencies } from "./support/setup-host";

// Decisions by SMS name the reference (sms-channel task 4.4, D14): from a
// linked SMS chat, approve_proposal, decline_request and confirm_settings act
// only when the host's text carries the exact current reference, and otherwise
// change nothing and give the exact text to send. A schedule picture asked for
// by SMS is answered in words (task 4.5).

const db = testDatabase();
let photon: FakePhoton;
let google: FakeGoogle;
let setupDeps: ReturnType<typeof setupDependencies>;
const im = imessageHarness(db, () => photon, { receipt: () => ({ setup: setupDeps }) });

beforeAll(async () => {
  photon = await startFakePhoton();
  google = await startFakeGoogle();
  const setup = setupDependencies(db, google);
  setupDeps = { ...setup, calendar: { ...setup.calendar, tokenKeys: [testTokenKey, setup.tokenKey] } };
});

afterAll(async () => {
  await photon.close();
  await google.close();
  await db.end();
});

beforeEach(async () => {
  await setGatewaySeen(db, 0);
});

// The account session answering the host's latest SMS, as the runtime would have started it.
async function sessionFor(hostAccountId: string, requestId: string | null) {
  const [discussion] = await db<{ id: string }[]>`
    select id from app.discussions
    where principal_type = 'host_account' and principal_id = ${hostAccountId} and audience = 'host_setup' and request_id is null
  `;
  const [input] = await db<{ id: string }[]>`select id from app.conversation_inputs where discussion_id = ${discussion!.id} order by accepted_at desc limit 1`;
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
  const attributes: Record<string, string> = { audience: "host_setup", discussionId: discussion!.id, generation: "1" };
  if (requestId) attributes.requestId = requestId;
  return { auth: { attributes, principalId: hostAccountId, principalType: "user" as const }, callId: randomUUID(), sessionId, ...(requestId ? { requestId } : {}) };
}

async function textedAbout(request: AgreedRequest, number: string, text: string) {
  expect((await im.deliverSms(smsGateEvents.received({ message: text, sender: number })))?.outcome).toBe("forwarded");
  return sessionFor(request.hostAccountId, request.requestId) as Promise<Parameters<typeof approveProposalForTool>[1]>;
}

async function stateOf(requestId: string) {
  const [row] = await db<{ state: string }[]>`select state from app.requests where id = ${requestId}`;
  return row!.state;
}

describe("decisions by SMS", () => {
  it("approves nothing for 'yes, book it', and gives the exact text with the reference", async () => {
    const request = await agreedRequest(db, google);
    const number = newSmsNumber();
    await im.linkSms(request.hostAccountId, number);
    const call = await textedAbout(request, number, "yes, book it");
    const ref = `${requestRef(request.requestId)}-1`;

    const refused = await approveProposalForTool(db, call, { version: 1 });
    expect(refused).toMatchObject({ approved: false, problem: expect.stringContaining(`approve ${ref}`) });
    expect(await stateOf(request.requestId)).toBe("awaiting_host_approval");

    const declined = await declineRequestForTool(db, { ...call, callId: randomUUID() }, { excludedDates: [], version: 1 });
    expect(declined).toMatchObject({ declined: false, problem: expect.stringContaining(`decline ${ref}`) });
    expect(await stateOf(request.requestId)).toBe("awaiting_host_approval");
  });

  it("approves with the reference, alone or in the host's words", async () => {
    const request = await agreedRequest(db, google);
    const number = newSmsNumber();
    await im.linkSms(request.hostAccountId, number);
    const ref = `${requestRef(request.requestId)}-1`;
    const call = await textedAbout(request, number, `ok approve ${ref.toLowerCase()} please`);
    expect(await approveProposalForTool(db, call, { version: 1 })).toMatchObject({ approved: true });
  });

  it("declines with the reference in the host's words", async () => {
    const request = await agreedRequest(db, google);
    const number = newSmsNumber();
    await im.linkSms(request.hostAccountId, number);
    const call = await textedAbout(request, number, `Please decline ${requestRef(request.requestId)}-1, I'm away`);
    const declined = await declineRequestForTool(db, call, { excludedDates: [], version: 1 }, () => testNotices);
    expect(declined, JSON.stringify(declined)).toMatchObject({ declined: true });
    expect(await stateOf(request.requestId)).toBe("declined");
  });
});

describe("settings by SMS", () => {
  async function setupHostTexted(text: (ref: string) => string) {
    const host = await seedHost(db, setupDeps, google);
    await prepareReviewableHost(db, host);
    const number = newSmsNumber();
    await im.linkSms(host.hostAccountId, number);
    const reviewRef = settingsRef((await readSetupState(setupDeps, host.hostAccountId))!.proposalHash);
    expect((await im.deliverSms(smsGateEvents.received({ message: text(reviewRef), sender: number })))?.outcome).toBe("forwarded");
    const call = await sessionFor(host.hostAccountId, null);
    // The slot preview goes out as text by SMS, and counts as delivered.
    expect(await previewNextWeekForTool(setupDeps, { ...call, callId: randomUUID() })).toMatchObject({ queued: true });
    const [image] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "image" });
    await im.send(image!.id);
    return { call, host, number, reviewRef };
  }

  async function saved(hostAccountId: string) {
    return (await db`select 1 from app.host_settings where host_account_id = ${hostAccountId}`).length;
  }

  it("saves nothing for 'confirm my settings' and names the exact text", async () => {
    const { call, host, reviewRef } = await setupHostTexted(() => "confirm my settings");
    const refused = await confirmSettingsForTool(setupDeps, call, { reviewRef });
    expect(refused).toMatchObject({ problem: expect.stringContaining(`confirm ${reviewRef}`), saved: false });
    expect(await saved(host.hostAccountId)).toBe(0);
  });

  it("saves the review named by its reference, and sent the preview as text", async () => {
    const { call, host, number, reviewRef } = await setupHostTexted((ref) => `Looks right, confirm ${ref} please`);
    expect(await confirmSettingsForTool(setupDeps, call, { reviewRef })).toMatchObject({ saved: true });
    expect(await saved(host.hostAccountId)).toBe(1);
    const previews = im.smsSends.filter((send) => send.recipient === number && send.text.includes("/app"));
    expect(previews.length).toBeGreaterThan(0);
  });

  it("pauses nothing and keeps the calendar for a text that may be forged", async () => {
    const { call, host } = await setupHostTexted(() => "pause new requests and disconnect my calendar");
    expect(await setIntakeForTool(db, { ...call, callId: randomUUID() }, { accepting: false, expectedRevision: 0 })).toMatchObject({ saved: false });
    expect(await readHostIntake(db, host.hostAccountId)).not.toMatchObject({ accepting: false });
    expect(await disconnectCalendarForTool(setupDeps, { ...call, callId: randomUUID() })).toMatchObject({ disconnected: false, problem: expect.stringContaining("findmeatime.com/app") });
    const [grant] = await db<{ count: number }[]>`select count(*)::int as count from app.provider_grants where host_account_id = ${host.hostAccountId}`;
    expect(grant!.count).toBeGreaterThan(0);
  });

  it("answers a schedule picture by SMS in words, sending nothing", async () => {
    const { call, host } = await setupHostTexted(() => "show this week as an image");
    expect(await sendScheduleImageForTool(setupDeps, { ...call, callId: randomUUID() })).toMatchObject({ problem: expect.stringContaining("in words"), queued: false });
    expect(await im.outbox({ hostAccountId: host.hostAccountId, kind: "schedule_image" })).toHaveLength(0);
    expect(await db`select id from app.imessage_outbox where recipient_hash = ${smsSenderHash(newSmsNumber())}`).toHaveLength(0);
  });
});
