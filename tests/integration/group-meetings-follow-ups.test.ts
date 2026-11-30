import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createGroupCloseHandler, createGroupLapseHandler, releaseChoice } from "../../lib/server/group-close";
import { chooseGroupOptionForTool, closeGroupForTool, groupProgressForTool, groupRef } from "../../lib/server/group-host-tools";
import { joinGroupForTool } from "../../lib/server/group-account-join";
import { doneCount, GROUP_CLOSE_JOB, readGroup } from "../../lib/server/group-meetings";
import { outboxSealContext } from "../../lib/server/imessage-outbox";
import { createRequestExpiryHandler, GROUP_LAPSE_JOB } from "../../lib/server/request-lifecycle";
import { createRequesterCommandHandler } from "../../lib/server/requester-routes";
import { openToken } from "../../lib/server/token-encryption";
import { ALL_SCOPES, at, day, groupMeetingHarness, type Joined, PEOPLE } from "./support/group-meetings";
import { call, ORIGIN } from "./support/guests";
import { holdLock, inOrder } from "./support/locks";
import { jobFor, runJob, testNotices, testTokenKey } from "./support/requests";

// What the group-scheduling change left for later (group-scheduling-follow-ups):
// an unfinished web participation no longer holds its address against the same
// person's join from their own chat; the passing of time alone no longer makes
// the picture of their open times a different one; and a closed group whose
// done participants all left ends, with one notice to its host.

const harness = groupMeetingHarness();
const { answer, chooseCalendars, closeDeps, closedGroupAfterAWithdrawal, closedWithOptions, confirm, db, fixtureOf, googleReturn, guest, hostSays, linkedHost, newGroup, review, startGroup, toolDeps } = harness;

const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday"] as const;

// Another host who uses the service: meets weekdays 13:00–19:00 from Seongsu.
function joiningHost() {
  return linkedHost([{ day: 0, end: "16:00", location: "성수동 카페거리", start: "14:00", title: "고객 미팅" }], {
    displayName: "한지수",
    location: { areas: [], kind: "places", venue: "성수동 카페거리" },
    weeklyWindows: weekdays.map((weekday) => ({ end: "19:00", start: "13:00", weekday })),
  });
}

// That host opens the shared link in a browser and continues with the Google
// account of their own host account (its real subject, so the return records
// them as a known host on the request, as it does in production), then leaves.
async function webStart(token: string, account: { email: string; hostAccountId: string }): Promise<Joined> {
  const started = await startGroup(token, randomUUID());
  expect(started.status).toBe(201);
  const { bookingId } = (await started.json()) as { bookingId: string };
  const person = PEOPLE[3]!;
  const refreshToken = `1//participant-${randomUUID()}`;
  const [{ subject }] = await db<{ subject: string }[]>`select google_subject as subject from app.google_identities where host_account_id = ${account.hostAccountId}`;
  const { fixture, ids } = fixtureOf(person, account.email);
  harness.google.setConsent({ decision: "approve", identity: { email: account.email, email_verified: true, name: "한지수", sub: subject }, refreshToken, scopes: ALL_SCOPES });
  harness.google.setFixture(refreshToken, fixture());
  const back = await (await googleReturn(bookingId))();
  expect(back.headers.get("location")).toBe(`${ORIGIN}/booking/${bookingId}?google=identified`);
  const [row] = await db<{ id: string }[]>`
    select r.id from app.requests r join app.booking_links l on l.request_id = r.id
    where l.link_hash = encode(sha256(convert_to(${bookingId}, 'UTF8')), 'hex')
  `;
  expect(await db`select host_account_id from app.requester_host_profiles where request_id = ${row!.id}`).toEqual([{ host_account_id: account.hostAccountId }]);
  return { bookingId, calendarIds: ids, email: account.email, person, refreshToken, requestId: row!.id, subject };
}

async function pictures(hostAccountId: string) {
  const rows = await db<{ id: string; text_ciphertext: string; sealed_key_id: string }[]>`
    select o.id, o.text_ciphertext, o.sealed_key_id from app.imessage_outbox o
    where o.host_account_id = ${hostAccountId} and o.kind = 'image' and o.dedupe_key like 'group-join:%' order by o.created_at, o.dedupe_key
  `;
  return rows.map(
    (row) =>
      JSON.parse(openToken([testTokenKey], { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id }, outboxSealContext(row.id))) as {
        preview: { days: { date: string; open: { start: string; end: string }[] }[] };
      },
  );
}

async function withdraw(joined: Pick<Joined, "bookingId" | "requestId">) {
  const [{ revision }] = await db<{ revision: number }[]>`select revision from app.requests where id = ${joined.requestId}`;
  const response = await call(createRequesterCommandHandler(() => guest), { bookingId: joined.bookingId }, "/commands", {
    body: { expectedRevision: revision, input: {}, operation: "request.withdraw", retryKey: randomUUID() },
  });
  expect(response.status).toBe(200);
}

// The notices queued for the host's messenger, as text, without sending them.
const hostNotices = async (hostAccountId: string) => {
  const rows = await db<{ id: string; text_ciphertext: string; sealed_key_id: string }[]>`
    select id, text_ciphertext, sealed_key_id from app.imessage_outbox
    where host_account_id = ${hostAccountId} and kind = 'notice' and text_ciphertext is not null order by created_at
  `;
  return rows.map((row) => openToken([testTokenKey], { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id }, outboxSealContext(row.id)));
};

describe("a host's join from their own chat after starting on the web", () => {
  it("ends the unfinished web participation and takes its place on the yes", async () => {
    const host = await linkedHost();
    const { groupId, link, token } = await newGroup(host, 2, "스터디");
    const joiner = await joiningHost();
    const web = await webStart(token, joiner);
    expect(await doneCount(db, groupId)).toBe(0);

    const first = await joinGroupForTool(toolDeps(), await hostSays(joiner, link), { commitments: [], link });
    if (!("queued" in first)) throw new Error(JSON.stringify(first));
    // The picture alone changes nothing on the web.
    expect(await db`select state from app.requests where id = ${web.requestId}`).toEqual([{ state: "gathering" }]);

    expect(await joinGroupForTool(toolDeps(), await hostSays(joiner, "응"), { commitments: [], confirm: first.fingerprint, link })).toMatchObject({ joined: true });
    expect(await doneCount(db, groupId)).toBe(1);
    const requests = await db<{ id: string; state: string; done: boolean }[]>`
      select r.id, r.state, p.done_at is not null as done from app.requests r join app.group_participants p on p.request_id = r.id
      where r.group_meeting_id = ${groupId} and lower(r.contact_email) = ${joiner.email.toLowerCase()} order by r.created_at
    `;
    expect(requests).toEqual([
      { done: false, id: web.requestId, state: "withdrawn" },
      { done: true, id: expect.any(String), state: "gathering" },
    ]);
    // Its Calendar grant went with it.
    expect(await db`select 1 from app.requester_grants where request_id = ${web.requestId} and revoked_at is null`).toEqual([]);
    expect(await groupProgressForTool(toolDeps(), await hostSays(host, "몇 명 했어?"))).toMatchObject({ groups: [{ done: 1, doneNames: ["한지수"] }] });
  });

  it("sends no picture and joins nothing when the same address is already done on the web", async () => {
    const host = await linkedHost();
    const { groupId, link, token } = await newGroup(host, 3, "스터디");
    const joiner = await joiningHost();
    const web = await webStart(token, joiner);
    // Done on the web, as the review's confirmation leaves it.
    await db`update app.requests set calendar_settled_at = now() where id = ${web.requestId}`;
    await db`update app.group_participants set answered_at = now(), done_at = now() where request_id = ${web.requestId}`;

    const answer = await joinGroupForTool(toolDeps(), await hostSays(joiner, link), { commitments: [], link });
    expect(answer).toMatchObject({ joined: false, problem: expect.stringContaining("already answered") });
    expect(await pictures(joiner.hostAccountId)).toEqual([]);
    expect(await doneCount(db, groupId)).toBe(1);
    expect(await db`select state from app.requests where id = ${web.requestId}`).toEqual([{ state: "gathering" }]);
  });
});

describe("the web confirmation and the chat's yes at once, for one address", () => {
  // The same person at the review on the web and at the picture in their chat.
  async function bothReady() {
    const host = await linkedHost();
    const { groupId, link, token } = await newGroup(host, 3, "스터디");
    const joiner = await joiningHost();
    const web = await webStart(token, joiner);
    await chooseCalendars(web);
    await answer(web);
    const shown = await review(web.bookingId);
    const picture = await joinGroupForTool(toolDeps(), await hostSays(joiner, link), { commitments: [], link });
    if (!("queued" in picture)) throw new Error(JSON.stringify(picture));
    const yes = await hostSays(joiner, "응");
    return {
      groupId,
      held: () => holdLock(db, (tx) => tx`select id from app.group_meetings where id = ${groupId} for update`),
      joiner,
      onWeb: () => confirm(web.bookingId, shown.fingerprint),
      inChat: () => joinGroupForTool(toolDeps(), yes, { commitments: [], confirm: picture.fingerprint, link }),
      web,
    };
  }
  const open = (groupId: string, email: string) => db<{ id: string }[]>`
    select id from app.requests where group_meeting_id = ${groupId} and closed_at is null and lower(contact_email) = ${email.toLowerCase()}
  `;

  it("keeps the web answer when it is confirmed first, and refuses the yes", async () => {
    const { groupId, held, inChat, joiner, onWeb, web } = await bothReady();
    const [confirmed, joined] = await inOrder(db, await held(), onWeb, inChat);
    expect(confirmed.status).toBe(200);
    expect(joined).toMatchObject({ joined: false, problem: expect.stringContaining("already answered") });
    expect(await doneCount(db, groupId)).toBe(1);
    expect(await open(groupId, joiner.email)).toEqual([{ id: web.requestId }]);
  });

  it("takes the yes when it comes first, and closes the web participation under its confirmation", async () => {
    const { groupId, held, inChat, joiner, onWeb, web } = await bothReady();
    const [joined, confirmed] = await inOrder(db, await held(), inChat, onWeb);
    expect(joined).toMatchObject({ joined: true });
    expect(confirmed.status).toBe(409);
    expect(await doneCount(db, groupId)).toBe(1);
    const left = await open(groupId, joiner.email);
    expect(left).toHaveLength(1);
    expect(left[0]!.id).not.toBe(web.requestId);
    expect(await db`select count(*)::int as count from app.group_unavailable_times where request_id = ${web.requestId}`).toEqual([{ count: 0 }]);
  });
});

describe("a yes to the picture after the clock moved", () => {
  it("joins with the picture last sent when only the time passed, and shows only what is still ahead", async () => {
    const host = await linkedHost();
    const { groupId, link } = await newGroup(host, 2, "스터디");
    const joiner = await joiningHost();
    // Tuesday 14:07, inside their open time of 13:00–19:00.
    const clockAt = (clock: string) => toolDeps(() => closeDeps({ now: () => Date.parse(at(1, clock)) }));

    const first = await joinGroupForTool(clockAt("14:07"), await hostSays(joiner, link), { commitments: [], link });
    if (!("queued" in first)) throw new Error(JSON.stringify(first));
    const [shown] = await pictures(joiner.hostAccountId);
    const openOn = (offset: number) => shown!.preview.days.find((entry) => entry.date === day(offset))!.open;
    expect(openOn(0)).toEqual([]);
    expect(openOn(1)).toEqual([{ end: "19:00", start: "14:15" }]);
    expect(openOn(2)).toEqual([{ end: "19:00", start: "13:00" }]);

    // Forty minutes later nothing they saw changed: the yes is a yes.
    expect(await joinGroupForTool(clockAt("14:47"), await hostSays(joiner, "응"), { commitments: [], confirm: first.fingerprint, link })).toMatchObject({ joined: true });
    expect(await doneCount(db, groupId)).toBe(1);
    expect((await pictures(joiner.hostAccountId)).length).toBe(1);
  });

  it("still sends a new picture when their calendar changed", async () => {
    const host = await linkedHost();
    const { groupId, link } = await newGroup(host, 2, "스터디");
    const joiner = await joiningHost();
    const first = await joinGroupForTool(toolDeps(), await hostSays(joiner, link), { commitments: [], link });
    if (!("queued" in first)) throw new Error(JSON.stringify(first));

    harness.google.setFixture(joiner.refreshToken!, {
      calendars: [{ accessRole: "owner", conferenceSolutionTypes: ["hangoutsMeet"], id: joiner.email, primary: true, summary: "Work" }],
      events: { [joiner.email]: [{ end: { dateTime: at(2, "15:00") }, id: `ev${randomUUID().replaceAll("-", "")}`, start: { dateTime: at(2, "14:00") }, status: "confirmed", summary: "새 일정" }] },
    });
    const again = await joinGroupForTool(toolDeps(), await hostSays(joiner, "응"), { commitments: [], confirm: first.fingerprint, link });
    if (!("queued" in again)) throw new Error(JSON.stringify(again));
    expect(again.fingerprint).not.toBe(first.fingerprint);
    expect(await doneCount(db, groupId)).toBe(0);
  });
});

describe("a closed group nobody is left in", () => {
  const lapse = async (groupId: string, requestId: string) => {
    const job = await jobFor(db, GROUP_LAPSE_JOB, `${groupId}:${requestId}`);
    expect(job).not.toBeNull();
    return runJob(db, job!.id, createGroupLapseHandler(() => closeDeps()));
  };

  it("ends once its last done participant's request expired, and tells the host once", async () => {
    const { groupId, host, leaves, stays } = await closedWithOptions();
    const before = (await hostNotices(host.hostAccountId)).length;

    // One of the two withdraws: the group still waits for the host's choice.
    await withdraw(leaves);
    expect(await lapse(groupId, leaves.requestId)).toBe("completed");
    expect(await readGroup(db, groupId)).toMatchObject({ state: "closed" });
    expect((await hostNotices(host.hostAccountId)).length).toBe(before);

    // Seven days pass and the other one's request expires.
    await db`update app.requests set expires_at = now() - interval '1 minute' where id = ${stays.requestId}`;
    await db.begin((tx) => createRequestExpiryHandler(() => testNotices)(tx, { attempts: 1, fence: 1, id: randomUUID(), kind: "request_expiry", maxAttempts: 1, payload: {} }));
    expect(await db`select state from app.requests where id = ${stays.requestId}`).toEqual([{ state: "expired" }]);
    expect(await lapse(groupId, stays.requestId)).toBe("completed");

    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: null, state: "cancelled" });
    const notices = await hostNotices(host.hostAccountId);
    expect(notices.length).toBe(before + 1);
    expect(notices.at(-1)).toContain(groupRef(groupId));
    expect(notices.at(-1)).toContain("일정을 잡지 않고 닫았어요");
    expect(notices.at(-1)).not.toContain(stays.person.name);

    // It is no longer a group waiting for a choice, and books nothing.
    expect(await groupProgressForTool(toolDeps(), await hostSays(host, "몇 명 했어?"))).toMatchObject({ groups: [] });
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 })).toMatchObject({ booked: false, problem: "no_closed_group" });
    expect(harness.google.createdEvents(host.email)).toHaveLength(0);
  });

  it("ends without an options message when everyone left before the options were found", async () => {
    const { groupId, host, leaves, stays } = await closedGroupAfterAWithdrawal();
    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "이제 마감해줘"), {})).toMatchObject({ closed: true });
    await withdraw(leaves);
    await withdraw(stays);

    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    expect(await readGroup(db, groupId)).toMatchObject({ state: "cancelled" });
    // The participants' own jobs find it already ended and say nothing more.
    expect(await lapse(groupId, leaves.requestId)).toBe("completed");
    expect(await lapse(groupId, stays.requestId)).toBe("completed");
    const notices = await hostNotices(host.hostAccountId);
    expect(notices.filter((text) => text.includes(groupRef(groupId)))).toHaveLength(1);
    expect(notices.at(-1)).toContain("일정을 잡지 않고 닫았어요");
    expect(notices.join("\n")).not.toContain("0명이 답했어요");
  });

  it("ends when a choice that was being booked is undone after everyone left", async () => {
    const { groupId, host, leaves, stays } = await closedWithOptions();
    // Google never answers and nothing is created: the choice stays as being booked.
    harness.google.setFixture(host.refreshToken!, harness.hostFixture(host, { insertBehavior: { [host.email]: "lost_before_create" } }));
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 })).toMatchObject({ booked: false, problem: "calendar_uncertain" });
    const reserved = (await readGroup(db, groupId))!;
    expect(reserved.state).toBe("booking");

    // Both leave meanwhile; their jobs leave a group being booked alone.
    await withdraw(leaves);
    await withdraw(stays);
    expect(await lapse(groupId, leaves.requestId)).toBe("completed");
    expect(await lapse(groupId, stays.requestId)).toBe("completed");
    expect(await readGroup(db, groupId)).toMatchObject({ state: "booking" });

    // The reservation is undone: the group would wait for a choice nobody can make.
    expect(await db.begin((tx) => releaseChoice(tx, groupId, reserved.choice_attempt!, false))).toBe(true);
    const job = await jobFor(db, GROUP_LAPSE_JOB, `${groupId}:released:${reserved.choice_attempt}`);
    expect(job).not.toBeNull();
    expect(await runJob(db, job!.id, createGroupLapseHandler(() => closeDeps()))).toBe("completed");
    expect(await readGroup(db, groupId)).toMatchObject({ state: "cancelled" });
    expect((await hostNotices(host.hostAccountId)).at(-1)).toContain("일정을 잡지 않고 닫았어요");
    expect(harness.google.createdEvents(host.email)).toHaveLength(0);
  });
});
