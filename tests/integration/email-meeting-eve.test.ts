import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { senderHash } from "../../lib/server/agentmail";
import { eveRuntime } from "../../lib/server/conversations";
import { testDatabase } from "./support/database";
import { emailHarness } from "./support/email";
import { type EveServer, startEve } from "./support/eve-server";
import { type FakeAgentMail, startFakeAgentMail } from "./support/fake-agentmail";
import { type FakeOpenAI, startFakeOpenAI } from "./support/fake-openai";
import { makeHostReady, newHostAccount } from "./support/ready-host";
import { testTokenKey, uniqueEmail } from "./support/requests";

// An email meeting's turn against a real `eve dev` (host-email-cc design 5):
// the model is offered the meeting's tools. eve keeps a dynamic tool's
// callbacks only when their closures hold JSON data; the first Production run
// of task 7.1 lost every one of them to a captured function, and the model
// answered with no tools at all.

const MEETING_TOOLS = ["agree", "check_time", "email_meeting_status", "offer_times", "request_cancel", "set_role", "set_terms", "set_timezone", "settle", "stop", "withdraw"];

const db = testDatabase();
let agentmail: FakeAgentMail;
let fake: FakeOpenAI;
let server: EveServer;
const email = emailHarness(db, () => agentmail);

beforeAll(async () => {
  agentmail = await startFakeAgentMail();
  fake = await startFakeOpenAI();
  await email.register();
  server = await startEve("dev", { modelBaseURL: fake.baseURL });
}, 300_000);

afterAll(async () => {
  await server?.stop();
  await fake?.close();
  await agentmail?.close();
  await db.end();
});

async function delegatingHost() {
  const address = uniqueEmail("host");
  const userId = randomUUID();
  await db`insert into auth.users (id, email) values (${userId}, ${address})`;
  const hostAccountId = await newHostAccount(db);
  await db`
    insert into app.google_identities (google_subject, host_account_id, auth_user_id, email, email_hash)
    values (${`sub-${randomUUID()}`}, ${hostAccountId}, ${userId}, ${address}, ${senderHash(testTokenKey, address)})
  `;
  await makeHostReady(db, hostAccountId, { displayName: "Ada Lovelace" });
  return { address, from: `Ada Lovelace <${address}>` };
}

describe("an email meeting's conversation in eve", () => {
  it("offers the model the meeting's tools at its first turn", async () => {
    const host = await delegatingHost();
    const marker = `sync-${randomUUID()}`;
    const conversation = { admission: { serviceKey: `test:${randomUUID()}` }, db, runtime: eveRuntime(server.url), signingKey: server.signingKey };
    const { outcome } = await email.deliver(
      {
        cc: [email.inbox],
        from: host.from,
        subject: `Catch-up ${marker}`,
        text: "Copying Thyme to find us 30 minutes next week.",
        to: [`Jane Kim <${uniqueEmail("jane")}>`, `Bob Lee <${uniqueEmail("bob")}>`],
      },
      email.receiptDeps({ conversation, delegation: true }),
    );
    expect(outcome).toBe("started");

    const sent = () => fake.requests.find((entry) => JSON.stringify(entry.input ?? "").includes(marker));
    for (let attempt = 0; attempt < 240 && !sent(); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 250));
    const request = sent();
    expect(request).toBeDefined();
    const tools = ((request!.tools ?? []) as { name?: string }[]).map((tool) => tool.name ?? "");
    expect(tools).toEqual(expect.arrayContaining(MEETING_TOOLS));
  }, 120_000);
});
