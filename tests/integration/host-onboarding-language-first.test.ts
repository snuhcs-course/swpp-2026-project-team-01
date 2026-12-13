import { randomUUID } from "node:crypto";
import { readSetupStateForTool } from "../../lib/server/setup-tools";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCalendarAnalysisHandler } from "../../lib/server/analysis";
import { hostConversationLanguage } from "../../lib/server/channel-language";
import { channelReplies } from "../../lib/server/channel-texts";
import { firstCalendarStepKey, HOST_LANGUAGE_QUESTION, HOST_ONBOARDING_WELCOME } from "../../lib/server/host-onboarding-language";
import { SETUP_OVERVIEW } from "../../lib/contracts/setup-progress";
import { resumeImessageOnboarding } from "../../lib/server/imessage-links";
import { testDatabase } from "./support/database";
import { startFakeGoogle, type FakeGoogle } from "./support/fake-google";
import { startFakePhoton, type FakePhoton } from "./support/fake-photon";
import { imessageHarness } from "./support/imessage";
import { runJob, testTokenKey } from "./support/requests";
import { seedHost, setupDependencies } from "./support/setup-host";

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
afterAll(async () => { await google?.close(); await photon?.close(); await db.end(); });

describe("language before host onboarding", () => {
  it("holds a completed scan and Google return, then starts in Korean after the choice", async () => {
    const host = await seedHost(db, deps, google, { newConversation: true });
    const { sender } = await im.link(host.hostAccountId);
    const [welcome] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "linked" });
    expect((await im.send(welcome!.id)).sent[0]?.content).toMatchObject({ text: HOST_ONBOARDING_WELCOME });

    const [job] = await db<{ id: string }[]>`select j.id from app.jobs j join app.calendar_analyses a on a.id::text = j.payload ->> 'analysisId' where a.host_account_id = ${host.hostAccountId}`;
    await runJob(db, job!.id, createCalendarAnalysisHandler(() => ({ config: deps.calendar.config, tokenKeys: deps.calendar.tokenKeys })));
    expect(await db`select id from app.imessage_outbox where host_account_id = ${host.hostAccountId} and dedupe_key like 'onboarding-hours:%'`).toHaveLength(0);
    await resumeImessageOnboarding(db, testTokenKey, host.hostAccountId, "waiting-language", deps.calendar);
    expect(await im.outbox({ hostAccountId: host.hostAccountId, kind: "command" })).toHaveLength(0);

    expect((await im.deliver({ sender, text: "setup" })).outcome).toBe("replied");
    const [question] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "command" });
    expect((await im.send(question!.id)).sent[0]?.content).toMatchObject({ text: HOST_LANGUAGE_QUESTION });
    expect(await im.inputsOf(host.hostAccountId)).toHaveLength(0);

    const answer = await im.deliver({ sender, text: "Korean" });
    expect(answer.outcome).toBe("forwarded");
    expect(await im.inputsOf(host.hostAccountId)).toHaveLength(1);
    expect(await hostConversationLanguage(db, host.hostAccountId)).toBe("ko");
    const [calendar] = await db<{ id: string; created_at: Date }[]>`
      select id, created_at from app.imessage_outbox
      where host_account_id = ${host.hostAccountId} and dedupe_key = ${firstCalendarStepKey((await im.bindingOf(host.hostAccountId))!.id)}
    `;
    expect((await im.send(calendar!.id)).sent[0]?.content).toMatchObject({
      text: `${SETUP_OVERVIEW.ko}\n${channelReplies("ko").onboarding.rolesDefault("Me", ["Team"])}`,
    });
    const [turnReply] = await im.outbox({ hostAccountId: host.hostAccountId, kind: "turn" });
    expect(turnReply?.state).toBe("suppressed");
    const [input] = await im.inputsOf(host.hostAccountId);
    await db`update app.agent_sessions set current_input_id = ${input!.id} where session_id = ${host.sessionId}`;
    const state = await readSetupStateForTool(deps, {
      auth: { principalId: host.hostAccountId, principalType: "user", attributes: { audience: "host_setup" } },
      sessionId: host.sessionId, callId: randomUUID(),
    });
    expect(state.conversationLanguage).toBe("ko");
    const hoursRows = await db<{ id: string; created_at: Date }[]>`select id, created_at from app.imessage_outbox where host_account_id = ${host.hostAccountId} and dedupe_key like 'onboarding-hours:%'`;
    expect(hoursRows).toHaveLength(1);
    const [hours] = hoursRows;
    expect(hours!.created_at.getTime()).toBeGreaterThan(calendar!.created_at.getTime());
    expect((await im.send(hours!.id, { ...im.sendDeps(), tokenKeys: deps.calendar.tokenKeys })).sent[0]?.content).toMatchObject({ text: expect.stringContaining("미팅") });
  });
});
