import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { CHOICE_IN_FLIGHT_MS, createGroupCloseHandler, groupEventId, readOptions, releaseChoice } from "../../lib/server/group-close";
import { reviseClosedRequest } from "../../lib/server/revised-requests";
import {
  chooseGroupOptionForTool,
  closeGroupForTool,
  createGroupForTool,
  groupProgressForTool,
  groupRef,
  moreGroupOptionsForTool,
} from "../../lib/server/group-host-tools";
import { joinGroupForTool } from "../../lib/server/group-account-join";
import { doneCount, GROUP_CLOSE_JOB, readGroup } from "../../lib/server/group-meetings";
import { eventIdFor } from "../../lib/server/calendar-events";
import { openHostCalendar } from "../../lib/server/google-calendar";
import { listSentRequests, startRequestForTool } from "../../lib/server/host-sent-requests";
import { outboxSealContext } from "../../lib/server/imessage-outbox";
import { openToken } from "../../lib/server/token-encryption";
import { listHostRequests } from "../../lib/server/host-requests";
import { recordGroupAnswersForTool } from "../../lib/server/request-tools";
import { createRequesterCommandHandler, createRequesterStateHandler } from "../../lib/server/requester-routes";
import { fakeGoogleConfig } from "./support/calendar-host";
import type { FakeEvent, FakeGoogle } from "./support/fake-google";
import { at, clock, conflict, day, fakeEvent, groupMeetingHarness, HOST_EVENTS, type Joined, PEOPLE, VENUE } from "./support/group-meetings";
import { call, ORIGIN } from "./support/guests";
import { textOf } from "./support/imessage";
import { jobFor, runJob, testTokenKey } from "./support/requests";
import { calendarKey, indexRequesterSession } from "./support/scheduling";

// A group meeting end to end over the routes the browser calls and the tools
// the assistant calls (group-scheduling): a host creates the group from their
// linked messenger, five participants with dense, realistic calendars (classes
// over two calendars, shifts, an all-day offsite, a declined and a free event,
// an overnight lab session, a cancelled event, a stated trip) open the link,
// sign in with Google, choose calendars, answer the question, confirm their
// review, and the last one closes the group. The close job finds options,
// which an independent check verifies against the raw schedules and a
// distance-based travel model; the host books one, and exactly one event with
// every participant is created. Restarts along the way: a participant's
// reopened tab, a calendar changed under a shown review, a close job that
// fails and is retried or delivered twice, and a booking whose response is lost.

const harness = groupMeetingHarness();
const {
  answer,
  chooseCalendars,
  closeDeps,
  closedGroupAfterAWithdrawal,
  closedWithOptions,
  command,
  confirm,
  db,
  fixtureOf,
  guest,
  hostFixture,
  hostSays,
  im,
  joinAgain,
  joinWithGoogle,
  linkedHost,
  openCards,
  review,
  startGroup,
  toolDeps,
} = harness;
let google: FakeGoogle;
let geo: { routeCalls: number };
beforeAll(() => {
  google = harness.google;
  geo = harness.geo;
});

describe("a five-person group meeting over the web and the host's messenger", () => {
  it("collects realistic calendars, closes, survives restarts, and books one event for everyone", async () => {
    const host = await linkedHost();

    // The host creates the group in words from iMessage.
    const created = await createGroupForTool(toolDeps(), await hostSays(host, "다음 주에 팀 프로젝트 킥오프 5명 90분짜리 잡아줘"), {
      durationMinutes: 90,
      participants: 5,
      purpose: "팀 프로젝트 킥오프",
      rangeEnd: day(4),
      rangeStart: day(0),
    });
    expect(created).toMatchObject({ created: true });
    const { groupId, link } = created;
    if (!groupId || !link) throw new Error("not created");
    const token = new URL(link).pathname.split("/").at(-1)!;
    expect(link).toBe(`${ORIGIN}/g/${token}`);

    // A tool call from a typed web turn changes nothing.
    const webTurn = await hostSays(host, "또 하나 만들어줘");
    await db`update app.conversation_inputs set message = 'typed on the web' where id = (select current_input_id from app.agent_sessions where session_id = ${webTurn.sessionId})`;
    expect(await createGroupForTool(toolDeps(), webTurn, { durationMinutes: 30, participants: 2, purpose: "x", rangeEnd: day(1), rangeStart: day(0) })).toMatchObject({ created: false });

    const joined: Joined[] = [];
    for (const person of PEOPLE) {
      const nonce = randomUUID();
      const participant = await joinWithGoogle(token, person, nonce);
      joined.push(participant);

      // Calendar is the only open card, with no skip.
      expect(await openCards(participant.bookingId)).toEqual(["calendar"]);

      if (person.key === "d") {
        // Restart: the participant closes the tab and opens the link again in
        // the same tab session; the same draft answers, and the thread resumes.
        const again = await startGroup(token, nonce);
        expect(again.status).toBe(201);
        expect(((await again.json()) as { bookingId: string }).bookingId).toBe(participant.bookingId);
        expect(await openCards(participant.bookingId)).toEqual(["calendar"]);
        // Picking a time or skipping Calendar is not available to a participant.
        expect((await command(participant.bookingId, "request.evaluate")).status).not.toBe(200);
      }

      await chooseCalendars(participant);
      expect(await openCards(participant.bookingId)).toEqual(["group_question"]);
      await answer(participant);
      expect(await openCards(participant.bookingId)).toEqual(["group_review"]);

      let shown = await review(participant.bookingId);
      // No title of any event reaches the review.
      expect(JSON.stringify(shown)).not.toMatch(/알바|동아리|스탠드업|랩미팅|근무|헬스|Focus|회고|기념일|세미나/);

      if (person.key === "a") {
        // Classes on the second calendar count; the unchosen holiday calendar does not.
        expect(shown.times.some((time) => time.start === at(0, "09:00"))).toBe(true);
        expect(shown.times.some((time) => time.allDay)).toBe(false);
        expect(shown.times.filter((time) => time.source === "stated")).toEqual([{ allDay: false, end: at(4, "18:00"), source: "stated", start: at(4, "16:00") }]);
      }
      if (person.key === "b") {
        // Declined and free events are not unavailable times; the offsite is all day.
        expect(shown.times.some((time) => time.start === at(4, "15:00"))).toBe(false);
        expect(shown.times.some((time) => time.start === at(1, "13:00"))).toBe(false);
        expect(shown.times.filter((time) => time.allDay)).toEqual([{ allDay: true, end: day(3), source: "calendar", start: day(2) }]);

        // Restart: a new event lands while the review is on screen. The shown
        // list is refused, and the new one is confirmed instead.
        const { fixture } = fixtureOf(person, participant.email, [{ day: 4, end: "20:00", location: "판교 테크노밸리", start: "19:00", title: "저녁 약속" }]);
        google.setFixture(participant.refreshToken, fixture(participant.calendarIds));
        const stale = await confirm(participant.bookingId, shown.fingerprint);
        expect(stale.status).toBe(409);
        expect(await openCards(participant.bookingId)).toEqual(["group_review"]);
        shown = await review(participant.bookingId);
        expect(shown.times.some((time) => time.start === at(4, "19:00"))).toBe(true);
        person.calendars["회사"]!.push({ day: 4, end: "20:00", location: "판교 테크노밸리", start: "19:00", title: "저녁 약속" });
      }
      if (person.key === "c") {
        // The cancelled seminar is gone; the overnight run crosses midnight.
        expect(shown.times.some((time) => time.start === at(2, "18:00"))).toBe(false);
        expect(shown.times.some((time) => time.start === at(3, "23:00") && time.end === at(4, "01:00"))).toBe(true);
      }

      if (person.key === "e") {
        // Before the last one: the host asks how it is going. Only the done
        // ones are counted and named, and no participant is a host request.
        const progress = await groupProgressForTool(toolDeps(), await hostSays(host, "킥오프 몇 명 답했어?"));
        expect(progress.groups).toEqual([
          expect.objectContaining({ done: 4, doneNames: ["김민지", "이준호", "박서연", "최우진"], participants: 5, state: "collecting" }),
        ]);
        expect(await listHostRequests(db, host.hostAccountId)).toEqual([]);
      }

      const confirmed = await confirm(participant.bookingId, shown.fingerprint);
      expect(confirmed.status).toBe(200);
      expect(await openCards(participant.bookingId)).toEqual(["group_done"]);
      // A done participant's answers no longer change.
      const session = await indexRequesterSession(db, participant.requestId);
      expect(await recordGroupAnswersForTool(db, { auth: session.auth, callId: randomUUID(), sessionId: session.sessionId }, { usualPlace: "어딘가" })).toMatchObject({ recorded: false });
    }

    // The fifth confirmation closed the group; a sixth person is turned away.
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    const late = await startGroup(token, randomUUID());
    expect(late.status).toBe(404);

    // Restart: the close job's first attempt fails (the host's calendar is
    // unreachable) and is retried; then it is delivered once more.
    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    const broken = closeDeps({ calendar: fakeGoogleConfig(google, { apiBaseUrl: "http://127.0.0.1:9" }) });
    await runJob(db, job.id, createGroupCloseHandler(() => broken));
    const [failed] = await db<{ attempts: number; state: string }[]>`select state, attempts from app.jobs where id = ${job.id}`;
    expect(failed).toEqual({ attempts: 1, state: "pending" });
    expect(await readOptions(db, groupId)).toEqual([]);

    await db`update app.jobs set run_after = now() where id = ${job.id}`;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    const options = await readOptions(db, groupId);
    const callsAfterFirst = geo.routeCalls;

    await db`update app.jobs set state = 'pending', run_after = now() where id = ${job.id}`;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    expect(await readOptions(db, groupId)).toEqual(options);
    // Cached estimates: the repeated run asks Routes nothing new.
    expect(geo.routeCalls).toBe(callsAfterFirst);

    console.log(
      [
        `Options (${options.length}):`,
        ...options.map((option) => `  ${option.position}. ${clock(option.start)}–${clock(option.end)} ${option.mode} ${option.place ?? ""} missing=[${option.missing.join(", ")}]`),
      ].join("\n"),
    );

    // Every option fits each participant by the raw schedules and travel model.
    expect(options.length).toBeGreaterThanOrEqual(3);
    for (const option of options.filter((entry) => entry.missing.length === 0)) {
      for (const person of PEOPLE) {
        expect({ option: option.position, person: person.name, why: conflict(person, option.start.getTime(), option.end.getTime(), option.place) }).toEqual({
          option: option.position,
          person: person.name,
          why: null,
        });
      }
    }
    // The only evening everyone is free is Thursday, at the host's venue.
    expect(options.slice(0, 3).every((option) => option.missing.length === 0 && option.place === VENUE && option.start.toISOString().startsWith(day(3)))).toBe(true);

    // One message reaches the host, once, through the real outbox.
    const notices = (await im.outbox({ hostAccountId: host.hostAccountId, kind: "notice" })).filter((row) => row.state !== "cancelled");
    expect(notices).toHaveLength(1);
    const { sent } = await im.send(notices[0]!.id);
    const text = textOf(sent).join("\n");
    console.log(`Host notice:\n${text}`);
    expect(text).toContain("5명이 답했어요");
    // No participant's event or place reaches the host.
    expect(text).not.toMatch(/연세|판교|서울대|성수|잠실|홍대/);
    expect(text).toContain(VENUE);

    // Only three times fit everyone, so there is nothing more to show.
    expect(await moreGroupOptionsForTool(toolDeps(), await hostSays(host, "다른 시간도 보여줘"), {})).toMatchObject({ options: [], remaining: 0 });

    // Restart: Google creates the event but the response is lost.
    google.setFixture(host.refreshToken!, {
      calendars: [{ accessRole: "owner", conferenceSolutionTypes: ["hangoutsMeet"], id: host.email, primary: true, summary: "Work" }],
      events: { [host.email]: HOST_EVENTS.map((ev) => fakeEvent(ev, host.email)) },
      insertBehavior: { [host.email]: "lost_after_create" },
    });
    const choice = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 });
    expect(choice).toMatchObject({ attendees: 5, booked: true });
    // A booked group is reached again only by its ref, never by a number alone.
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번 예약된 거 맞지?"), { position: 1 })).toMatchObject({ booked: false, problem: "no_closed_group" });
    const again = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번 예약된 거 맞지?"), { group: groupRef(groupId), position: 1 });
    expect(again).toMatchObject({ already: true, booked: true });

    const events = google.createdEvents(host.email);
    expect(events).toHaveLength(1);
    const event = events[0]! as FakeEvent & { attendees: { email: string }[]; location?: string };
    expect(event.attendees.map((attendee) => attendee.email).sort()).toEqual(joined.map((entry) => entry.email).sort());
    expect(event.location).toBe(VENUE);
    expect(event.start.dateTime && Date.parse(event.start.dateTime)).toBe(options[0]!.start.getTime());

    const states = await db<{ state: string }[]>`select state from app.requests where group_meeting_id = ${groupId}`;
    expect(states.map((row) => row.state)).toEqual(Array(5).fill("booked"));
    expect((await readGroup(db, groupId))!.state).toBe("booked");
  });

  it("closes early with who is done, and tells the one still answering the meeting is full", async () => {
    const host = await linkedHost();
    const created = await createGroupForTool(toolDeps(), await hostSays(host, "3명 저녁 약속 잡아줘"), {
      durationMinutes: 60,
      participants: 3,
      purpose: "저녁",
      rangeEnd: day(4),
      rangeStart: day(0),
    });
    const { groupId, link } = created;
    if (!groupId || !link) throw new Error("not created");
    const token = new URL(link).pathname.split("/").at(-1)!;

    const first = await joinWithGoogle(token, PEOPLE[3]!);
    await chooseCalendars(first);
    await answer(first);
    const shown = await review(first.bookingId);

    // Closing with nobody done changes nothing.
    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "그냥 마감해줘"), {})).toMatchObject({ closed: false, problem: "nobody_done" });
    expect((await confirm(first.bookingId, shown.fingerprint)).status).toBe(200);

    const second = await joinWithGoogle(token, PEOPLE[0]!);
    await chooseCalendars(second);

    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "이제 마감해줘"), {})).toMatchObject({ closed: true });
    // The one still answering sees that the meeting is full.
    const view = await call(createRequesterStateHandler(() => guest), { bookingId: second.bookingId }, "/state");
    expect(await view.json()).toMatchObject({ groupFull: true, open: false, request: { state: "expired" } });

    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    const options = await readOptions(db, groupId);
    expect(options.length).toBeGreaterThan(0);
    for (const option of options.filter((entry) => entry.missing.length === 0)) {
      expect(conflict(PEOPLE[3]!, option.start.getTime(), option.end.getTime(), option.place)).toBeNull();
    }
  });

  it("lets a host who uses the service answer from their own chat as usual, with one yes", async () => {
    const host = await linkedHost();
    const created = await createGroupForTool(toolDeps(), await hostSays(host, "2명이랑 스터디 잡아줘"), {
      durationMinutes: 60,
      participants: 2,
      purpose: "스터디",
      rangeEnd: day(4),
      rangeStart: day(0),
    });
    const { groupId, link } = created;
    if (!groupId || !link) throw new Error("not created");

    // Another host: meets weekdays 13:00–19:00 from Seongsu by transit, with a
    // client meeting on Monday and a day off on Friday.
    const joiner = await linkedHost(
      [
        { day: 0, end: "16:00", location: "성수동 카페거리", start: "14:00", title: "고객 미팅" },
        { allDay: true, day: 4, end: "", endDay: 5, start: "", title: "휴가" },
      ],
      {
        displayName: "한지수",
        location: { areas: [], kind: "places", venue: "성수동 카페거리" },
        weeklyWindows: (["monday", "tuesday", "wednesday", "thursday", "friday"] as const).map((weekday) => ({ end: "19:00", start: "13:00", weekday })),
      },
    );

    // The link is never a booking link, and the host's own link joins nothing.
    const started = await startRequestForTool({ appOrigin: ORIGIN, db, tokenKey: testTokenKey, tokenKeys: [testTokenKey] }, await hostSays(joiner, link), { another: false, to: link });
    expect(started).toMatchObject({ problem: expect.stringContaining("join_group_meeting"), started: false });
    expect(await joinGroupForTool(toolDeps(), await hostSays(host, link), { commitments: [], link })).toMatchObject({ joined: false, problem: expect.stringContaining("own group") });

    // The link alone: no question first, one picture of their usual open times.
    const images = async () =>
      (await db<{ id: string; text_ciphertext: string; sealed_key_id: string }[]>`
        select o.id, o.text_ciphertext, o.sealed_key_id from app.imessage_outbox o
        where o.host_account_id = ${joiner.hostAccountId} and o.kind = 'image' and o.dedupe_key like 'group-join:%' order by o.created_at, o.dedupe_key
      `).map((row) => JSON.parse(openToken([testTokenKey], { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id }, outboxSealContext(row.id))) as { summary: string; preview: { group?: boolean; days: { date: string; open: { start: string; end: string }[] }[] } });
    const first = await joinGroupForTool(toolDeps(), await hostSays(joiner, `이거 참여할게 ${link}`), { commitments: [], link });
    if (!("queued" in first)) throw new Error(JSON.stringify(first));
    const [shown] = await images();
    expect(shown!.summary).toBe(`${host.settings.displayName}님과의 그룹 미팅이군요. 원래 정해두신 대로 이렇게 전달하면 될까요? 캘린더에 없는 고정 일정이 있으면 알려 주세요.`);
    expect(shown!.summary).not.toContain("선호");
    expect(shown!.preview.group).toBe(true);
    const openOn = (offset: number) => shown!.preview.days.find((entry) => entry.date === day(offset))!.open;
    expect(openOn(0)).toEqual([{ end: "14:00", start: "13:00" }, { end: "19:00", start: "16:00" }]);
    expect(openOn(1)).toEqual([{ end: "19:00", start: "13:00" }]);
    expect(openOn(4)).toEqual([]);
    // Nothing reached the group yet.
    expect(await groupProgressForTool(toolDeps(), await hostSays(host, "몇 명 했어?"))).toMatchObject({ groups: [expect.objectContaining({ done: 0 })] });

    // A fixed commitment the calendar lacks gives a new picture; a yes to the old one only resends.
    const tutoring = [{ allDay: false as const, end: at(3, "19:00"), start: at(3, "17:00") }];
    const corrected = await joinGroupForTool(toolDeps(), await hostSays(joiner, "목요일 5시부터는 과외 있어"), { commitments: tutoring, link });
    if (!("queued" in corrected)) throw new Error(JSON.stringify(corrected));
    expect(corrected.fingerprint).not.toBe(first.fingerprint);
    expect((await images()).at(-1)!.preview.days.find((entry) => entry.date === day(3))!.open).toEqual([{ end: "17:00", start: "13:00" }]);
    expect(await joinGroupForTool(toolDeps(), await hostSays(joiner, "응"), { commitments: tutoring, confirm: first.fingerprint, link })).toMatchObject({ queued: true });

    const yes = await joinGroupForTool(toolDeps(), await hostSays(joiner, "응 맞아"), { commitments: tutoring, confirm: corrected.fingerprint, link });
    expect(yes).toMatchObject({ joined: true });
    expect(await joinGroupForTool(toolDeps(), await hostSays(joiner, link), { commitments: [], link })).toMatchObject({ joined: false, problem: expect.stringContaining("already answered") });

    // The host sees one done, by name, and no request of its own.
    const progress = await groupProgressForTool(toolDeps(), await hostSays(host, "몇 명 했어?"));
    expect(JSON.stringify(progress)).toContain("한지수");
    expect(await listHostRequests(db, host.hostAccountId)).toEqual([]);
    // For the joiner it is no sent request either: none of the sent actions apply to a group.
    expect(await listSentRequests(db, joiner.hostAccountId, null)).toEqual([]);

    // A web participant fills the group; the options fit both.
    const web = await joinWithGoogle(new URL(link).pathname.split("/").at(-1)!, PEOPLE[0]!);
    await chooseCalendars(web);
    await answer(web);
    expect((await confirm(web.bookingId, (await review(web.bookingId)).fingerprint)).status).toBe(200);
    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    const options = (await readOptions(db, groupId)).filter((entry) => entry.missing.length === 0);
    expect(options.length).toBeGreaterThan(0);
    const hour = (date: Date) => Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "Asia/Seoul" }).format(date));
    for (const option of options) {
      expect(conflict(PEOPLE[0]!, option.start.getTime(), option.end.getTime(), option.place)).toBeNull();
      expect(hour(option.start)).toBeGreaterThanOrEqual(13);
      expect(option.end.getTime()).toBeLessThanOrEqual(Date.parse(`${new Date(option.start).toISOString().slice(0, 10)}T10:00:00Z`));
      expect(option.start.getTime() < Date.parse(at(3, "19:00")) && option.end.getTime() > Date.parse(at(3, "17:00"))).toBe(false);
      expect(option.start.getTime() < Date.parse(at(0, "16:00")) && option.end.getTime() > Date.parse(at(0, "14:00"))).toBe(false);
      expect(option.start.getTime()).toBeLessThan(Date.parse(`${day(4)}T00:00:00+09:00`));
    }
  });
  it("takes one answer per address, leaves a withdrawn participant out, and books another option once the first write is known to be absent", async () => {
    const { groupId, host, leaves, stays, token } = await closedGroupAfterAWithdrawal();

    // The same Google account in another tab takes no second seat, whatever the address's case.
    expect(await joinAgain(token, stays)).toBe(`${ORIGIN}/g/${token}?google=joined`);
    const seats = await db<{ state: string }[]>`select state from app.requests where group_meeting_id = ${groupId} and lower(contact_email) = ${stays.email.toLowerCase()}`;
    expect(seats).toHaveLength(1);

    // A done participant who withdraws no longer counts, is named nowhere and is in no option.
    expect(await doneCount(db, groupId)).toBe(2);
    const [{ revision }] = await db<{ revision: number }[]>`select revision from app.requests where id = ${leaves.requestId}`;
    const withdrawn = await call(createRequesterCommandHandler(() => guest), { bookingId: leaves.bookingId }, "/commands", {
      body: { expectedRevision: revision, input: {}, operation: "request.withdraw", retryKey: randomUUID() },
    });
    expect(withdrawn.status).toBe(200);
    expect(await doneCount(db, groupId)).toBe(1);
    const progress = await groupProgressForTool(toolDeps(), await hostSays(host, "몇 명 했어?"));
    expect(progress).toMatchObject({ groups: [{ done: 1, doneNames: [stays.person.name] }] });

    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "이제 마감해줘"), {})).toMatchObject({ closed: true });
    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    const options = await readOptions(db, groupId);
    expect(options.length).toBeGreaterThan(1);
    expect(options.every((option) => option.missing.length === 0)).toBe(true);
    const notices = (await im.outbox({ hostAccountId: host.hostAccountId, kind: "notice" })).filter((row) => row.state !== "cancelled");
    expect(textOf((await im.send(notices.at(-1)!.id)).sent).join("\n")).toContain("1명이 답했어요");

    // Google never answers and nothing is created: the choice stays as being booked.
    google.setFixture(host.refreshToken!, hostFixture(host, { insertBehavior: { [host.email]: "lost_before_create" } }));
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 })).toMatchObject({ booked: false, problem: "calendar_uncertain" });
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: 1, state: "booking" });
    expect(google.createdEvents(host.email)).toHaveLength(0);

    // A group's participant who withdrew is never revised into an ordinary request (D18).
    const revised = await db.begin((tx) =>
      reviseClosedRequest(tx, { origin: ORIGIN, tokenKey: testTokenKey, tokenKeys: [testTokenKey] }, leaves.requestId, { kind: "email", messageId: "m", receiptId: randomUUID(), threadId: randomUUID() }, () => "source"),
    );
    expect(revised).toEqual({ kind: "refused" });
    expect(await db`select id from app.requests where host_account_id = ${host.hostAccountId} and group_meeting_id is null`).toEqual([]);

    // Naming another option right away undoes nothing: the first write may still be on its way.
    google.setFixture(host.refreshToken!, hostFixture(host));
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "아니 2번으로 해줘"), { position: 2 })).toMatchObject({ booked: false, problem: "booking_in_progress" });
    const reserved = (await readGroup(db, groupId))!;
    expect(reserved).toMatchObject({ chosen_position: 1, state: "booking" });
    // Only the reservation's own attempt undoes it.
    expect(await db.begin((tx) => releaseChoice(tx, groupId, randomUUID(), false))).toBe(false);
    expect(await readGroup(db, groupId)).toMatchObject({ choice_attempt: reserved.choice_attempt, chosen_position: 1, state: "booking" });
    expect(google.createdEvents(host.email)).toHaveLength(0);

    // Once no write of it can still land, the first event is absent, so the second is booked.
    const later = () => closeDeps({ now: () => Date.now() + CHOICE_IN_FLIGHT_MS + 1_000 });
    const choice = await chooseGroupOptionForTool(toolDeps(later), await hostSays(host, "아니 2번으로 해줘"), { position: 2 });
    expect(choice).toMatchObject({ already: false, attendees: 1, booked: true });
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: 2, state: "booked" });
    const events = google.createdEvents(host.email);
    expect(events).toHaveLength(1);
    const event = events[0]! as FakeEvent & { attendees: { email: string }[] };
    expect(Date.parse(event.start.dateTime!)).toBe(options[1]!.start.getTime());
    // The one who withdrew gets no invitation and stays withdrawn.
    expect(event.attendees.map((attendee) => attendee.email)).toEqual([stays.email]);
    const states = await db<{ id: string; state: string }[]>`select id, state from app.requests where id in ${db([stays.requestId, leaves.requestId])}`;
    expect(Object.fromEntries(states.map((row) => [row.id, row.state]))).toEqual({ [leaves.requestId]: "withdrawn", [stays.requestId]: "booked" });
  });

  it("records the option the calendar holds when the first write landed after all", async () => {
    const { groupId, host } = await closedGroupAfterAWithdrawal();
    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "이제 마감해줘"), {})).toMatchObject({ closed: true });
    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    const options = await readOptions(db, groupId);
    expect(options.length).toBeGreaterThan(1);

    google.setFixture(host.refreshToken!, hostFixture(host, { insertBehavior: { [host.email]: "lost_before_create" } }));
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 })).toMatchObject({ booked: false, problem: "calendar_uncertain" });

    // The first write reached Google after all: its event is there, at option 1's time.
    google.setFixture(host.refreshToken!, hostFixture(host));
    const calendar = await openHostCalendar({ config: fakeGoogleConfig(google), db, tokenKeys: [testTokenKey, calendarKey] }, host.hostAccountId);
    const landed = await calendar.insertEvent(host.email, {
      end: { dateTime: options[0]!.end.toISOString() },
      id: eventIdFor(groupId),
      start: { dateTime: options[0]!.start.toISOString() },
      summary: "회의",
    });
    expect(landed.outcome).toBe("created");

    // The host names option 2: what is recorded is what the calendar holds, option 1.
    const choice = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "2번으로 해줘"), { position: 2 });
    expect(choice).toMatchObject({ already: true, booked: true });
    expect((choice as { option: string }).option.startsWith("1. ")).toBe(true);
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: 1, state: "booked" });
    expect(google.createdEvents(host.email)).toHaveLength(1);
  });
  it("never picks which group a number means when two are waiting for a choice", async () => {
    const { groupId, host } = await closedWithOptions();
    const other = await createGroupForTool(toolDeps(), await hostSays(host, "2명 회식도 잡아줘"), { durationMinutes: 60, participants: 2, purpose: "회식", rangeEnd: day(4), rangeStart: day(0) });
    await db`update app.group_meetings set state = 'closed', closed_at = now() where id = ${other.groupId!}`;

    // "2번" alone names no group: nothing is booked and both are offered by ref.
    const unnamed = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "2번으로 해줘"), { position: 2 });
    expect(unnamed).toMatchObject({ booked: false, problem: "several_groups" });
    expect((unnamed as unknown as { groups: { ref: string; purpose: string }[] }).groups.map((group) => group.purpose).sort()).toEqual(["회식", "회의"]);
    expect(await moreGroupOptionsForTool(toolDeps(), await hostSays(host, "더 보여줘"), {})).toMatchObject({ options: [], problem: "several_groups" });
    expect(await readGroup(db, groupId)).toMatchObject({ state: "closed" });
    expect(await readGroup(db, other.groupId!)).toMatchObject({ state: "closed" });
    expect(google.createdEvents(host.email)).toHaveLength(0);

    // The ref from the options message, shown by progress too, books that group and no other.
    const notices = (await im.outbox({ hostAccountId: host.hostAccountId, kind: "notice" })).filter((row) => row.state !== "cancelled");
    const ref = groupRef(groupId);
    expect(textOf((await im.send(notices.at(-1)!.id)).sent).join("\n")).toContain(`(${ref})`);
    const progress = await groupProgressForTool(toolDeps(), await hostSays(host, "어떻게 돼가?"));
    expect((progress.groups as { ref: string }[]).map((group) => group.ref)).toContain(ref);
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "회의 2번으로 해줘"), { group: ref, position: 2 })).toMatchObject({ booked: true, ref });
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: 2, state: "booked" });
    expect(await readGroup(db, other.groupId!)).toMatchObject({ state: "closed" });
    // Another account's ref, or one that is none, reaches nothing.
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "ZZZZZZ 1번"), { group: "ZZZZZZ", position: 1 })).toMatchObject({ booked: false, problem: "no_closed_group" });
  });

  it("books the event the calendar already holds even after its reservation was undone, and does not count it as the host's busy time", async () => {
    const { groupId, host, options } = await closedWithOptions();
    // An earlier write landed late: the event exists at option 1's time while the group waits for a choice again.
    const calendar = await openHostCalendar({ config: fakeGoogleConfig(google), db, tokenKeys: [testTokenKey, calendarKey] }, host.hostAccountId);
    const group = (await readGroup(db, groupId))!;
    const landed = await calendar.insertEvent(host.email, {
      attendees: [{ email: "someone@example.com" }],
      end: { dateTime: options[0]!.end.toISOString() },
      id: groupEventId(group),
      start: { dateTime: options[0]!.start.toISOString() },
      summary: "회의",
    });
    expect(landed.outcome).toBe("created");
    expect(group.state).toBe("closed");

    // Option 1 is not refused as host_busy because of the group's own event; it is recorded as booked.
    const choice = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 });
    expect(choice).toMatchObject({ already: false, booked: true });
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: 1, event_id: groupEventId(group), state: "booked" });
    expect(google.createdEvents(host.email)).toHaveLength(1);
  });

  it("moves to a new event ID when the host deleted the group's event before it was recorded", async () => {
    const { groupId, host, leaves, options, stays } = await closedWithOptions();
    google.setFixture(host.refreshToken!, hostFixture(host, { insertBehavior: { [host.email]: "lost_before_create" } }));
    expect(await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 })).toMatchObject({ booked: false, problem: "calendar_uncertain" });
    const first = (await readGroup(db, groupId))!;
    expect(first).toMatchObject({ event_attempt: 0, state: "booking" });
    // The write landed after all, and the host deleted that event in Google.
    google.setFixture(host.refreshToken!, hostFixture(host));
    const calendar = await openHostCalendar({ config: fakeGoogleConfig(google), db, tokenKeys: [testTokenKey, calendarKey] }, host.hostAccountId);
    const landed = await calendar.insertEvent(host.email, {
      end: { dateTime: options[0]!.end.toISOString() },
      id: first.event_id!,
      start: { dateTime: options[0]!.start.toISOString() },
      summary: "회의",
    });
    expect(landed.outcome).toBe("created");
    google.cancelEvent(host.email, first.event_id!);

    // A deleted event is not a booked meeting: the same choice books a fresh event under the next ID.
    const choice = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 다시 해줘"), { position: 1 });
    expect(choice).toMatchObject({ already: false, attendees: 2, booked: true });
    const booked = (await readGroup(db, groupId))!;
    expect(booked).toMatchObject({ chosen_position: 1, event_attempt: 1, event_id: `${first.event_id}1`, state: "booked" });
    const live = google.createdEvents(host.email).filter((event) => event.status !== "cancelled") as (FakeEvent & { attendees: { email: string }[] })[];
    expect(live.map((event) => event.id)).toEqual([booked.event_id]);
    expect(Date.parse(live[0]!.start.dateTime!)).toBe(options[0]!.start.getTime());
    expect(live[0]!.attendees.map((attendee) => attendee.email).sort()).toEqual([leaves.email, stays.email].sort());
  });
});

describe("a KakaoTalk host asks for a group meeting in their own chat", () => {
  // KakaoTalk group meetings happen in a group chat (group-chat-scheduling):
  // while room meetings are on, create_group_meeting makes no link from the
  // host's own KakaoTalk chat, whose page would start a web chat.
  async function kakaotalkTurn(text: string) {
    const host = await linkedHost();
    const turn = await hostSays(host, text);
    await db`update app.imessage_bindings set channel = 'kakaotalk' where host_account_id = ${host.hostAccountId} and state = 'active'`;
    await db`
      update app.imessage_receipts set channel = 'kakaotalk'
      where id = (select i.client_input_id from app.agent_sessions s join app.conversation_inputs i on i.id = s.current_input_id where s.session_id = ${turn.sessionId})
    `;
    await db`
      update app.conversation_inputs set message = '[KakaoTalk] ' || substring(message from position('] ' in message) + 2)
      where id = (select current_input_id from app.agent_sessions where session_id = ${turn.sessionId})
    `;
    return { host, turn };
  }
  const terms = { durationMinutes: 60, participants: 5, purpose: "테스트용팀플", rangeEnd: day(4), rangeStart: day(0) };

  it("points the host to a group chat and creates nothing while room meetings are on", async () => {
    const saved = process.env.KAKAOTALK_ROOM_MEETINGS;
    process.env.KAKAOTALK_ROOM_MEETINGS = "1";
    try {
      const { host, turn } = await kakaotalkTurn("다음주와 다다음주 중에 1시간, 5명으로 테스트용팀플 만들어줘");
      const outcome = await createGroupForTool(toolDeps(), turn, terms);
      expect(outcome).toMatchObject({ created: false, problem: "kakaotalk_use_room" });
      expect(outcome).not.toHaveProperty("link");
      expect(await db`select id from app.group_meetings where host_account_id = ${host.hostAccountId}`).toHaveLength(0);
    } finally {
      if (saved === undefined) delete process.env.KAKAOTALK_ROOM_MEETINGS;
      else process.env.KAKAOTALK_ROOM_MEETINGS = saved;
    }
  });

  it("still makes the link while room meetings are off, when a group chat has no meeting to offer", async () => {
    const saved = process.env.KAKAOTALK_ROOM_MEETINGS;
    delete process.env.KAKAOTALK_ROOM_MEETINGS;
    try {
      const { turn } = await kakaotalkTurn("5명 테스트용팀플 잡아줘");
      expect(await createGroupForTool(toolDeps(), turn, terms)).toMatchObject({ created: true });
    } finally {
      if (saved !== undefined) process.env.KAKAOTALK_ROOM_MEETINGS = saved;
    }
  });
});
