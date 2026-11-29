import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCalendarAnalysisHandler, hoursSuggestion } from "../../lib/server/analysis";
import { readCalendarRoles } from "../../lib/server/calendar-roles";
import { TUTORIAL_TEXT } from "../../lib/contracts/host-tutorial";
import { SETUP_OVERVIEW } from "../../lib/contracts/setup-progress";
import { channelReplies } from "../../lib/server/channel-texts";
import { runCommand } from "../../lib/server/commands";
import { createImessageNoticeHandler } from "../../lib/server/imessage-notice-job";
import { IMESSAGE_NOTICE_JOB } from "../../lib/server/imessage-notices";
import { finishSampleForTool, readRequestForHostTool } from "../../lib/server/host-review-tools";
import { listHostRequests } from "../../lib/server/host-requests";
import { resumeImessageOnboarding } from "../../lib/server/imessage-links";
import { computeSetupProposal } from "../../lib/server/setup";
import { chooseTutorialForTool, confirmSettingsForTool, previewNextWeekForTool, setCalendarRolesForTool } from "../../lib/server/setup-channel-tools";
import { changeSettingsFromRequestForTool, draftSettingsForTool, modelProjection, readSettingsFromRequestForTool, readSetupStateForTool, type SetupToolCall } from "../../lib/server/setup-tools";
import { settingsRef } from "../../lib/server/request-ref";
import { readSetupState } from "../../lib/server/setup";
import { testDatabase } from "./support/database";
import { startFakeGoogle, type FakeGoogle } from "./support/fake-google";
import { startFakePhoton, type FakePhoton } from "./support/fake-photon";
import { imessageHarness } from "./support/imessage";
import { runJob, testTokenKey } from "./support/requests";
import { seedHost, setupDependencies, type SeededHost } from "./support/setup-host";
import { setUpManuallyCommand } from "../../lib/server/analysis";

const db = testDatabase();
let google: FakeGoogle;
let photon: FakePhoton;
let deps: ReturnType<typeof setupDependencies>;
const im = imessageHarness(db, () => photon, { receipt: () => ({ setup: deps }) });

beforeAll(async () => {
  google = await startFakeGoogle();
  photon = await startFakePhoton();
  const setup = setupDependencies(db, google);
  deps = { ...setup, calendar: { ...setup.calendar, tokenKeys: [setup.tokenKey, testTokenKey] } };
});
afterAll(async () => { await google.close(); await photon.close(); await db.end(); });

async function turn(host: SeededHost, sender: string, text: string, channel: "imessage" | "whatsapp" = "imessage"): Promise<SetupToolCall> {
  expect((await im.deliver({ sender, text, channel })).outcome).toBe("forwarded");
  const [input] = await db<{ id: string }[]>`select id from app.conversation_inputs where discussion_id = ${host.discussionId} order by accepted_at desc, id desc limit 1`;
  await db`update app.agent_sessions set current_input_id = ${input!.id} where session_id = ${host.sessionId}`;
  return { auth: { principalId: host.hostAccountId, principalType: "user", attributes: { audience: "host_setup" } }, sessionId: host.sessionId, callId: randomUUID() };
}

async function analysisJob(host: SeededHost) {
  const [job] = await db<{ id: string }[]>`select j.id from app.jobs j join app.calendar_analyses a on a.id::text = j.payload ->> 'analysisId' where a.host_account_id = ${host.hostAccountId} order by a.created_at desc limit 1`;
  return job!.id;
}
const handler = () => createCalendarAnalysisHandler(() => ({ config: deps.calendar.config, tokenKeys: deps.calendar.tokenKeys }));

async function reviewable(channel: "imessage" | "whatsapp" = "imessage") {
  const host = await seedHost(db, deps, google, { displayName: "Host" });
  const { sender } = await im.link(host.hostAccountId, undefined, channel);
  const call = await turn(host, sender, "Online only, please", channel);
  const commandDeps = { db, authenticate: async () => ({ kind: "host_account" as const, id: host.hostAccountId }) };
  expect((await runCommand(commandDeps, setUpManuallyCommand, { input: {}, resourceId: host.hostAccountId, retryKey: randomUUID() })).ok).toBe(true);
  const state = await readSetupStateForTool(deps, call);
  expect(await draftSettingsForTool(deps, { ...call, callId: randomUUID() }, { expectedRevision: state.draftRevision, values: { meetingMode: { source: "stated", value: "online" } } })).toMatchObject({ changed: true });
  return { host, sender, call, channel };
}

async function sendPreview(call: SetupToolCall, host: SeededHost, changeSummary?: string) {
  const result = await previewNextWeekForTool(deps, { ...call, callId: randomUUID() }, { changeSummary });
  expect(result).toMatchObject({ queued: true, reviewRef: expect.any(String), ranges: expect.stringContaining(":") });
  const [image] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "image" });
  expect(image).toBeDefined();
  await im.send(image!.id, { ...im.sendDeps(), tokenKeys: deps.calendar.tokenKeys });
  return image!.id;
}

describe("default calendar roles", () => {
  it.each(["imessage", "whatsapp"] as const)("saves a writable primary when the %s code links and publishes analysis", async channel => {
    const host = await seedHost(db, deps, google);
    await im.link(host.hostAccountId, undefined, channel);
    expect(await readCalendarRoles(db, host.hostAccountId)).toMatchObject({ revision: 1, bookingCalendar: { id: host.primaryId }, conflictCalendars: [{ id: host.primaryId }] });
    expect(await analysisJob(host)).toBeTruthy();
    const [welcome] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "linked" });
    const { sent } = await im.send(welcome!.id);
    expect(sent[0]?.content).toMatchObject({ kind: "text", text: `${SETUP_OVERVIEW.en}\n${channelReplies("en").onboarding.rolesDefault("Me", ["Team"])}` });
  });

  it("asks for roles for a read-only primary without choosing another calendar", async () => {
    const host = await seedHost(db, deps, google, { calendars: [{ id: "readonly", summary: "Shared", primary: true, accessRole: "reader" }] });
    await im.link(host.hostAccountId);
    expect(await readCalendarRoles(db, host.hostAccountId)).toBeNull();
    const [welcome] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "linked" });
    expect((await im.send(welcome!.id)).sent[0]?.content).toMatchObject({ text: `${SETUP_OVERVIEW.en}\n${channelReplies("en").onboarding.rolesNeeded}` });
  });

  it("links and asks for roles when the grant cannot be decrypted", async () => {
    const host = await seedHost(db, setupDependencies(db, google), google);
    await im.link(host.hostAccountId);
    expect(await im.bindingOf(host.hostAccountId)).toMatchObject({ state: "active" });
    expect(await readCalendarRoles(db, host.hostAccountId)).toBeNull();
    const [welcome] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "linked" });
    expect((await im.send(welcome!.id)).sent[0]?.content).toMatchObject({ text: `${SETUP_OVERVIEW.en}\n${channelReplies("en").onboarding.rolesNeeded}` });

    await resumeImessageOnboarding(db, testTokenKey, host.hostAccountId, "unreadable-grant", deps.calendar);
    const [resume] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "command" });
    expect((await im.send(resume!.id)).sent[0]?.content).toMatchObject({ text: channelReplies("en").onboarding.rolesNeeded });
    expect(await readCalendarRoles(db, host.hostAccountId)).toBeNull();
  });

  it("defaults on return from Google and replays once", async () => {
    const host = await seedHost(db, deps, google, { calendar: false });
    await im.link(host.hostAccountId);
    // Install the grant exactly as consent does, then return through the callback helper.
    const { recordGoogleGrant } = await import("../../lib/server/provider-grants");
    const { GOOGLE_CALENDAR_SCOPES } = await import("../../lib/contracts/google-scopes");
    await recordGoogleGrant(db, deps.tokenKey, { hostAccountId: host.hostAccountId, refreshToken: host.refreshToken, grantedScopes: [...GOOGLE_CALENDAR_SCOPES] });
    google.setFixture(host.refreshToken, { calendars: host.calendars, events: {} });
    for (let attempt = 0; attempt < 2; attempt++) await resumeImessageOnboarding(db, testTokenKey, host.hostAccountId, "same-code", deps.calendar);
    expect((await readCalendarRoles(db, host.hostAccountId))?.revision).toBe(1);
    const rows = await db`select id from app.imessage_outbox where host_account_id = ${host.hostAccountId} and dedupe_key like 'google-return:%'`;
    expect(rows).toHaveLength(1);
    // The return names the other calendar it could also check, once (issue #361).
    expect((await im.send(rows[0]!.id as string)).sent[0]?.content).toMatchObject({ text: channelReplies("en").onboarding.rolesDefault("Me", ["Team"]) });
  });
});

describe("calendar roles in words", () => {
  it("adds a live calendar but refuses a read-only destination and a web turn", async () => {
    const { host, sender } = await reviewable();
    const call = await turn(host, sender, "Check Team as well");
    const state = modelProjection((await readSetupState(deps, host.hostAccountId, { includeCalendars: true }))!);
    const calendars = state.calendar.calendars!;
    const primary = { index: 0, name: calendars[0]!.name };
    const shared = { index: 1, name: calendars[1]!.name };
    expect(await setCalendarRolesForTool(deps, call, { conflictCalendars: [primary, shared], bookingCalendar: primary })).toMatchObject({ saved: true });
    expect((await readCalendarRoles(db, host.hostAccountId))?.conflictCalendars).toHaveLength(2);
    const revision = (await readCalendarRoles(db, host.hostAccountId))!.revision;
    expect(await setCalendarRolesForTool(deps, { ...call, callId: randomUUID() }, { conflictCalendars: [primary], bookingCalendar: shared })).toMatchObject({ saved: false });
    expect((await readCalendarRoles(db, host.hostAccountId))?.revision).toBe(revision);
    await db`update app.agent_sessions set current_input_id = null where session_id = ${host.sessionId}`;
    expect(await setCalendarRolesForTool(deps, { ...call, callId: randomUUID() }, { conflictCalendars: [primary], bookingCalendar: primary })).toMatchObject({ saved: false });
  });
});

describe("hours question", () => {
  it.each(["en", "ko"] as const)("sends once in %s when done, including a replay", async language => {
    const host = await seedHost(db, deps, google);
    const { sender } = await im.link(host.hostAccountId);
    await turn(host, sender, language === "ko" ? "안녕하세요" : "Hello");
    const jobId = await analysisJob(host);
    await runJob(db, jobId, handler());
    await db`update app.calendar_analyses set state = 'pending', evidence = null, completed_at = null where host_account_id = ${host.hostAccountId}`;
    await db`update app.jobs set state = 'pending', completed_at = null where id = ${jobId}`;
    await runJob(db, jobId, handler());
    const notices = await db<{ id: string }[]>`select id from app.imessage_outbox where host_account_id = ${host.hostAccountId} and dedupe_key like 'onboarding-hours:%'`;
    expect(notices).toHaveLength(1);
    expect((await im.send(notices[0]!.id, { ...im.sendDeps(), tokenKeys: deps.calendar.tokenKeys })).sent[0]?.content).toMatchObject({ text: channelReplies(language).onboarding.hoursQuestion(hoursSuggestion(null)) });
  });

  it("sends the inferred hours after a completed scan of located appointments", async () => {
    const host = await seedHost(db, deps, google);
    await im.link(host.hostAccountId);
    google.setFixture(host.refreshToken, { calendars: host.calendars, events: { [host.primaryId]: [2, 3, 4, 5, 6].map(day => ({
      id: `appointment-${day}`, start: { dateTime: `2026-11-0${day}T00:30:00Z` }, end: { dateTime: `2026-11-0${day}T12:30:00Z` }, location: "Station",
    })) } });
    await runJob(db, await analysisJob(host), handler());
    const [notice] = await db<{ id: string }[]>`select id from app.imessage_outbox where host_account_id = ${host.hostAccountId} and dedupe_key like 'onboarding-hours:%'`;
    const content = (await im.send(notice!.id, { ...im.sendDeps(), tokenKeys: deps.calendar.tokenKeys })).sent[0]?.content;
    expect(content).toMatchObject({ text: expect.stringContaining("Calendar meeting pattern") });
    expect(content).toMatchObject({ text: expect.stringContaining("Shall I set your meeting hours") });
  });

  it("uses the starter default after a failed analysis", async () => {
    const host = await seedHost(db, deps, google);
    await im.link(host.hostAccountId);
    await db`update app.provider_grants set invalidated_at = now() where host_account_id = ${host.hostAccountId}`;
    await runJob(db, await analysisJob(host), handler());
    const [notice] = await db<{ id: string }[]>`select id from app.imessage_outbox where host_account_id = ${host.hostAccountId} and dedupe_key like 'onboarding-hours:%'`;
    expect(notice).toBeDefined();
    expect((await im.send(notice!.id, { ...im.sendDeps(), tokenKeys: deps.calendar.tokenKeys })).sent[0]?.content).toMatchObject({ text: channelReplies("en").onboarding.hoursQuestion(hoursSuggestion(null)) });
  });
});

describe("slot preview and acceptance", () => {
  it.each(["imessage", "whatsapp"] as const)("sends %s image data through the stand-in and accepts stated answers only after delivery", async channel => {
    const { host, sender, call } = await reviewable(channel);
    const ref = settingsRef((await computeSetupProposal(db, host.hostAccountId))!.proposalHash);
    expect(await confirmSettingsForTool(deps, { ...call, callId: randomUUID() }, { reviewRef: ref })).toMatchObject({ saved: false });
    await sendPreview(call, host, `I recorded online meetings. ${randomUUID()}`);
    const image = photon.sends.find(send => send.content.kind === "image" && send.content.preview.reviewRef === ref && send.channel === channel);
    expect(image?.content).toMatchObject({ kind: "image", language: "en", preview: { meetingMode: "online", reviewRef: ref, days: expect.any(Array) } });
    expect(image?.content).toMatchObject({ summary: expect.stringMatching(/^4\/4 · Open times\nI recorded online meetings\. \[removed credential\][\s\S]*Shall I open these settings for booking\?$/) });
    const [reply] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "turn" });
    expect(reply!.state).toBe("waiting");
    expect(await im.send(reply!.id)).toEqual({ result: "completed", sent: [] });
    const yes = await turn(host, sender, "Yes, open those", channel);
    expect((await im.outbox({ hostAccountId: host.hostAccountId, kind: "turn" })).map(row => row.state).sort()).toEqual(["suppressed", "waiting"]);
    expect(await confirmSettingsForTool(deps, yes, { reviewRef: ref })).toMatchObject({
      saved: true,
      links: { booking: expect.any(String) },
      tutorialOffer: TUTORIAL_TEXT.en.offer,
    });
    const [draft] = await db<{ accepted: boolean }[]>`select (fields -> 'meetingMode' ->> 'accepted')::boolean as accepted from app.setup_drafts where host_account_id = ${host.hostAccountId}`;
    expect(draft!.accepted).toBe(true);

    const accepted = await turn(host, sender, "Yes, I'd like to try the tutorial", channel);
    expect(await chooseTutorialForTool(deps, accepted, { start: true })).toMatchObject({ started: true });
    const [sample] = await listHostRequests(db, host.hostAccountId);
    expect(sample).toMatchObject({ sample: true, state: "awaiting_host_approval" });
    const requestId = sample!.requestId;
    const [job] = await db<{ id: string }[]>`
      select id from app.jobs where kind = ${IMESSAGE_NOTICE_JOB} and payload ->> 'requestId' = ${requestId}
    `;
    await runJob(db, job!.id, createImessageNoticeHandler(() => ({ db, origin: deps.appOrigin, tokenKey: testTokenKey, tokenKeys: [testTokenKey] })));
    const [notice] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "notice" });
    expect((await im.send(notice!.id)).sent[0]?.content).toMatchObject({ text: expect.stringContaining("Sample request") });

    expect((await im.deliver({ sender, text: "Can we move it to the other time?", channel })).outcome).toBe("forwarded");
    const [session] = await db<{ session_id: string }[]>`
      select s.session_id from app.agent_sessions s join app.discussions d on d.id = s.discussion_id
      where d.request_id = ${requestId} and s.state = 'active'
    `;
    const review = {
      auth: { principalId: host.hostAccountId, principalType: "user" as const, attributes: { audience: "host_review", requestId } },
      sessionId: session!.session_id,
      callId: randomUUID(),
    };
    expect(await readRequestForHostTool(db, review)).toMatchObject({ sample: true, details: { windows: expect.arrayContaining([expect.any(String)]) } });
    expect(await finishSampleForTool(db, review, { action: "change" })).toMatchObject({
      finished: true,
      message: "You requested changes to the sample. This was practice. No calendar event was created and no guest was notified.",
    });
    expect(await listHostRequests(db, host.hostAccountId)).toEqual([]);
    expect(await db`select id from app.bookings where request_id = ${requestId}`).toEqual([]);
  });

  it("saves a ready host's change in words at once, with no second approval", async () => {
    const { host, sender, call } = await reviewable();
    const ref = settingsRef((await computeSetupProposal(db, host.hostAccountId))!.proposalHash);
    await sendPreview(call, host);
    const yes = await turn(host, sender, "Yes, open those");
    expect(await confirmSettingsForTool(deps, yes, { reviewRef: ref })).toMatchObject({ saved: true });

    const change = await turn(host, sender, "금요일은 13시부터 18시까지만");
    const current = await readSetupStateForTool(deps, change);
    const friday = { weekday: "friday", start: "13:00", end: "18:00" } as const;
    const others = (["monday", "tuesday", "wednesday", "thursday"] as const).map(weekday => ({ weekday, start: "10:00", end: "18:00" }));
    const result = await draftSettingsForTool(deps, change, { expectedRevision: current.draftRevision, values: { weeklyWindows: { source: "stated", value: [...others, friday] } } });
    expect(result).toMatchObject({ saved: true, savedChange: "saved", state: { pendingChanges: false, ready: true } });

    const [saved] = await db<{ windows: { weekday: string; start: string; end: string }[] }[]>`select settings -> 'weeklyWindows' as windows from app.host_settings where host_account_id = ${host.hostAccountId}`;
    expect(saved!.windows.filter(window => window.weekday === "friday")).toEqual([friday]);

    // The image of saved settings says guests can book them, not whether to open them.
    expect(await previewNextWeekForTool(deps, { ...change, callId: randomUUID() })).toMatchObject({ queued: true });
    const image = (await im.outbox({ hostAccountId: host.hostAccountId, kind: "image" })).at(-1);
    await im.send(image!.id, { ...im.sendDeps(), tokenKeys: deps.calendar.tokenKeys });
    expect(photon.sends.at(-1)?.content).toMatchObject({ kind: "image", preview: { saved: true }, summary: expect.stringMatching(/(?:Guests can book available times now\.|지금 게스트가 가능한 시간으로 예약할 수 있어요\.)$/) });
  });

  it("saves a preferred place change from a request's conversation at once (#367)", async () => {
    const { host, sender, call } = await reviewable();
    const ref = settingsRef((await computeSetupProposal(db, host.hostAccountId))!.proposalHash);
    await sendPreview(call, host);
    const yes = await turn(host, sender, "Yes, open those");
    expect(await confirmSettingsForTool(deps, yes, { reviewRef: ref })).toMatchObject({ saved: true });

    // The sample request's summary moves the linked conversation to that request.
    const accepted = await turn(host, sender, "Yes, I'd like to try the tutorial");
    expect(await chooseTutorialForTool(deps, accepted, { start: true })).toMatchObject({ started: true });
    const [sample] = await listHostRequests(db, host.hostAccountId);
    const [job] = await db<{ id: string }[]>`select id from app.jobs where kind = ${IMESSAGE_NOTICE_JOB} and payload ->> 'requestId' = ${sample!.requestId}`;
    await runJob(db, job!.id, createImessageNoticeHandler(() => ({ db, origin: deps.appOrigin, tokenKey: testTokenKey, tokenKeys: [testTokenKey] })));

    expect((await im.deliver({ sender, text: "I meet in person now. Change my preferred meeting location to Gangnam, I go by transit" })).outcome).toBe("forwarded");
    const [session] = await db<{ session_id: string; discussion_id: string }[]>`
      select s.session_id, s.discussion_id from app.agent_sessions s join app.discussions d on d.id = s.discussion_id
      where d.request_id = ${sample!.requestId} and s.state = 'active'
    `;
    // The turn answers the host's latest message, as the runtime sets it.
    const [input] = await db<{ id: string }[]>`select id from app.conversation_inputs where discussion_id = ${session!.discussion_id} order by accepted_at desc, id desc limit 1`;
    await db`update app.agent_sessions set current_input_id = ${input!.id} where session_id = ${session!.session_id}`;
    const review = {
      auth: { principalId: host.hostAccountId, principalType: "user" as const, attributes: { audience: "host_review", requestId: sample!.requestId } },
      sessionId: session!.session_id,
      callId: randomUUID(),
    };

    const current = await readSettingsFromRequestForTool(deps, review);
    expect(current).toMatchObject({ ready: true, draftRevision: expect.any(Number) });
    const result = await changeSettingsFromRequestForTool(deps, { ...review, callId: randomUUID() }, {
      expectedRevision: (current as { draftRevision: number }).draftRevision,
      values: {
        location: { source: "stated", value: { kind: "places", areas: ["Gangnam"], venue: null } },
        meetingMode: { source: "stated", value: "in_person" },
        travelMode: { source: "stated", value: "transit" },
      },
    });
    expect(result).toMatchObject({ saved: true, savedChange: "saved", state: { pendingChanges: false, ready: true } });
    const [saved] = await db<{ location: unknown; mode: string }[]>`
      select settings -> 'location' as location, settings ->> 'meetingMode' as mode from app.host_settings where host_account_id = ${host.hostAccountId}
    `;
    expect(saved).toEqual({ location: { kind: "places", areas: ["Gangnam"], venue: null }, mode: "in_person" });

    // The same words typed on the web change nothing: the host uses Settings there.
    await db`update app.conversation_inputs set client_input_id = ${randomUUID()} where id = ${input!.id}`;
    const web = await changeSettingsFromRequestForTool(deps, { ...review, callId: randomUUID() }, {
      expectedRevision: (current as { draftRevision: number }).draftRevision + 1,
      values: { location: { source: "stated", value: { kind: "places", areas: ["Mapo"], venue: null } } },
    });
    expect(web).toMatchObject({ saved: false, problem: expect.stringContaining("Settings") });
    expect(await readSettingsFromRequestForTool(deps, review)).toMatchObject({ saved: false });
  });

  it("leaves first-time setup to the host's own save", async () => {
    const { host, call } = await reviewable();
    const state = await readSetupStateForTool(deps, call);
    const result = await draftSettingsForTool(deps, { ...call, callId: randomUUID() }, { expectedRevision: state.draftRevision, values: { durationMinutes: { source: "stated", value: 45 } } });
    expect(result).toMatchObject({ saved: true, savedChange: "not_ready" });
    expect(await db`select host_account_id from app.host_settings where host_account_id = ${host.hostAccountId}`).toHaveLength(0);
  });

  it("blocks an unsent preview, a changed place after an image, and all three actions from a web turn", async () => {
    const { host, sender, call } = await reviewable();
    const state = await readSetupStateForTool(deps, call);
    await draftSettingsForTool(deps, { ...call, callId: randomUUID() }, { expectedRevision: state.draftRevision, values: {
      meetingMode: { value: "in_person", source: "stated" }, location: { value: { kind: "places", areas: ["강남역"], venue: null }, source: "stated" }, travelMode: { value: "transit", source: "stated" },
    } });
    const ref = settingsRef((await computeSetupProposal(db, host.hostAccountId))!.proposalHash);
    expect(await previewNextWeekForTool(deps, { ...call, callId: randomUUID() })).toMatchObject({ queued: true });
    expect(await confirmSettingsForTool(deps, { ...call, callId: randomUUID() }, { reviewRef: ref })).toMatchObject({ saved: false });
    const [image] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "image" });
    await im.send(image!.id, { ...im.sendDeps(), tokenKeys: deps.calendar.tokenKeys });
    const change = await turn(host, sender, "Use 역삼역 instead");
    const current = await readSetupStateForTool(deps, change);
    await draftSettingsForTool(deps, change, { expectedRevision: current.draftRevision, values: { location: { value: { kind: "places", areas: ["역삼역"], venue: null }, source: "stated" } } });
    const changedRef = settingsRef((await computeSetupProposal(db, host.hostAccountId))!.proposalHash);
    expect(changedRef).not.toBe(ref);
    expect(await confirmSettingsForTool(deps, { ...change, callId: randomUUID() }, { reviewRef: changedRef })).toMatchObject({ saved: false });
    await db`update app.agent_sessions set current_input_id = null where session_id = ${host.sessionId}`;
    expect(await previewNextWeekForTool(deps, { ...change, callId: randomUUID() })).toMatchObject({ queued: false });
    expect(await confirmSettingsForTool(deps, { ...change, callId: randomUUID() }, { reviewRef: changedRef })).toMatchObject({ saved: false });
    expect(await db`select host_account_id from app.host_settings where host_account_id = ${host.hostAccountId}`).toHaveLength(0);
  });
});
