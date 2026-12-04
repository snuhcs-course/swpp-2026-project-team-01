import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SlotPreview } from "../../lib/contracts/slot-preview";
import { SMS_TEXTS } from "../../lib/server/channel-texts";
import type { ConversationRuntime } from "../../lib/server/conversations";
import {
  createImessageSendHandler,
  IMESSAGE_SEND_JOB,
  type ImessageSendDependencies,
  recordOutbound,
  SEND_ATTEMPTS,
  SMS_KEYWORD_PREFIX,
} from "../../lib/server/imessage-outbox";
import { photonConfig } from "../../lib/server/photon";
import { SMS_PARKED } from "../../lib/server/sms";
import { testDatabase } from "./support/database";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { type FakeSmsGate, startFakeSmsGate } from "./support/fake-sms-gate";
import { runJob, testTokenKey } from "./support/requests";
import { setGatewaySeen, smsBound, smsSenderHash, testSmsConfig } from "./support/sms";

// SMS through the outbox and the SMS Gate stand-in (sms-channel task 3.4):
// plain text with our row ID as the message ID; the recipient's 24-hour cap
// with its one notice; the phone's hourly cap and a stale gateway parking rows
// without spending attempts, released by a heartbeat; a 429 parked as well;
// and a lost answer uncertain and never resent.

const db = testDatabase();
let photon: FakePhoton;
let gate: FakeSmsGate;

beforeAll(async () => {
  photon = await startFakePhoton();
  gate = await startFakeSmsGate();
});

afterAll(async () => {
  await photon.close();
  await gate.close();
  await db.end();
});

beforeEach(async () => {
  await setGatewaySeen(db, 0);
});

const runtime: ConversationRuntime = {
  createSession: async () => "unused",
  readEvents: () => (async function* () {})(),
  readRecordedEvents: () => (async function* () {})(),
  sendMessage: async () => undefined,
};

function deps(env: Record<string, string> = {}): ImessageSendDependencies {
  return {
    config: { ...photonConfig({}), apiUrl: photon.baseUrl },
    db,
    env: { SMS_DAILY_LIMIT: "1000", SMS_PHONE_HOURLY_LIMIT: "100000", ...env },
    origin: "http://localhost:3000",
    runtime,
    signingKey: "x".repeat(40),
    sms: testSmsConfig(gate.baseUrl),
    tokenKeys: [testTokenKey],
  };
}

type Target = Awaited<ReturnType<typeof smsBound>>;

async function queue(text: string, to?: Target, dedupeKey = `test:${randomUUID()}`) {
  const target = to ?? (await smsBound(db));
  const { id } = await db.begin((tx) =>
    recordOutbound(tx, {
      bindingId: target.bindingId,
      dedupeKey,
      hostAccountId: target.hostAccountId,
      kind: "notice",
      recipient: { address: target.number, spaceId: target.number },
      recipientHash: smsSenderHash(target.number),
      text,
      tokenKey: testTokenKey,
    }),
  );
  return { ...target, id };
}

async function pendingJob(outboxId: string) {
  const [job] = await db<{ id: string; dedupe_key: string; attempts: number; run_after: Date }[]>`
    select id, dedupe_key, attempts, run_after from app.jobs
    where kind = ${IMESSAGE_SEND_JOB} and payload ->> 'outboxId' = ${outboxId} and state = 'pending'
    order by created_at desc limit 1
  `;
  return job ?? null;
}

async function run(outboxId: string, dependencies = deps()) {
  const job = await pendingJob(outboxId);
  if (!job) return "no_job";
  await db`update app.jobs set run_after = now() where id = ${job.id}`;
  return runJob(db, job.id, createImessageSendHandler(() => dependencies));
}

async function rowOf(id: string) {
  const [row] = await db<{ state: string; failure_category: string | null; provider_message_id: string | null }[]>`
    select state, failure_category, provider_message_id from app.imessage_outbox where id = ${id}
  `;
  return row!;
}

const sentTo = (number: string) => gate.messages.filter((message) => message.phoneNumbers.includes(number));

describe("imessage_send on SMS", () => {
  it("sends plain text with the row ID as the message ID and a delivery report", async () => {
    const { id, number } = await queue("Proposal K7Q2MX-2 is ready.");
    expect(await run(id)).toBe("completed");
    expect(await rowOf(id)).toMatchObject({ provider_message_id: id, state: "accepted" });
    expect(sentTo(number)).toEqual([expect.objectContaining({ id, text: "Proposal K7Q2MX-2 is ready.", withDeliveryReport: true })]);
    expect(photon.sends).toHaveLength(0);
  });

  it("sends a reply too long for one SMS to a Korean number as one MMS without a delivery report", async () => {
    const text = "제안 K7Q2MX-2가 준비됐어요. ".repeat(5);
    const { id, number } = await queue(text);
    expect(number.startsWith("+82")).toBe(true);
    expect(await run(id)).toBe("completed");
    expect(await rowOf(id)).toMatchObject({ provider_message_id: id, state: "accepted" });
    expect(sentTo(number)).toEqual([expect.objectContaining({ id, kind: "mms", text, withDeliveryReport: false })]);
  });

  it("sends a settings preview as its summary and a link to the web, never a picture", async () => {
    const target = await smsBound(db);
    const preview: SlotPreview = {
      days: [{ date: "2026-11-16", open: [{ end: "12:00", start: "10:00" }], weekday: "monday" }],
      durationMinutes: 30,
      grid: { end: "22:00", start: "09:00" },
      meetingMode: "online",
      place: null,
      reviewRef: "AB12CD",
      timezone: "Asia/Seoul",
      travelMode: null,
      weekStart: "2026-11-16",
    };
    const { id } = await db.begin((tx) =>
      recordOutbound(tx, {
        bindingId: target.bindingId,
        dedupeKey: `test:${randomUUID()}`,
        hostAccountId: target.hostAccountId,
        image: { language: "en", preview, summary: "Open Monday 10:00 to 12:00." },
        kind: "image",
        recipient: { address: target.number, spaceId: target.number },
        recipientHash: smsSenderHash(target.number),
        reviewHash: "b".repeat(64),
        tokenKey: testTokenKey,
      }),
    );
    // A 429 puts it back as recorded, so the next attempt rewrites it again.
    gate.next({ status: 429 });
    expect(await run(id)).toBe("completed");
    expect(await rowOf(id)).toMatchObject({ failure_category: SMS_PARKED, state: "queued" });
    expect(await run(id)).toBe("completed");
    expect(await rowOf(id)).toMatchObject({ state: "accepted" });
    expect(sentTo(target.number)).toHaveLength(2);
    expect(sentTo(target.number)[1]!.text).toBe("Open Monday 10:00 to 12:00.\n\nTexts can't show the picture, so check the open times and confirm them on the web: http://localhost:3000/app");
  });

  it("replaces the message that reaches the recipient's cap with the notice and suppresses the next", async () => {
    const env = { SMS_DAILY_LIMIT: "3" };
    const first = await queue("One");
    const second = await queue("Two", first);
    const third = await queue("Three", first);
    const fourth = await queue("Four", first);
    for (const row of [first, second, third, fourth]) expect(await run(row.id, deps(env))).toBe("completed");

    expect(sentTo(first.number).map((message) => message.text)).toEqual(["One", "Two", SMS_TEXTS.limitReached.en]);
    expect(await rowOf(third.id)).toMatchObject({ failure_category: "sms_limit_notice", state: "accepted" });
    expect(await rowOf(fourth.id)).toMatchObject({ failure_category: "sms_daily_limit", state: "suppressed" });
  });

  it("counts a notice whose answer was lost, so no second notice follows, and keeps a parked message's own text", async () => {
    const env = { SMS_DAILY_LIMIT: "2" };
    const first = await queue("One");
    await run(first.id, deps(env));
    const notice = await queue("Two", first);
    gate.next("drop");
    expect(await run(notice.id, deps(env))).toBe("completed");
    expect(await rowOf(notice.id)).toMatchObject({ failure_category: "sms_limit_notice", state: "uncertain" });
    await db`update app.imessage_outbox set dispatched_at = now() - interval '25 hours' where id = ${first.id}`;
    const next = await queue("Three", first);
    expect(await run(next.id, deps(env))).toBe("completed");
    expect(await rowOf(next.id)).toMatchObject({ failure_category: "sms_daily_limit", state: "suppressed" });

    // A notice refused with a 429 goes back with its own text, and is sent as itself once the cap allows.
    const other = await queue("Uno");
    await run(other.id, deps(env));
    const parked = await queue("Dos", other);
    gate.next({ status: 429 });
    expect(await run(parked.id, deps(env))).toBe("completed");
    expect(await rowOf(parked.id)).toMatchObject({ failure_category: SMS_PARKED, state: "queued" });
    expect(await run(parked.id, deps({ SMS_DAILY_LIMIT: "10" }))).toBe("completed");
    expect(sentTo(other.number).map((message) => message.text)).toEqual(["Uno", SMS_TEXTS.limitReached.en, "Dos"]);
    expect(await rowOf(parked.id)).toMatchObject({ failure_category: null, state: "accepted" });
  });

  it("resumes as the window slides, with no second notice, and lets a keyword reply through", async () => {
    const env = { SMS_DAILY_LIMIT: "3" };
    const first = await queue("One");
    await run(first.id, deps(env));
    for (const text of ["Two", "Three"]) await run((await queue(text, first)).id, deps(env));
    // The oldest message leaves the window: two count, one of them the notice.
    await db`update app.imessage_outbox set dispatched_at = now() - interval '25 hours' where id = ${first.id}`;
    const next = await queue("Four", first);
    expect(await run(next.id, deps(env))).toBe("completed");
    expect(await rowOf(next.id)).toMatchObject({ failure_category: "sms_daily_limit", state: "suppressed" });

    // A second message leaves too: one counts, so sending resumes without a notice.
    const [oldest] = await db<{ id: string }[]>`
      select id from app.imessage_outbox where recipient_hash = ${smsSenderHash(first.number)} and state = 'accepted' and failure_category is null
      order by dispatched_at desc limit 1
    `;
    await db`update app.imessage_outbox set dispatched_at = now() - interval '25 hours' where id = ${oldest!.id}`;
    const resumed = await queue("Five", first);
    expect(await run(resumed.id, deps(env))).toBe("completed");
    expect(await rowOf(resumed.id)).toMatchObject({ failure_category: null, state: "accepted" });

    const keyword = await queue(SMS_TEXTS.help, first, `${SMS_KEYWORD_PREFIX}${randomUUID()}`);
    const blocked = await queue("Six", first);
    expect(await run(blocked.id, deps(env))).toBe("completed");
    expect(await run(keyword.id, deps(env))).toBe("completed");
    expect(await rowOf(keyword.id)).toMatchObject({ state: "accepted" });
    expect(sentTo(first.number).filter((message) => message.text === SMS_TEXTS.limitReached.en)).toHaveLength(1);
  });

  it("parks a send at the phone's hourly cap and sends it when a slot frees, spending no attempt", async () => {
    // Earlier sends in the window (other tests, the browser suite) would free
    // a slot before this test's own send does, so they leave the window first.
    await db`
      update app.imessage_outbox set dispatched_at = dispatched_at - interval '61 minutes'
      where channel = 'sms' and dispatched_at > now() - interval '1 hour'
    `;
    const env = { SMS_PHONE_HOURLY_LIMIT: "1" };
    const first = await queue("One");
    expect(await run(first.id, deps(env))).toBe("completed");
    const waiting = await queue("Two");

    expect(await run(waiting.id, deps(env))).toBe("completed");
    expect(await rowOf(waiting.id)).toMatchObject({ failure_category: SMS_PARKED, state: "queued" });
    const parked = await pendingJob(waiting.id);
    expect(parked).toMatchObject({ attempts: 0, dedupe_key: `outbox:${waiting.id}:park:1` });
    expect(parked!.run_after.getTime()).toBeGreaterThan(Date.now() + 30 * 60_000);
    expect(sentTo(waiting.number)).toHaveLength(0);

    // An hour later the slot is free.
    await db`update app.imessage_outbox set dispatched_at = dispatched_at - interval '61 minutes' where id = ${first.id}`;
    expect(await run(waiting.id, deps(env))).toBe("completed");
    expect(await rowOf(waiting.id)).toMatchObject({ state: "accepted" });
  });

  it("holds sends while the gateway is stale for longer than five attempts, then releases them on a heartbeat", async () => {
    await setGatewaySeen(db, 31);
    const { id, number } = await queue("Your summary");
    for (let i = 0; i < SEND_ATTEMPTS + 2; i++) {
      expect(await run(id)).toBe("completed");
      expect(await rowOf(id)).toMatchObject({ failure_category: SMS_PARKED, state: "queued" });
    }
    expect(sentTo(number)).toHaveLength(0);
    const parked = await pendingJob(id);
    expect(parked).toMatchObject({ attempts: 0 });
    expect(parked!.run_after.getTime()).toBeGreaterThan(Date.now());

    const { recordSmsHeartbeat } = await import("../../lib/server/sms");
    await recordSmsHeartbeat(db, "fake-device");
    const released = await pendingJob(id);
    expect(released!.run_after.getTime()).toBeLessThanOrEqual(Date.now());
    expect(await run(id)).toBe("completed");
    expect(await rowOf(id)).toMatchObject({ state: "accepted" });
    expect(sentTo(number)).toHaveLength(1);
  });

  it("parks a 429 without spending an attempt", async () => {
    const { id, number } = await queue("Hello");
    gate.next({ status: 429 });
    expect(await run(id)).toBe("completed");
    expect(await rowOf(id)).toMatchObject({ failure_category: SMS_PARKED, state: "queued" });
    expect(await pendingJob(id)).toMatchObject({ attempts: 0, dedupe_key: `outbox:${id}:park:1` });
    expect(await run(id)).toBe("completed");
    expect(await rowOf(id)).toMatchObject({ state: "accepted" });
    expect(sentTo(number)).toHaveLength(2);
  });

  it("records refusals by category and never resends a lost answer", async () => {
    const refused = await queue("Hello");
    gate.next({ message: "invalid phone number", status: 400 });
    expect(await run(refused.id)).toBe("completed");
    expect(await rowOf(refused.id)).toMatchObject({ failure_category: "invalid_recipient", state: "failed" });

    const unauthorized = await queue("Hello");
    gate.next({ status: 401 });
    expect(await run(unauthorized.id)).toBe("completed");
    expect(await rowOf(unauthorized.id)).toMatchObject({ failure_category: "provider_authentication", state: "failed" });

    const lost = await queue("Hello");
    gate.next("drop");
    expect(await run(lost.id)).toBe("completed");
    expect(await rowOf(lost.id)).toMatchObject({ failure_category: "lost_answer", state: "uncertain" });
    expect(await run(lost.id)).toBe("no_job");
    expect(sentTo(lost.number)).toHaveLength(1);
  });

  it("is refused outside production and loopback before anything is marked", async () => {
    const { id } = await queue("Hello");
    const remote = { ...deps(), env: { ...deps().env, VERCEL_ENV: "preview", VERCEL: "1" }, sms: testSmsConfig("https://api.sms-gate.app") };
    expect(await run(id, remote)).not.toBe("completed");
    expect(await rowOf(id)).toMatchObject({ state: "queued" });
  });
});
