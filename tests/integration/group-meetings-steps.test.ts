import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { GROUP_OPEN_EXPIRY } from "../../lib/contracts/group-meeting";
import { createGroupCloseHandler, optionLine, readOptions } from "../../lib/server/group-close";
import {
  chooseGroupOptionForTool,
  closeGroupForTool,
  createGroupForTool,
  createGroupToolInput,
  groupProgressForTool,
  groupRef,
  MESSENGER_ONLY,
  moreGroupOptionsForTool,
} from "../../lib/server/group-host-tools";
import { doneCount, GROUP_CLOSE_JOB, hashGroupToken, readGroup } from "../../lib/server/group-meetings";
import { confirmGroupReviewCommand, GROUP_TERMS_MESSAGE, groupReviewDependenciesFromEnvironment } from "../../lib/server/group-participants";
import { joinGroupForTool } from "../../lib/server/group-account-join";
import { setManualAvailabilityCommand } from "../../lib/server/requester-grants";
import { updateDetailsCommand } from "../../lib/server/request-reviews";
import { draftRequestReviewForTool, evaluateCandidatesForTool, recordGroupAnswersForTool } from "../../lib/server/request-tools";
import { createRequesterCommandHandler, createRequesterStateHandler } from "../../lib/server/requester-routes";
import type { FakeEvent, FakeGoogle } from "./support/fake-google";
import { at, day, fakeEvent, groupMeetingHarness, HOST_EVENTS, type Joined, type Person, PEOPLE } from "./support/group-meetings";
import { call } from "./support/guests";
import { textOf } from "./support/imessage";
import { jobFor, runJob, testTokenKey } from "./support/requests";
import { asRequester, indexRequesterSession } from "./support/scheduling";

// The group-scheduling tasks one by one (tasks 2.1, 3.1, 3.2, 3.3, 4.3 and
// 4.4), each over the routes the browser calls and the tools the assistant
// calls, with the stand-ins of the five-person suite: the host's tools only on
// a linked messenger turn; the shared link opening, continuing and closing;
// Calendar required and the terms fixed for a participant; the one question,
// a correction on the review, what is stored on confirming and nothing after
// done; the close notice and more options through the messenger; and the
// choice, for an option one participant cannot make, online, at a time the
// host became busy, and named again.

const harness = groupMeetingHarness();
const {
  answer,
  atReview,
  chooseCalendars,
  closeDeps,
  closedWithOptions,
  command,
  confirm,
  connectCalendar,
  db,
  doneParticipant,
  fixtureOf,
  guest,
  hostFixture,
  hostSays,
  im,
  joinWithGoogle,
  linkedHost,
  newGroup,
  openCards,
  review,
  startGroup,
  toolDeps,
  webTurn,
} = harness;
let google: FakeGoogle;
beforeAll(() => {
  google = harness.google;
});

// The neutral answer the booking-link routes give a refused command.
const UNAVAILABLE = { code: "unavailable", error: "This booking link is not available." };

async function groupsOf(hostAccountId: string) {
  return db<{ id: string; state: string }[]>`select id, state from app.group_meetings where host_account_id = ${hostAccountId}`;
}

async function runClose(groupId: string) {
  const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
  expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
  return readOptions(db, groupId);
}

async function sessionOf(joined: Joined) {
  const session = await indexRequesterSession(db, joined.requestId);
  return () => ({ auth: session.auth, callId: randomUUID(), sessionId: session.sessionId });
}

describe("the host's group tools (task 2.1)", () => {
  it("creates a group with the host's terms and no mode or place, and nothing while a term is missing", async () => {
    const host = await linkedHost();

    // No dates: the tool's input needs them, and a call without them creates nothing.
    const noDates = { durationMinutes: 60, participants: 4, purpose: "킥오프" };
    expect(createGroupToolInput.safeParse(noDates).success).toBe(false);
    expect(await createGroupForTool(toolDeps(), await hostSays(host, "4명이랑 1시간 킥오프 잡아줘"), noDates as never)).toEqual({ created: false, problem: "invalid_input" });
    expect(await groupsOf(host.hostAccountId)).toEqual([]);

    const created = await createGroupForTool(toolDeps(), await hostSays(host, "다음 주에 4명이랑 1시간 킥오프 잡아줘"), { ...noDates, rangeEnd: day(4), rangeStart: day(0) });
    const { groupId, link } = created;
    if (!groupId || !link) throw new Error(JSON.stringify(created));
    expect(created).toMatchObject({ created: true, ref: groupRef(groupId) });
    expect(await readGroup(db, groupId)).toMatchObject({
      duration_minutes: 60,
      participant_limit: 4,
      purpose: "킥오프",
      range_end: day(4),
      range_start: day(0),
      state: "collecting",
      timezone: "Asia/Seoul",
    });
    // The shared link is stored by its hash and sealed, never in the clear.
    const token = new URL(link).pathname.split("/").at(-1)!;
    const [stored] = await db<{ link_ciphertext: string; link_hash: string }[]>`select link_hash, link_ciphertext from app.group_meetings where id = ${groupId}`;
    expect(stored!.link_hash).toBe(hashGroupToken(token));
    expect(stored!.link_ciphertext).not.toContain(token);
    // Online or in person, and where, are not terms of a host's group: nothing holds them before the close.
    // Only a KakaoTalk room's call can name a place (group-chat-scheduling design 24).
    const columns = await db<{ column_name: string }[]>`select column_name from information_schema.columns where table_schema = 'app' and table_name = 'group_meetings'`;
    expect(columns.map((row) => row.column_name).filter((name) => /mode|place|location|venue/.test(name))).toEqual(["place"]);
    expect(await db`select place from app.group_meetings where id = ${groupId}`).toEqual([{ place: null }]);
    expect(await groupsOf(host.hostAccountId)).toEqual([{ id: groupId, state: "collecting" }]);
  });

  it("changes nothing for any group tool called from a turn typed on the web", async () => {
    const host = await linkedHost();
    const { groupId, link, ref, token } = await newGroup(host, 3);
    await doneParticipant(token, PEOPLE[3]!);

    // Another host pastes the link in /app: nothing is sent and they do not join.
    const joiner = await linkedHost();
    expect(await joinGroupForTool(toolDeps(), await webTurn(joiner, `이거 참여할게 ${link}`), { commitments: [], link })).toEqual({
      joined: false,
      problem: "Joining a group meeting in words works only from the host's linked messenger. Elsewhere, they open the link.",
    });
    expect(await db`select id from app.imessage_outbox where host_account_id = ${joiner.hostAccountId} and dedupe_key like 'group-join:%'`).toEqual([]);
    expect(await doneCount(db, groupId)).toBe(1);

    const terms = { durationMinutes: 30, participants: 2, purpose: "웹에서", rangeEnd: day(1), rangeStart: day(0) };
    expect(await createGroupForTool(toolDeps(), await webTurn(host, "그룹 하나 더 만들어줘"), terms)).toEqual({ created: false, problem: MESSENGER_ONLY });
    expect(await groupProgressForTool(toolDeps(), await webTurn(host, "몇 명 했어?"))).toEqual({ groups: [], problem: MESSENGER_ONLY });
    expect(await closeGroupForTool(toolDeps(), await webTurn(host, "지금 있는 사람들로 정하자"), { group: ref })).toEqual({ closed: false, problem: MESSENGER_ONLY });
    expect(await groupsOf(host.hostAccountId)).toEqual([{ id: groupId, state: "collecting" }]);

    // Closed from the messenger; on the web neither more options nor a choice go through.
    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "지금 있는 사람들로 정하자"), { group: ref })).toMatchObject({ closed: true });
    expect((await runClose(groupId)).length).toBeGreaterThan(3);
    const closed = (await readGroup(db, groupId))!;
    expect(await moreGroupOptionsForTool(toolDeps(), await webTurn(host, "다른 시간도 보여줘"), { group: ref })).toEqual({ options: [], problem: MESSENGER_ONLY });
    expect(await chooseGroupOptionForTool(toolDeps(), await webTurn(host, "1번으로 해줘"), { group: ref, position: 1 })).toEqual({ booked: false, problem: MESSENGER_ONLY });
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: null, notice_shown: closed.notice_shown, state: "closed" });
    expect(google.createdEvents(host.email)).toEqual([]);
  });
});

describe("the shared link (task 3.1)", () => {
  it("opens into the person's own request, continues it, and starts nothing once closed early or full", async () => {
    const host = await linkedHost();
    const { groupId, token } = await newGroup(host, 3);

    // One tab opens the link twice: one draft, one booking link.
    const nonce = randomUUID();
    const opened = await startGroup(token, nonce);
    expect(opened.status).toBe(201);
    const { bookingId } = (await opened.json()) as { bookingId: string };
    expect(((await (await startGroup(token, nonce)).json()) as { bookingId: string }).bookingId).toBe(bookingId);
    // Someone else opens it and leaves: their own draft.
    const leaver = await startGroup(token, randomUUID());
    expect(leaver.status).toBe(201);
    const leaverId = ((await leaver.json()) as { bookingId: string }).bookingId;
    expect(leaverId).not.toBe(bookingId);
    const requests = () => db<{ details: { durationMinutes?: number; purpose?: string }; id: string; link_expires: Date; request_expires: Date; state: string }[]>`
      select r.id, r.state, r.details, r.expires_at as request_expires, l.expires_at as link_expires
      from app.requests r join app.booking_links l on l.request_id = r.id
      where r.group_meeting_id = ${groupId} order by r.created_at
    `;
    const drafts = await requests();
    expect(drafts).toHaveLength(2);
    // Each holds the group's terms, and its link does not expire while the group is open.
    for (const draft of drafts) expect(draft).toMatchObject({ details: { durationMinutes: 60, purpose: "회의" }, link_expires: GROUP_OPEN_EXPIRY, state: "draft" });
    expect(await doneCount(db, groupId)).toBe(0);

    // The first tab goes on with Google and finishes; its request does not expire while the group collects.
    const joined = await joinWithGoogle(token, PEOPLE[3]!, nonce);
    expect(joined.bookingId).toBe(bookingId);
    await chooseCalendars(joined);
    await answer(joined);
    expect((await confirm(joined.bookingId, (await review(joined.bookingId)).fingerprint)).status).toBe(200);
    expect((await requests()).find((row) => row.id === joined.requestId)).toMatchObject({ link_expires: GROUP_OPEN_EXPIRY, request_expires: GROUP_OPEN_EXPIRY, state: "gathering" });

    // Closed early: a new open starts nothing and the abandoned draft ends.
    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "지금 있는 사람들로 정하자"), {})).toMatchObject({ closed: true });
    const late = await startGroup(token, randomUUID());
    expect(late.status).toBe(404);
    expect(await late.json()).toMatchObject({ code: "group_closed" });
    const after = await requests();
    expect(after).toHaveLength(2);
    const abandoned = after.find((row) => row.id !== joined.requestId)!;
    expect(abandoned.state).toBe("draft");
    expect(abandoned.request_expires.getTime()).toBeLessThanOrEqual(Date.now());
    // The done participant's own tab still reaches their request, which now has the ordinary lifetimes.
    const back = await startGroup(token, nonce);
    expect(back.status).toBe(201);
    expect(((await back.json()) as { bookingId: string }).bookingId).toBe(bookingId);
    const kept = after.find((row) => row.id === joined.requestId)!;
    expect(kept.request_expires.getTime()).toBeLessThan(Date.now() + 8 * 86_400_000);
    expect(kept.link_expires.getTime()).toBeLessThan(Date.now() + 31 * 86_400_000);

    // A group of one place: someone opens it and leaves, and the next person is
    // still let in, since only finishing takes the place. They finish, the
    // group is full and closes, and the one who left takes no place.
    const full = await newGroup(host, 1, "1:1");
    const gone = await startGroup(full.token, randomUUID());
    expect(gone.status).toBe(201);
    const filler = await doneParticipant(full.token, PEOPLE[0]!);
    expect(await readGroup(db, full.groupId)).toMatchObject({ state: "closed" });
    expect(await doneCount(db, full.groupId)).toBe(1);
    const left = await db<{ expires_at: Date; id: string; state: string }[]>`
      select id, state, expires_at from app.requests where group_meeting_id = ${full.groupId} and id <> ${filler.requestId}
    `;
    expect(left).toHaveLength(1);
    expect(left[0]!.state).toBe("draft");
    expect(left[0]!.expires_at.getTime()).toBeLessThanOrEqual(Date.now());
    const turnedAway = await startGroup(full.token, randomUUID());
    expect(turnedAway.status).toBe(404);
    expect(await turnedAway.json()).toMatchObject({ code: "group_closed" });
  });
});

describe("a participant's Calendar and terms (task 3.2)", () => {
  it("keeps a participant who unchecked Calendar on the Calendar card, with no skip, until they connect it", async () => {
    const host = await linkedHost();
    const { token } = await newGroup(host, 2);
    const joined = await joinWithGoogle(token, PEOPLE[0]!, randomUUID(), ["openid", "email", "profile"]);

    // Their name and email are filled in; Calendar is not connected, and its card is the open one.
    const state = await (await call(createRequesterStateHandler(() => guest), { bookingId: joined.bookingId }, "/state")).json();
    expect(state).toMatchObject({ connection: { calendar: false, identity: true }, contact: { email: joined.email, name: PEOPLE[0]!.name }, group: { step: null } });
    expect(await openCards(joined.bookingId)).toEqual(["calendar"]);
    // No Skip for now: the command it would send is refused and nothing moves on.
    const skipped = await command(joined.bookingId, "request.set_manual_availability", { manual: true });
    expect([skipped.status, await skipped.json()]).toEqual([404, UNAVAILABLE]);
    expect(await asRequester(db, joined.requestId, setManualAvailabilityCommand, { manual: true })).toMatchObject({ error: { category: "forbidden" }, ok: false });
    expect(await openCards(joined.bookingId)).toEqual(["calendar"]);
    // Nor can the assistant take their answers before Calendar is connected.
    const tool = await sessionOf(joined);
    expect(await recordGroupAnswersForTool(db, tool(), { travelMode: "transit", usualPlace: "신촌" })).toEqual({
      message: "They need to connect Google Calendar first, on the card.",
      recorded: false,
    });

    // Connecting Calendar from the card, then choosing calendars, moves them to the question.
    await connectCalendar(joined);
    expect(await openCards(joined.bookingId)).toEqual(["calendar"]);
    await chooseCalendars(joined);
    expect(await openCards(joined.bookingId)).toEqual(["group_question"]);
  });

  it("changes nothing when a participant asks for another length, in words or on a card", async () => {
    const host = await linkedHost();
    const { token } = await newGroup(host, 2);
    const { joined } = await atReview(token, PEOPLE[3]!);
    const before = (await db<{ details: { durationMinutes: number }; revision: number }[]>`select revision, details from app.requests where id = ${joined.requestId}`)[0]!;
    const tool = await sessionOf(joined);

    // "30분으로 줄여줘"
    expect(await draftRequestReviewForTool(db, tool(), { details: { durationMinutes: 30 }, intent: "details" })).toEqual({
      problem: "group_terms_fixed",
      question: GROUP_TERMS_MESSAGE,
      recorded: false,
    });
    expect(await evaluateCandidatesForTool(db, tool())).toEqual({ message: GROUP_TERMS_MESSAGE, recorded: false });
    // The meeting details card's command, at the current revision, is refused as well.
    const saved = await call(createRequesterCommandHandler(() => guest), { bookingId: joined.bookingId }, "/commands", {
      body: { expectedRevision: before.revision, input: { details: { durationMinutes: 30 } }, operation: "request.update_details", retryKey: randomUUID() },
    });
    expect([saved.status, await saved.json()]).toEqual([404, UNAVAILABLE]);
    const details = updateDetailsCommand({ limits: guest.confirmationLimits, origin: guest.appOrigin, tokenKey: guest.tokenKey() });
    expect(await asRequester(db, joined.requestId, details, { details: { durationMinutes: 30 } }, { expectedRevision: before.revision })).toMatchObject({
      error: { category: "forbidden", reason: "group_terms_fixed" },
      ok: false,
    });

    const after = (await db<{ details: { durationMinutes: number }; revision: number }[]>`select revision, details from app.requests where id = ${joined.requestId}`)[0]!;
    expect(after).toEqual(before);
    expect(after.details.durationMinutes).toBe(60);
    expect(await db`select id from app.request_reviews where request_id = ${joined.requestId}`).toEqual([]);
    expect(await openCards(joined.bookingId)).toEqual(["group_review"]);
  });
});

describe("the one question and the review (task 3.3)", () => {
  it("stores the answer, takes a correction, stores what was confirmed with its places, and nothing after done", async () => {
    const host = await linkedHost();
    const { token } = await newGroup(host, 2);
    const student = PEOPLE[0]!;
    const joined = await joinWithGoogle(token, student);
    await chooseCalendars(joined);
    expect(await openCards(joined.bookingId)).toEqual(["group_question"]);
    const stored = async (requestId = joined.requestId) =>
      (await db<{ commitments: unknown; preferred_hours: unknown; travel_mode: string | null; usual_place: string | null }[]>`
        select usual_place, travel_mode, preferred_hours, commitments from app.group_participants where request_id = ${requestId}
      `)[0]!;

    // The answer to the one question, with the hours they volunteered.
    await answer(joined);
    expect(await stored()).toEqual({ commitments: student.stated, preferred_hours: student.preferredHours, travel_mode: "transit", usual_place: "연세대학교 공학원" });
    // Another participant volunteers no hours: none are stored.
    const other = await joinWithGoogle(token, PEOPLE[3]!);
    await chooseCalendars(other);
    expect(await recordGroupAnswersForTool(db, (await sessionOf(other))(), { travelMode: "transit", usualPlace: "성수동 카페거리" })).toMatchObject({ recorded: true });
    expect(await stored(other.requestId)).toEqual({ commitments: [], preferred_hours: [], travel_mode: "transit", usual_place: "성수동 카페거리" });

    // A correction on the review: "수요일 오후엔 수업 있어" adds Wednesday afternoon and the list is shown again.
    const shown = await review(joined.bookingId);
    const wednesday = { allDay: false as const, end: at(2, "18:00"), start: at(2, "13:00") };
    const tool = await sessionOf(joined);
    expect(await recordGroupAnswersForTool(db, tool(), { commitments: [...(student.stated as typeof wednesday[]), wednesday] })).toMatchObject({ recorded: true });
    expect(await openCards(joined.bookingId)).toEqual(["group_review"]);
    const corrected = await review(joined.bookingId);
    expect(corrected.times.filter((time) => time.source === "stated")).toEqual([
      { ...wednesday, source: "stated" },
      ...(student.stated as typeof wednesday[]).map((time) => ({ ...time, source: "stated" })),
    ]);
    // The correction left the volunteered hours as they were.
    expect((await stored()).preferred_hours).toEqual(student.preferredHours);
    // The list shown before the correction is not the one confirmed.
    expect((await confirm(joined.bookingId, shown.fingerprint)).status).toBe(409);
    expect((await confirm(joined.bookingId, corrected.fingerprint)).status).toBe(200);

    // What was confirmed is what is stored: each listed time, a calendar event's with its place, and no title.
    const rows = await db<{ all_day: boolean; ends_at: Date; place: string | null; source: string; starts_at: Date }[]>`
      select source, starts_at, ends_at, all_day, place from app.group_unavailable_times where request_id = ${joined.requestId} order by starts_at, ends_at
    `;
    expect(rows.map((row) => ({ allDay: row.all_day, end: row.ends_at.toISOString(), source: row.source, start: row.starts_at.toISOString() }))).toEqual(corrected.times);
    // Each calendar row keeps the place of the event at its time.
    const events = student.selected
      .flatMap((name) => student.calendars[name]!)
      .map((ev) => ({ end: at(ev.endDay ?? ev.day, ev.end), place: ev.location ?? null, start: at(ev.day, ev.start) }))
      .sort((a, b) => a.start.localeCompare(b.start));
    expect(rows.filter((row) => row.source === "calendar").map((row) => ({ end: row.ends_at.toISOString(), place: row.place, start: row.starts_at.toISOString() }))).toEqual(events);
    expect(rows.filter((row) => row.source === "stated").map((row) => row.place)).toEqual([null, null]);
    expect(JSON.stringify(rows)).not.toMatch(/자료구조|선형대수|운영체제|소프트웨어공학|알바|동아리/);
    // Done: the card with the messenger link and its skip.
    expect(await openCards(joined.bookingId)).toEqual(["group_done"]);

    // "목요일도 안 돼" after done changes nothing.
    const thursday = { allDay: false as const, end: at(3, "18:00"), start: at(3, "13:00") };
    expect(await recordGroupAnswersForTool(db, tool(), { commitments: [wednesday, thursday] })).toEqual({
      message: "Nothing changed: their answers were already sent to the host.",
      recorded: false,
    });
    expect((await stored()).commitments).toEqual([...student.stated, wednesday]);
    expect(await db`select count(*)::int as count from app.group_unavailable_times where request_id = ${joined.requestId}`).toEqual([{ count: rows.length }]);
    const again = await confirm(joined.bookingId, corrected.fingerprint);
    expect([again.status, await again.json()]).toEqual([404, UNAVAILABLE]);
    const confirming = confirmGroupReviewCommand(groupReviewDependenciesFromEnvironment([testTokenKey]));
    expect(await asRequester(db, joined.requestId, confirming, { fingerprint: corrected.fingerprint })).toMatchObject({
      error: { category: "forbidden", reason: "group_participant_done" },
      ok: false,
    });

    // The host learns only that they are done, by name.
    const progress = await groupProgressForTool(toolDeps(), await hostSays(host, "몇 명 했어?"));
    expect(progress.groups).toEqual([expect.objectContaining({ done: 1, doneNames: [student.name] })]);
    expect(JSON.stringify(progress)).not.toMatch(/연세|홍대|성수|수업/);
  });
});

describe("the close notice and more options (task 4.3)", () => {
  it("sends one notice with three options and the group's ref through the messenger, and the next ones when asked", async () => {
    const { groupId, host, options } = await closedWithOptions();
    const ref = groupRef(groupId);
    expect(options.length).toBeGreaterThan(6);
    const line = (index: number) => optionLine(options[index]!, "Asia/Seoul", "ko");

    const notices = (await im.outbox({ hostAccountId: host.hostAccountId, kind: "notice" })).filter((row) => row.state !== "cancelled");
    expect(notices).toHaveLength(1);
    const text = textOf((await im.send(notices[0]!.id)).sent).join("\n");
    expect(text.split("\n")).toEqual([
      `"회의" 그룹 일정 (${ref}): 2명이 답했어요.`,
      "모두 가능한 시간이에요:",
      line(0),
      line(1),
      line(2),
      "번호로 하나 골라 주세요. 다른 시간이 더 필요하면 말해 주세요.",
    ]);

    // An option not shown yet cannot be booked by its number.
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "4번으로 해줘"), { group: ref, position: 4 })).toEqual({ booked: false, problem: "no_such_option" });

    // "다른 시간도 보여줘": the next three, numbered on, until there are none.
    const seen: string[] = [];
    let remaining = options.length - 3;
    while (remaining > 0) {
      const more = await moreGroupOptionsForTool(toolDeps(), await hostSays(host, "다른 시간도 보여줘"), { group: ref });
      const from = 3 + seen.length;
      expect(more).toEqual({ options: options.slice(from, from + 3).map((_, index) => line(from + index)), ref, remaining: Math.max(0, remaining - 3) });
      seen.push(...more.options);
      remaining = more.remaining ?? 0;
    }
    expect(seen).toHaveLength(options.length - 3);
    expect(await moreGroupOptionsForTool(toolDeps(), await hostSays(host, "더 없어?"), { group: ref })).toEqual({ options: [], ref, remaining: 0 });
    expect(await readGroup(db, groupId)).toMatchObject({ notice_shown: options.length, state: "closed" });

    // Shown on request, it can be booked.
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "4번으로 해줘"), { group: ref, position: 4 })).toMatchObject({ booked: true, option: line(3) });
  });
});

describe("the host's choice (task 4.4)", () => {
  it("books an option one participant cannot make online with Meet, inviting everyone, and reads only the host's calendars", async () => {
    const host = await linkedHost(HOST_EVENTS, { meetingMode: "online" });
    const { groupId, ref, token } = await newGroup(host, 2);
    const free = await doneParticipant(token, PEOPLE[3]!);
    // Away all week, as they said in words.
    const away: Person = { ...PEOPLE[1]!, key: "f", name: "한가람", stated: [{ allDay: true, end: day(5), start: day(0) }] };
    const absent = await doneParticipant(token, away);
    expect(await readGroup(db, groupId)).toMatchObject({ state: "closed" });

    // After confirming, the free participant's calendar fills up: neither the close nor the booking reads it.
    const fullWeek = [{ allDay: true, day: 0, end: "", endDay: 5, start: "", title: "출장" }];
    google.setFixture(free.refreshToken, fixtureOf(PEOPLE[3]!, free.email, fullWeek).fixture(free.calendarIds));
    const mark = google.requests.length;

    const options = await runClose(groupId);
    expect(options.length).toBeGreaterThan(0);
    for (const option of options) expect(option).toMatchObject({ missing: [away.name], mode: "online", place: null });

    const choice = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { group: ref, position: 1 });
    expect(choice).toMatchObject({ already: false, attendees: 2, booked: true });
    const events = google.createdEvents(host.email) as (FakeEvent & { attendees: { email: string }[]; hangoutLink?: string; location?: string })[];
    expect(events).toHaveLength(1);
    expect(events[0]!.attendees.map((attendee) => attendee.email).sort()).toEqual([absent.email, free.email].sort());
    expect(events[0]!.hangoutLink).toMatch(/^https:\/\/meet\.google\.com\//);
    expect(events[0]!.location).toBeUndefined();
    expect(Date.parse(events[0]!.start.dateTime!)).toBe(options[0]!.start.getTime());
    const states = await db<{ state: string }[]>`select state from app.requests where group_meeting_id = ${groupId}`;
    expect(states.map((row) => row.state)).toEqual(["booked", "booked"]);

    const read = google.requests
      .slice(mark)
      .filter((request) => request.path.startsWith("/calendar/v3/calendars/"))
      .map((request) => decodeURIComponent(request.path.split("/")[4]!));
    expect(read.length).toBeGreaterThan(0);
    expect(new Set(read)).toEqual(new Set([host.email]));
  });

  it("books nothing at a time the host became busy at, books another, and a repeated choice books nothing more", async () => {
    // Participants who volunteered no hours, so the options spread across the week.
    const host = await linkedHost();
    const { groupId, ref, token } = await newGroup(host, 2);
    const stays = await doneParticipant(token, PEOPLE[3]!);
    const leaves = await doneParticipant(token, { ...PEOPLE[0]!, preferredHours: [] });
    const options = await runClose(groupId);
    expect(options.length).toBeGreaterThanOrEqual(3);
    const [first] = options;
    const hour = 3_600_000;
    const other = options.slice(1, 3).find((option) => option.end.getTime() + hour <= first!.start.getTime() || option.start.getTime() >= first!.end.getTime() + hour)!;
    expect(other).toBeDefined();

    // Something lands on the host's calendar at option 1.
    const urgent: FakeEvent = { end: { dateTime: first!.end.toISOString() }, id: `ev${randomUUID().replaceAll("-", "")}`, start: { dateTime: first!.start.toISOString() }, status: "confirmed", summary: "급한 미팅" };
    google.setFixture(host.refreshToken!, hostFixture(host, { events: { [host.email]: [...HOST_EVENTS.map((ev) => fakeEvent(ev, host.email)), urgent] } }));
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { group: ref, position: 1 })).toEqual({ booked: false, problem: "host_busy" });
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: null, state: "closed" });
    expect(google.createdEvents(host.email)).toEqual([]);

    const booked = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, `${other.position}번으로 해줘`), { group: ref, position: other.position });
    expect(booked).toMatchObject({ already: false, attendees: 2, booked: true, ref });
    // Named again, the same number or another, nothing more is booked.
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, `${other.position}번 맞지?`), { group: ref, position: other.position })).toMatchObject({ already: true, booked: true });
    const otherNumber = other.position === 2 ? 3 : 2;
    const again = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, `${otherNumber}번으로 해줘`), { group: ref, position: otherNumber });
    expect(again).toMatchObject({ already: true, booked: true });
    expect((again as { option: string }).option.startsWith(`${other.position}. `)).toBe(true);

    const events = google.createdEvents(host.email) as (FakeEvent & { attendees: { email: string }[]; location?: string })[];
    expect(events).toHaveLength(1);
    expect(Date.parse(events[0]!.start.dateTime!)).toBe(other.start.getTime());
    expect(events[0]!.location).toBe(other.place);
    expect(events[0]!.attendees.map((attendee) => attendee.email).sort()).toEqual([leaves.email, stays.email].sort());
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: other.position, state: "booked" });
  });
});
