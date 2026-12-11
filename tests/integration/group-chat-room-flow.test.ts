import { createHash, randomBytes, randomUUID } from "node:crypto";
import { inspect } from "node:util";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { mergeCalendarEvents, type RoomAnswerView } from "../../lib/contracts/group-meeting";
import { MAX_ROOM_SPANS } from "../../lib/contracts/room-grid";
import { chooseGroupOption, createGroupCloseHandler, readOptions } from "../../lib/server/group-close";
import { createEmailDeliveryHandler, EMAIL_DELIVERY_JOB } from "../../lib/server/email-delivery";
import { enqueueGroupInvitations, GROUP_INVITATIONS_PER_ADDRESS_DAY } from "../../lib/server/group-invitations";
import { joinGroupForTool } from "../../lib/server/group-account-join";
import { chooseGroupOptionForTool, closeGroupForTool, groupProgressForTool } from "../../lib/server/group-host-tools";
import { createGroupMeetingWithNoHost, doneCount, GROUP_CLOSE_JOB, readGroup, seatedCount } from "../../lib/server/group-meetings";
import {
  createRoomPaintHandler,
  createRoomSignOutHandler,
  EDIT_INTERVAL_SECONDS,
  PAINT_COOKIE,
  PAINTED_PER_SOURCE_HOST_DAY,
  readPaintedAnswer,
  ROOM_GOOGLE_COOKIE,
  ROOM_PAINT_OPERATION,
  ROOM_TITLES_COOKIE,
  ROOM_UNTICKED_DEADLINE_MS,
  roomMemberLink,
} from "../../lib/server/group-room-answers";
import { anonymousAnalyticsId, setAnalyticsSinkForTests } from "../../lib/server/product-analytics";
import { openRequestBookingId } from "../../lib/server/request-start";
import { createGoogleCallbackHandler, createGoogleStartHandler } from "../../lib/server/requester-google";
import { createRequestExpiryHandler } from "../../lib/server/request-lifecycle";
import { addressHash, createLinkResendHandler, createLinkResendRouteHandler, LINK_RESEND_JOB } from "../../lib/server/link-resend";
import { readRequesterView } from "../../lib/server/requester-routes";
import { createRoomAnswerHandler } from "../../lib/server/requester-routes";
import { sourceHash } from "../../lib/server/signup-limits";
import { startFakeCloudflare } from "./support/fake-cloudflare";
import type { FakeConsent, FakeEvent, FakeGoogle } from "./support/fake-google";
import { ALL_SCOPES, at, day, fakeEvent, groupMeetingHarness, type Joined, PEOPLE, type Person } from "./support/group-meetings";
import { call, ORIGIN } from "./support/guests";
import { textOf } from "./support/imessage";
import { jobFor, runJob, testNotices, testTokenKey } from "./support/requests";
import { bindRoom } from "./support/room-meetings";

// A room meeting's link (group-chat-scheduling task 2.5; design 4, D4, D15):
// a group meeting bound to a KakaoTalk room, over the routes the browser calls.
// A member continues with Google and is done with one send of a grid that
// holds their calendar's busy times; comes back and changes the times they
// painted until the close, and their calendar is not read again; another
// member paints the times they can make with no sign-in, as a participant
// request with no grant and no email that only the device holding its edit
// token can change; painted answers take no seat but close the meeting once
// the done count reaches the number (design 28); and the booked
// event invites only the members who signed in. Before their first send a
// Google member can choose which calendars are read and mark single events as
// free, and a browser that already continued with Google is led to its own
// answer by its marker cookie (#552); while the browser holds the titles
// cookie that member's Google return set, each event comes with its titles
// for that member's own grid alone, and nothing stores, logs or reports them
// (2026-12-02). A group meeting with no room
// binding keeps group-scheduling's flow. The room binding is inserted
// directly, since nothing outside tests creates one yet.

const harness = groupMeetingHarness();
const { closeDeps, command, db, fixtureOf, guest, hostSays, im, joinAgain, joinWithGoogle, linkedHost, newGroup, startGroup, toolDeps } = harness;
let google: FakeGoogle;
beforeAll(() => {
  google = harness.google;
});

const paintRoute = createRoomPaintHandler(() => ({ appOrigin: ORIGIN, db, tokenKey: () => testTokenKey }));

function paint(token: string, body: unknown, cookie?: string, source?: string) {
  return call(paintRoute, { token }, `/g/${token}/answer`, { body, headers: cookie ? { cookie } : {}, ...(source ? { source } : {}) });
}

// A cookie a response set, as the browser sends it back ("name=value"); the
// edit token's by default.
function cookieOf(response: Response, prefix = `${PAINT_COOKIE}=`) {
  return response.headers.getSetCookie().find((entry) => entry.startsWith(prefix))?.split(";")[0] ?? "";
}

// Lets an answer's next change through, as the seconds after a change pass.
async function settle(requestId: string) {
  await db`update app.group_participants set updated_at = now() - interval '1 minute' where request_id = ${requestId}`;
}

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

// The member's grid as their browser reads it, with the cookies it holds.
async function roomView(bookingId: string, cookie?: string) {
  const response = await call(createRoomAnswerHandler(() => guest), { bookingId }, `/api/requests/${bookingId}/room-answer`, cookie ? { headers: { cookie } } : {});
  return { body: (await response.json()) as RoomAnswerView, status: response.status };
}

// The titles cookie among the cookies a Google return set, as the browser sends it back.
function titlesCookie(setCookies: readonly string[] | undefined) {
  const set = (setCookies ?? []).find((entry) => entry.startsWith(`${ROOM_TITLES_COOKIE}=`));
  expect(set).toBeDefined();
  return set!.split(";")[0]!;
}

function send(bookingId: string, fingerprint: string | null, unavailable: { start: string; end: string }[] = [], free?: { start: string; end: string }[]) {
  return command(bookingId, "request.group.room_answer", { fingerprint, unavailable, ...(free ? { free } : {}) });
}

async function roomGroup(participants: number) {
  const host = await linkedHost();
  const group = await newGroup(host, participants, "스터디");
  await bindRoom(db, group.groupId);
  return { ...group, host };
}

// A room meeting with no host (design 12), as a call opens one for a caller
// who is not a recognized host.
async function hostlessGroup(participants: number) {
  const created = await db.begin((tx) =>
    createGroupMeetingWithNoHost(tx, {
      organizerHash: randomBytes(32).toString("hex"),
      terms: { durationMinutes: 60, participants, purpose: "스터디", rangeEnd: day(4), rangeStart: day(0) },
      tokenKey: testTokenKey,
    }),
  );
  if ("problem" in created) throw new Error(created.problem);
  await bindRoom(db, created.id);
  const [row] = await db<{ organizer_hash: string }[]>`select organizer_hash from app.group_meetings where id = ${created.id}`;
  return { groupId: created.id, organizerHash: row!.organizer_hash, token: created.token };
}

// Google consent, then one send of the grid as it is.
async function googleMember(token: string, person: Person): Promise<Joined> {
  const joined = await joinWithGoogle(token, person);
  const { body } = await roomView(joined.bookingId);
  expect(body.calendar).toBe("read");
  expect((await send(joined.bookingId, body.fingerprint)).status).toBe(200);
  return joined;
}

async function times(requestId: string) {
  const rows = await db<{ ends_at: Date; place: string | null; source: string; starts_at: Date }[]>`
    select source, starts_at, ends_at, place from app.group_unavailable_times where request_id = ${requestId} order by source, starts_at
  `;
  return rows.map((row) => ({ end: row.ends_at.toISOString(), place: row.place, source: row.source, start: row.starts_at.toISOString() }));
}

const eventReads = () => google.requests.filter((entry) => entry.method === "GET" && /\/calendars\/[^/]+\/events$/.test(entry.path)).length;

describe("the two-tap Google path of a room meeting", () => {
  it("shows the range with the member's busy times, and one send stores them with what they painted", async () => {
    const { groupId, token } = await roomGroup(3);
    // Tap one: Google, with Calendar on the same consent screen.
    const joined = await joinWithGoogle(token, PEOPLE[0]!);

    // No calendar choice and no question come first: the primary calendar's
    // busy times are on the grid, each event named for this member alone.
    const shown = await roomView(joined.bookingId, titlesCookie(joined.setCookies));
    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({ calendar: "read", done: false, progress: { done: 0, open: true, participants: 3 }, unavailable: [] });
    expect(shown.body.busy).toEqual([
      { end: at(1, "22:00"), start: at(1, "18:00") },
      { end: at(2, "21:00"), start: at(2, "19:00") },
    ]);
    expect(JSON.stringify(shown.body.busy)).not.toContain("알바");
    expect(shown.body.named).toBe(true);
    expect(shown.body.events.map((event) => event.titles)).toEqual([["카페 알바"], ["밴드 동아리"]]);

    // Tap two: 이대로 보내기, here after painting Monday evening out.
    const sent = await send(joined.bookingId, shown.body.fingerprint, [{ end: at(0, "20:00"), start: at(0, "19:00") }]);
    expect(sent.status).toBe(200);
    expect(((await sent.json()) as { result: unknown }).result).toEqual({ closed: false, done: true, progress: { done: 1, open: true, participants: 3 } });
    expect(await times(joined.requestId)).toEqual([
      { end: at(1, "22:00"), place: "홍대입구역", source: "calendar", start: at(1, "18:00") },
      { end: at(2, "21:00"), place: "홍대입구역", source: "calendar", start: at(2, "19:00") },
      { end: at(0, "20:00"), place: null, source: "stated", start: at(0, "19:00") },
    ]);
    const [participant] = await db<{ done: boolean; travel_mode: string | null; usual_place: string | null }[]>`
      select done_at is not null as done, usual_place, travel_mode from app.group_participants where request_id = ${joined.requestId}
    `;
    expect(participant).toEqual({ done: true, travel_mode: null, usual_place: null });
    expect(await doneCount(db, groupId)).toBe(1);
  });

  it("refuses a send whose busy times changed since they were shown, and stores nothing", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[3]!);
    const shown = await roomView(joined.bookingId);
    const { fixture } = fixtureOf(PEOPLE[3]!, joined.email, [{ day: 2, end: "12:00", start: "11:00", title: "새 미팅" }]);
    google.setFixture(joined.refreshToken, fixture({ 일정: joined.email }));

    const sent = await send(joined.bookingId, shown.body.fingerprint);
    expect(sent.status).toBe(409);
    expect(await times(joined.requestId)).toEqual([]);
    const fresh = await roomView(joined.bookingId);
    expect(fresh.body.busy).toContainEqual({ end: at(2, "12:00"), start: at(2, "11:00") });
  });

  it("lets a member change their painted times until the close, without reading their calendar again", async () => {
    const { host, token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const shown = await roomView(joined.bookingId);
    expect((await send(joined.bookingId, shown.body.fingerprint, [{ end: at(0, "20:00"), start: at(0, "19:00") }])).status).toBe(200);
    await settle(joined.requestId);

    // Their calendar gains an event after they sent; nothing reads it.
    const { fixture } = fixtureOf(PEOPLE[0]!, joined.email, [{ day: 3, end: "21:00", start: "18:00", title: "새 일정" }]);
    google.setFixture(joined.refreshToken, fixture({ ...joined.calendarIds }));
    const reads = eventReads();

    // Opening their link again shows what they sent and the done count.
    const again = await roomView(joined.bookingId);
    expect(again.body).toEqual({ ...shown.body, calendars: null, done: true, events: [], fingerprint: null, progress: { done: 1, open: true, participants: 3 }, unavailable: [{ end: at(0, "20:00"), start: at(0, "19:00") }] });
    const changed = await send(joined.bookingId, null, [{ end: at(3, "12:00"), start: at(3, "10:00") }]);
    expect(changed.status).toBe(200);
    expect((await times(joined.requestId)).filter((time) => time.source === "stated")).toEqual([{ end: at(3, "12:00"), place: null, source: "stated", start: at(3, "10:00") }]);
    expect((await times(joined.requestId)).filter((time) => time.source === "calendar")).toHaveLength(2);
    expect(eventReads()).toBe(reads);

    // Continuing with Google again on the shared link leads back to their own answer.
    expect(await joinAgain(token, joined)).toBe(`${ORIGIN}/booking/${joined.bookingId}?google=returned`);

    // Once the host closes the meeting, the answer stays as it is.
    await settle(joined.requestId);
    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "지금 있는 사람들로 정하자"), {})).toMatchObject({ closed: true });
    expect((await send(joined.bookingId, null, [])).status).toBe(409);
    expect((await times(joined.requestId)).filter((time) => time.source === "stated")).toHaveLength(1);
  });
});

describe("a Google member who left Calendar off (2026-12-11)", () => {
  it("paints by hand on an empty grid and sends, with no calendar read", async () => {
    const { groupId, token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[1]!, undefined, ["openid", "email", "profile"]);
    const reads = eventReads();

    const shown = await roomView(joined.bookingId);
    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({ busy: [], calendar: "missing", calendars: null, done: false, events: [], unavailable: [] });
    expect(shown.body.fingerprint).toMatch(/^[0-9a-f]{64}$/);

    const sent = await send(joined.bookingId, shown.body.fingerprint, [{ end: at(1, "21:00"), start: at(1, "18:00") }]);
    expect(sent.status).toBe(200);
    expect(await times(joined.requestId)).toEqual([{ end: at(1, "21:00"), place: null, source: "stated", start: at(1, "18:00") }]);
    expect(eventReads()).toBe(reads);
    expect(await doneCount(db, groupId)).toBe(1);
  });

  it("still refuses an event marked free, since none was shown", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[2]!, undefined, ["openid", "email", "profile"]);
    const shown = await roomView(joined.bookingId);
    const sent = await send(joined.bookingId, shown.body.fingerprint, [], [{ end: at(1, "21:00"), start: at(1, "18:00") }]);
    expect(sent.status).toBe(400);
    expect(await times(joined.requestId)).toEqual([]);
  });
});

describe("a Google member's calendars and events before the first send (#552)", () => {
  it("shows each calendar event on its own, with its title, and leaves the ones marked free out of what is stored", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const shown = await roomView(joined.bookingId, titlesCookie(joined.setCookies));
    const shift = { end: at(1, "22:00"), start: at(1, "18:00") };
    const club = { end: at(2, "21:00"), start: at(2, "19:00") };
    expect(shown.body.events).toEqual([
      { ...shift, more: 0, titles: ["카페 알바"] },
      { ...club, more: 0, titles: ["밴드 동아리"] },
    ]);
    expect(Object.keys(shown.body.events[0]!).sort()).toEqual(["end", "more", "start", "titles"]);

    // An event that was not shown is refused, and nothing is stored.
    const unknown = await send(joined.bookingId, shown.body.fingerprint, [], [{ end: at(3, "12:00"), start: at(3, "11:00") }]);
    expect(unknown.status).toBe(400);
    expect(await times(joined.requestId)).toEqual([]);

    // The shift is marked free: only the club is stored as a time they can't make.
    const sent = await send(joined.bookingId, shown.body.fingerprint, [], [shift]);
    expect(sent.status).toBe(200);
    expect(await times(joined.requestId)).toEqual([{ ...club, place: "홍대입구역", source: "calendar" }]);
    const again = await roomView(joined.bookingId);
    expect(again.body).toMatchObject({ busy: [club], done: true, events: [] });

    // After the first send the calendar is not read again, so no event is left to free.
    await settle(joined.requestId);
    // The page is told to read the answer again (409), not that the input was bad.
    expect((await send(joined.bookingId, null, [], [club])).status).toBe(409);
    expect((await times(joined.requestId)).filter((time) => time.source === "calendar")).toHaveLength(1);
  });

  it("frees every event of the same start and end with one entry, and keeps an overlapping one", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const { fixture } = fixtureOf(PEOPLE[0]!, joined.email, [
      { day: 1, end: "22:00", start: "18:00", title: "같은 시간 약속" },
      { day: 1, end: "20:00", start: "19:00", title: "겹치는 약속" },
    ]);
    google.setFixture(joined.refreshToken, fixture({ ...joined.calendarIds }));
    const shown = await roomView(joined.bookingId, titlesCookie(joined.setCookies));
    const shift = { end: at(1, "22:00"), start: at(1, "18:00") };
    // One entry for the shift and the appointment at its time, carrying both titles.
    expect(shown.body.events.filter((event) => event.start === shift.start && event.end === shift.end)).toEqual([{ ...shift, more: 0, titles: ["카페 알바", "같은 시간 약속"] }]);
    expect(shown.body.events).toContainEqual({ end: at(1, "20:00"), more: 0, start: at(1, "19:00"), titles: ["겹치는 약속"] });

    expect((await send(joined.bookingId, shown.body.fingerprint, [], [shift])).status).toBe(200);
    expect((await times(joined.requestId)).map((time) => [time.start, time.end])).toEqual([
      [at(1, "19:00"), at(1, "20:00")],
      [at(2, "19:00"), at(2, "21:00")],
    ]);
  });

  it("reads the primary calendar until the member chooses, then the calendars they chose", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const before = await roomView(joined.bookingId);
    expect(before.body.events).toHaveLength(2);

    const chosen = ["개인", "수업 시간표"].map((name) => joined.calendarIds[name]!);
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: chosen })).status).toBe(200);
    const after = await roomView(joined.bookingId);
    expect(after.body.calendar).toBe("read");
    expect(after.body.events).toHaveLength(2 + 10);
    expect(after.body.busy).toContainEqual({ end: at(0, "10:15"), start: at(0, "09:00") });
    // The holiday calendar was not chosen, so its all-day event is not there.
    expect(after.body.events.some((event) => Date.parse(event.end) - Date.parse(event.start) >= 86_400_000)).toBe(false);

    // The grid shown before the choice is no longer the one to send.
    expect((await send(joined.bookingId, before.body.fingerprint)).status).toBe(409);
    expect((await send(joined.bookingId, after.body.fingerprint)).status).toBe(200);
    expect((await times(joined.requestId)).filter((time) => time.source === "calendar")).toHaveLength(12);

    // A calendar that is not on their list is refused.
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: ["someone-else@example.test"] })).status).toBe(400);
  });
});

// Every row of the app schema whose text holds the value: what the database
// keeps of anything, as a list of "table" names.
async function tablesHolding(value: string) {
  const tables = await db<{ table_name: string }[]>`
    select table_name from information_schema.tables where table_schema = 'app' and table_type = 'BASE TABLE' order by table_name
  `;
  const holding: string[] = [];
  for (const { table_name } of tables) {
    const [row] = await db<{ found: boolean }[]>`
      select exists (select 1 from ${db("app." + table_name)} t where strpos(to_jsonb(t)::text, ${value}) > 0) as found
    `;
    if (row?.found) holding.push(table_name);
  }
  return holding;
}

describe("event titles on a Google member's own grid (2026-12-02)", () => {
  it("names each block by its events' titles before the send, and stores, logs and reports none of them", async () => {
    const { host, token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const secret = `비밀 면접 ${randomUUID().slice(0, 8)}`;
    const { fixture } = fixtureOf(PEOPLE[0]!, joined.email, [
      // At the shift's time: one block with both titles, the repeated one once.
      { day: 1, end: "22:00", start: "18:00", title: secret },
      { day: 1, end: "22:00", start: "18:00", title: "카페 알바" },
      // No title: the block carries none, and the page says so.
      { day: 3, end: "12:00", start: "11:00", title: "" },
    ]);
    // Another secret in a calendar not ticked: it reaches this member's own page with the list, and nothing else.
    const unticked = `비밀 상담 ${randomUUID().slice(0, 8)}`;
    const both = fixture({ ...joined.calendarIds });
    both.events[joined.calendarIds["수업 시간표"]!]!.push(fakeEvent({ day: 4, end: "15:00", start: "14:00", title: unticked }, joined.email));
    google.setFixture(joined.refreshToken, both);
    const reported: unknown[] = [];
    setAnalyticsSinkForTests({ capture: (message) => reported.push(message), flush: () => Promise.resolve() });
    const logged = (["debug", "error", "info", "log", "warn"] as const).map((level) => vi.spyOn(console, level));
    const cookie = titlesCookie(joined.setCookies);
    try {
      const shown = await roomView(joined.bookingId, cookie);
      expect(shown.body.events).toEqual([
        { end: at(1, "22:00"), more: 0, start: at(1, "18:00"), titles: ["카페 알바", secret] },
        { end: at(2, "21:00"), more: 0, start: at(2, "19:00"), titles: ["밴드 동아리"] },
        { end: at(3, "12:00"), more: 1, start: at(3, "11:00"), titles: [] },
      ]);
      expect(JSON.stringify({ ...shown.body, calendars: null, events: [] })).not.toContain(secret);
      // The list carries every calendar's events with their titles, ticked or not.
      const listed = shown.body.calendars!;
      expect(listed.find((calendar) => calendar.selected)!.events).toEqual(shown.body.events);
      expect(listed.find((calendar) => calendar.summary === "수업 시간표")!.events).toContainEqual({ end: at(4, "15:00"), more: 0, start: at(4, "14:00"), titles: [unticked] });

      // The send names the shift's block free as a page would, the whole entry
      // with its titles: the times count and the rest is dropped, never kept.
      const sent = await send(joined.bookingId, shown.body.fingerprint, [], [shown.body.events[0]!]);
      expect(sent.status).toBe(200);
      expect(JSON.stringify(await sent.json())).not.toContain(secret);
      expect((await times(joined.requestId)).map((time) => [time.start, time.end])).toEqual([
        [at(2, "19:00"), at(2, "21:00")],
        [at(3, "11:00"), at(3, "12:00")],
      ]);

      // After the send the calendar is not read again, so no title comes back.
      const reads = eventReads();
      const again = await roomView(joined.bookingId, cookie);
      expect(again.body).toMatchObject({ done: true, events: [] });
      expect(JSON.stringify(again.body)).not.toMatch(new RegExp(`카페 알바|밴드 동아리|${secret}`));
      expect(eventReads()).toBe(reads);

      // The host's progress has none, and the database, the logs and analytics hold none.
      const progress = await groupProgressForTool(toolDeps(), await hostSays(host, "몇 명 했어?"));
      expect(JSON.stringify(progress)).not.toContain(secret);
      expect(await tablesHolding(secret)).toEqual([]);
      expect(await tablesHolding(unticked)).toEqual([]);
      // The same scan finds what is stored, such as the member's address.
      expect(await tablesHolding(joined.email)).toContain("requests");
      // Analytics got the send's events (the sink works) and none of them holds a title.
      expect(reported.length).toBeGreaterThan(0);
      expect(JSON.stringify(reported)).not.toMatch(new RegExp(`${secret}|${unticked}`));
      for (const spy of logged) expect(inspect(spy.mock.calls, { depth: 10 })).not.toMatch(new RegExp(`${secret}|${unticked}`));
    } finally {
      for (const spy of logged) spy.mockRestore();
      setAnalyticsSinkForTests(undefined);
    }
  });

  it("shows a member's titles on their own link only: another member's link and an unknown one get none", async () => {
    const { token } = await roomGroup(3);
    const mine = await joinWithGoogle(token, PEOPLE[0]!);
    const other = await joinWithGoogle(token, PEOPLE[1]!);
    const own = await roomView(mine.bookingId, titlesCookie(mine.setCookies));
    const theirs = await roomView(other.bookingId, titlesCookie(other.setCookies));
    expect(own.body.events.flatMap((event) => event.titles)).toEqual(["카페 알바", "밴드 동아리"]);
    // The other member's own link reads only their own calendar, and names only their own events.
    expect(theirs.body.events.flatMap((event) => event.titles)).toContain("데일리 스탠드업");
    expect(JSON.stringify(theirs.body)).not.toMatch(/카페 알바|밴드 동아리/);
    expect(JSON.stringify(own.body)).not.toContain("데일리 스탠드업");
    // A link that names no member's request gets the generic answer.
    const unknown = await call(createRoomAnswerHandler(() => guest), { bookingId: randomUUID() }, "/api/requests/x/room-answer", { headers: { cookie: titlesCookie(mine.setCookies) } });
    expect(unknown.status).not.toBe(200);
    expect(await unknown.text()).not.toMatch(/카페 알바|밴드 동아리|데일리 스탠드업/);
  });

  it("names nothing on a browser without the titles cookie, as one the marker sent to another member's grid, or with another booking's", async () => {
    const { groupId, token } = await roomGroup(3);
    const mine = await joinWithGoogle(token, PEOPLE[0]!);
    const other = await joinWithGoogle(token, PEOPLE[1]!);
    // The Google return set the marker and, beside it, the titles cookie for this booking's own view, for as long as the marker (60 days).
    const set = mine.setCookies!.find((entry) => entry.startsWith(`${ROOM_TITLES_COOKIE}=`))!;
    expect(set).toMatch(new RegExp(`^${ROOM_TITLES_COOKIE}=\\d+\\.[0-9a-f]{64}; Path=/api/requests/${mine.bookingId}/room-answer; Max-Age=5184000; HttpOnly; SameSite=Lax$`));
    const marker = mine.setCookies!.find((entry) => entry.startsWith(`${ROOM_GOOGLE_COOKIE}=`))!.split(";")[0]!.slice(ROOM_GOOGLE_COOKIE.length + 1);

    // Someone else at that browser opens the shared link: the marker sends them
    // to the member's grid, whose view, without the titles cookie, names nothing.
    expect(await roomMemberLink(db, (await readGroup(db, groupId))!, marker)).toBe(mine.bookingId);
    const bare = await call(createRoomAnswerHandler(() => guest), { bookingId: mine.bookingId }, `/api/requests/${mine.bookingId}/room-answer`, { headers: { cookie: `${ROOM_GOOGLE_COOKIE}=${marker}` } });
    const text = await bare.text();
    const body = JSON.parse(text) as RoomAnswerView;
    expect(body).toMatchObject({ calendar: "read", done: false, named: false });
    expect(body.events).toHaveLength(2);
    for (const event of body.events) expect(Object.keys(event).sort()).toEqual(["end", "start"]);
    // Every calendar on the list comes with its events, and none with a title.
    expect(body.calendars).toHaveLength(3);
    for (const event of body.calendars!.flatMap((calendar) => calendar.events ?? [])) expect(Object.keys(event).sort()).toEqual(["end", "start"]);
    expect(text).not.toMatch(/카페 알바|밴드 동아리|자료구조|기념일|titles/);
    // The calendar was read with no title asked for, and the grid can still be sent.
    expect(body.fingerprint).toBe((await roomView(mine.bookingId, titlesCookie(mine.setCookies))).body.fingerprint);

    // The other member's titles cookie names their booking, not this one.
    const crossed = await roomView(mine.bookingId, titlesCookie(other.setCookies));
    expect(crossed.body.named).toBe(false);
    expect(crossed.body.calendars).toHaveLength(3);
    expect(JSON.stringify(crossed.body)).not.toMatch(/카페 알바|밴드 동아리|자료구조|기념일|데일리 스탠드업|titles/);
    // A cookie whose HMAC or expiry was changed names nothing either.
    const forged = titlesCookie(mine.setCookies).replace(/\.[0-9a-f]{64}$/, `.${"0".repeat(64)}`);
    expect((await roomView(mine.bookingId, forged)).body.named).toBe(false);
  });

  it("brings the titles back when the member continues with Google again on the shared link", async () => {
    const { token } = await roomGroup(3);
    const mine = await joinWithGoogle(token, PEOPLE[0]!);
    // The page's way back: a new start on the shared link and Google, whose
    // return proves the same address and leads to the member's own answer.
    const again = await googleReturnWith(token, consentOf(mine.email));
    expect(again.back.headers.get("location")).toBe(`${ORIGIN}/booking/${mine.bookingId}?google=returned`);
    const back = await roomView(mine.bookingId, titlesCookie(again.back.headers.getSetCookie()));
    expect(back.body.named).toBe(true);
    expect(back.body.events.flatMap((event) => event.titles)).toEqual(["카페 알바", "밴드 동아리"]);
    // Another account at that browser gets its own answer's cookie, which names nothing on this one.
    const someoneElse = await googleReturnWith(token, consentOf(`room-${randomUUID().slice(0, 8)}@example.test`));
    expect(someoneElse.back.headers.get("location")).toBe(`${ORIGIN}/booking/${someoneElse.bookingId}?google=identified`);
    expect((await roomView(mine.bookingId, titlesCookie(someoneElse.back.headers.getSetCookie()))).body.named).toBe(false);
  });
});

const listReads = () => google.requests.filter((entry) => entry.method === "GET" && entry.path.endsWith("/users/me/calendarList")).length;

describe("one read of a Google member's calendars (2026-12-02)", () => {
  it("lists every calendar with its events, so the page draws a tick that the saved choice then matches", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const cookie = titlesCookie(joined.setCookies);
    const [lists, reads] = [listReads(), eventReads()];
    const shown = await roomView(joined.bookingId, cookie);
    // One list and one events read per calendar on it, in the one view.
    expect([listReads() - lists, eventReads() - reads]).toEqual([1, 3]);
    const calendars = shown.body.calendars!;
    expect(calendars.map(({ id, primary, selected, summary }) => ({ id, primary, selected, summary }))).toEqual([
      { id: joined.calendarIds["개인"], primary: true, selected: true, summary: "개인" },
      { id: joined.calendarIds["수업 시간표"], primary: false, selected: false, summary: "수업 시간표" },
      { id: joined.calendarIds["대한민국 공휴일"], primary: false, selected: false, summary: "대한민국 공휴일" },
    ]);
    // events, busy and the fingerprint are still the saved choice's: the primary calendar.
    expect(shown.body.events).toEqual(calendars[0]!.events);
    expect(shown.body.busy).toHaveLength(2);
    expect(calendars[1]!.events).toHaveLength(10);
    expect(calendars[1]!.events![0]).toMatchObject({ more: 0, titles: ["자료구조"] });

    // A tick of the timetable: the page draws the two calendars merged at once.
    const drawn = mergeCalendarEvents([calendars[0]!.events!, calendars[1]!.events!]);
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: [calendars[0]!.id, calendars[1]!.id] })).status).toBe(200);
    const saved = await roomView(joined.bookingId, cookie);
    // What the server gives for the saved choice is what the page drew, and it sends.
    expect(saved.body.calendars!.map((calendar) => calendar.selected)).toEqual([true, true, false]);
    expect(saved.body.events).toEqual(drawn);
    expect(saved.body.fingerprint).not.toBe(shown.body.fingerprint);
    expect((await send(joined.bookingId, shown.body.fingerprint)).status).toBe(409);
    expect((await send(joined.bookingId, saved.body.fingerprint)).status).toBe(200);
    expect((await times(joined.requestId)).filter((time) => time.source === "calendar")).toHaveLength(12);
  });

  it("lists a calendar it cannot read with no events, and keeps the list when a chosen one cannot be read", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const { fixture } = fixtureOf(PEOPLE[0]!, joined.email);
    google.setFixture(joined.refreshToken, { ...fixture({ ...joined.calendarIds }), failingCalendars: [joined.calendarIds["수업 시간표"]!] });

    const shown = await roomView(joined.bookingId);
    expect(shown.body).toMatchObject({ calendar: "read", done: false });
    expect(shown.body.calendars!.map((calendar) => [calendar.summary, calendar.events === null])).toEqual([
      ["개인", false],
      ["수업 시간표", true],
      ["대한민국 공휴일", false],
    ]);
    // The unreadable calendar is not chosen, so the grid still sends.
    expect((await send(joined.bookingId, shown.body.fingerprint)).status).toBe(200);
  });

  it("says the calendar cannot be read when a chosen one fails, with the list kept so it can be unticked", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: [joined.calendarIds["개인"]!, joined.calendarIds["수업 시간표"]!] })).status).toBe(200);
    const { fixture } = fixtureOf(PEOPLE[0]!, joined.email);
    google.setFixture(joined.refreshToken, { ...fixture({ ...joined.calendarIds }), failingCalendars: [joined.calendarIds["수업 시간표"]!] });

    const shown = await roomView(joined.bookingId);
    expect(shown.body).toMatchObject({ calendar: "unavailable", events: [], fingerprint: null });
    expect(shown.body.calendars!.map((calendar) => [calendar.summary, calendar.selected, calendar.events === null])).toEqual([
      ["개인", true, false],
      ["수업 시간표", true, true],
      ["대한민국 공휴일", false, false],
    ]);
    // Unticking it brings the grid back.
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: [joined.calendarIds["개인"]!] })).status).toBe(200);
    expect((await roomView(joined.bookingId)).body).toMatchObject({ calendar: "read" });
  });
});

describe("the calendar reads after the review of #617 (2026-12-02)", () => {
  // A member of a room meeting with the given fixture changes, and the view as their browser reads it.
  async function memberWith(change: (fixture: ReturnType<ReturnType<typeof fixtureOf>["fixture"]>, ids: Record<string, string>) => Record<string, unknown>) {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const { fixture } = fixtureOf(PEOPLE[0]!, joined.email);
    const base = fixture({ ...joined.calendarIds });
    google.setFixture(joined.refreshToken, { ...base, ...change(base, joined.calendarIds) } as typeof base);
    return { joined, token };
  }

  it("decides the grid by the ticked calendars alone: a slow unticked one is left unread in time, with the same fingerprint", async () => {
    const plain = await memberWith(() => ({}));
    const fast = await roomView(plain.joined.bookingId);
    const { joined } = await memberWith((_, ids) => ({ slowCalendars: { [ids["수업 시간표"]!]: ROOM_UNTICKED_DEADLINE_MS + 3000 } }));
    const started = Date.now();
    const slow = await roomView(joined.bookingId);
    expect(Date.now() - started).toBeLessThan(ROOM_UNTICKED_DEADLINE_MS + 1500);
    expect(slow.body).toMatchObject({ calendar: "read", done: false });
    expect(slow.body.calendars!.map((calendar) => [calendar.summary, calendar.state])).toEqual([
      ["개인", "read"],
      ["수업 시간표", "late"],
      ["대한민국 공휴일", "read"],
    ]);
    // The ticked calendar's times, and so the fingerprint, are what they are with every calendar fast.
    expect(slow.body.events).toEqual(fast.body.events);
    expect(slow.body.fingerprint).toBe(fast.body.fingerprint);
    expect((await send(joined.bookingId, slow.body.fingerprint)).status).toBe(200);
  });

  it("leaves a rate-limited unticked calendar unread and reads a rate-limited ticked one again, logging only categories and counts", async () => {
    const logged = vi.spyOn(console, "warn");
    try {
      const { joined } = await memberWith((_, ids) => ({ rateLimitedCalendars: { [ids["개인"]!]: 1, [ids["수업 시간표"]!]: 100 } }));
      const shown = await roomView(joined.bookingId, titlesCookie(joined.setCookies));
      expect(shown.body).toMatchObject({ calendar: "read" });
      expect(shown.body.events.map((event) => event.titles)).toEqual([["카페 알바"], ["밴드 동아리"]]);
      expect(shown.body.calendars!.map((calendar) => calendar.state)).toEqual(["read", "failed", "read"]);
      const lines = logged.mock.calls.map((call) => String(call[0])).filter((line) => line.includes("room_calendar_reads"));
      expect(lines).toHaveLength(1);
      expect(JSON.parse(lines[0]!)).toEqual({ calendars: 3, event: "room_calendar_reads", failures: { rate_limited: 1 }, read: 3, skipped: 0 });
      // No calendar ID, name, title or address in what was logged.
      const all = inspect(logged.mock.calls, { depth: 10 });
      for (const secret of [...Object.values(joined.calendarIds), "개인", "수업 시간표", "자료구조", "카페 알바", joined.email]) expect(all).not.toContain(secret);
    } finally {
      logged.mockRestore();
    }
  });

  it("reads at most twenty calendars, the ticked ones first, and says which were not read", async () => {
    const extra = Array.from({ length: 20 }, (_, index) => ({ accessRole: "reader", id: `extra-${index}-${randomUUID().slice(0, 6)}@group.calendar.test`, summary: `구독 ${index}` }));
    const { joined } = await memberWith((base) => ({ calendars: [...base.calendars, ...extra], events: { ...base.events, ...Object.fromEntries(extra.map((calendar) => [calendar.id, []])) } }));
    const shown = await roomView(joined.bookingId);
    const states = shown.body.calendars!.map((calendar) => calendar.state);
    expect(states).toHaveLength(23);
    expect(states.filter((state) => state === "read")).toHaveLength(20);
    expect(states.slice(-3)).toEqual(["skipped", "skipped", "skipped"]);
    expect(shown.body.calendars![0]).toMatchObject({ selected: true, state: "read" });
  });

  it("lists a ticked calendar that left the Google list, so a failing one can be unticked", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const timetable = joined.calendarIds["수업 시간표"]!;
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: [joined.calendarIds["개인"]!, timetable] })).status).toBe(200);
    const { fixture } = fixtureOf(PEOPLE[0]!, joined.email);
    const base = fixture({ ...joined.calendarIds });
    google.setFixture(joined.refreshToken, { ...base, calendars: base.calendars.filter((calendar) => calendar.id !== timetable) });

    const shown = await roomView(joined.bookingId);
    expect(shown.body).toMatchObject({ calendar: "unavailable", fingerprint: null });
    expect(shown.body.calendars!.at(-1)).toEqual({ events: null, id: timetable, listed: false, primary: false, selected: true, state: "failed", summary: "" });
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: [joined.calendarIds["개인"]!] })).status).toBe(200);
    expect((await roomView(joined.bookingId)).body).toMatchObject({ calendar: "read" });
  });

  it("draws one event two ticked calendars share as one busy time, which a free sends and stores as drawn", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const [personal, timetable] = [joined.calendarIds["개인"]!, joined.calendarIds["수업 시간표"]!];
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: [personal, timetable] })).status).toBe(200);
    const { fixture } = fixtureOf(PEOPLE[0]!, joined.email);
    const base = fixture({ ...joined.calendarIds });
    // One invitation on both calendars: one iCalUID and start, the second copy ending later.
    const copy = (end: string) => ({ ...fakeEvent({ day: 3, end, start: "19:00", title: "공유 일정" }, joined.email), iCalUID: "shared-1@example.test" });
    google.setFixture(joined.refreshToken, {
      ...base,
      events: { ...base.events, [personal]: [...base.events[personal]!, copy("20:00")], [timetable]: [...base.events[timetable]!, copy("21:00")] },
    });

    const shown = await roomView(joined.bookingId, titlesCookie(joined.setCookies));
    const shared = shown.body.events.filter((event) => event.start === at(3, "19:00"));
    // One busy time, as the first calendar holds it, though each calendar lists its own copy.
    expect(shared).toEqual([{ end: at(3, "20:00"), more: 0, start: at(3, "19:00"), titles: ["공유 일정"] }]);
    expect(shown.body.calendars!.find((calendar) => calendar.id === timetable)!.events).toContainEqual({ end: at(3, "21:00"), more: 0, start: at(3, "19:00"), titles: ["공유 일정"] });

    // Freed, it sends; what the grid draws as busy is what is stored.
    expect((await send(joined.bookingId, shown.body.fingerprint, [], [shared[0]!])).status).toBe(200);
    const stored = (await times(joined.requestId)).filter((time) => time.source === "calendar").map((time) => `${time.start}|${time.end}`);
    const drawn = shown.body.events.filter((event) => event !== shared[0]).map((event) => `${event.start}|${event.end}`);
    expect([...new Set(stored)].sort()).toEqual([...new Set(drawn)].sort());
    expect(stored.some((span) => span.startsWith(at(3, "19:00")))).toBe(false);
  });
});

describe("signing out of a browser (2026-12-02)", () => {
  const signOut = createRoomSignOutHandler(() => ({ appOrigin: ORIGIN, db, tokenKey: () => testTokenKey }));
  const attributes = (set: string) => set.split("; ").slice(1).filter((part) => !part.startsWith("Max-Age="));

  it("expires the browser's two room cookies as they were set and sends it to the shared link; the answer stays", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const shown = await roomView(joined.bookingId, titlesCookie(joined.setCookies));
    expect(shown.body.named).toBe(true);

    const out = await call(signOut, { bookingId: joined.bookingId }, `/api/requests/${joined.bookingId}/room-sign-out`, { method: "POST" });
    expect(out.status).toBe(303);
    expect(out.headers.get("location")).toBe(`${ORIGIN}/g/${token}`);
    const expired = out.headers.getSetCookie();
    expect(expired).toHaveLength(2);
    for (const name of [ROOM_TITLES_COOKIE, ROOM_GOOGLE_COOKIE]) {
      const before = joined.setCookies!.find((entry) => entry.startsWith(`${name}=`))!;
      const after = expired.find((entry) => entry.startsWith(`${name}=`))!;
      expect(after).toMatch(new RegExp(`^${name}=; .*Max-Age=0`));
      expect(attributes(after)).toEqual(attributes(before));
    }
    // A browser holding no titles cookie gets no titles, and the answer, its grant and its times are as they were.
    const after = await roomView(joined.bookingId);
    expect(after.body).toMatchObject({ calendar: "read", named: false });
    expect(JSON.stringify(after.body)).not.toMatch(/카페 알바|titles/);
    expect(after.body.fingerprint).toBe(shown.body.fingerprint);
  });

  it("refuses another site, and leaves another meeting's cookies alone", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const elsewhere = await roomGroup(3);
    const other = await joinWithGoogle(elsewhere.token, PEOPLE[1]!);
    const forged = await call(signOut, { bookingId: joined.bookingId }, `/api/requests/${joined.bookingId}/room-sign-out`, { headers: { origin: "https://evil.example" }, method: "POST" });
    expect(forged.status).toBe(403);
    expect(forged.headers.getSetCookie()).toEqual([]);

    const out = await call(signOut, { bookingId: joined.bookingId }, `/api/requests/${joined.bookingId}/room-sign-out`, { method: "POST" });
    const paths = out.headers.getSetCookie().map((entry) => /Path=([^;]+)/.exec(entry)![1]);
    expect(paths.sort()).toEqual([`/api/requests/${joined.bookingId}/room-answer`, `/g/${token}`].sort());
    expect(paths).not.toContain(`/api/requests/${other.bookingId}/room-answer`);
    expect(paths).not.toContain(`/g/${elsewhere.token}`);
    // The other member's titles cookie still names their answer.
    expect((await roomView(other.bookingId, titlesCookie(other.setCookies))).body.named).toBe(true);
  });
});

describe("a browser that already continued with Google (#552)", () => {
  const markerOf = (response: Response) => response.headers.getSetCookie().find((entry) => entry.startsWith(`${ROOM_GOOGLE_COOKIE}=`))!.split(";")[0]!.slice(ROOM_GOOGLE_COOKIE.length + 1);

  it("is led to its own answer by the marker, which names only an open participation of that meeting", async () => {
    const { groupId, token } = await roomGroup(3);
    const email = `room-${randomUUID().slice(0, 8)}@example.test`;
    const first = await googleReturnWith(token, consentOf(email));
    expect(first.back.headers.get("location")).toBe(`${ORIGIN}/booking/${first.bookingId}?google=identified`);
    // The marker holds the member's own booking identifier.
    expect(markerOf(first.back)).toBe(first.bookingId);
    const group = (await readGroup(db, groupId))!;
    expect(await roomMemberLink(db, group, first.bookingId)).toBe(first.bookingId);
    expect(await roomMemberLink(db, group, first.bookingId.toUpperCase())).toBe(first.bookingId);

    // Continuing with Google again, from another draft, names the first participation, not the draft.
    const again = await googleReturnWith(token, consentOf(email));
    expect(again.back.headers.get("location")).toBe(`${ORIGIN}/booking/${first.bookingId}?google=returned`);
    expect(markerOf(again.back)).toBe(first.bookingId);

    // Nothing else is a member's link: the old marker, no cookie, a random
    // identifier, a draft, another meeting's participation, a painted answer.
    const other = await roomGroup(3);
    const elsewhere = await googleReturnWith(other.token, consentOf(email));
    const draft = (await (await startGroup(token, randomUUID())).json()) as { bookingId: string };
    const painted = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
    const { answerId } = (await painted.json()) as { answerId: string };
    const paintedLink = await openRequestBookingId(db, [testTokenKey], answerId);
    expect(paintedLink).toMatch(/^[0-9a-f-]{36}$/);
    for (const value of [undefined, "1", randomUUID(), draft.bookingId, elsewhere.bookingId, paintedLink!]) {
      expect(await roomMemberLink(db, group, value)).toBeNull();
    }

    // A participation that was withdrawn or closed is no longer one.
    await db`update app.requests set closed_at = now(), state = 'withdrawn' where id = (select request_id from app.booking_links where link_hash = ${sha256(first.bookingId)})`;
    expect(await roomMemberLink(db, group, first.bookingId)).toBeNull();
  });
});

describe("painting without Google", () => {
  it("stores a painted answer with a typed name, no email and no grant, and its unpainted times as unavailable", async () => {
    const { groupId, token } = await roomGroup(3);
    const response = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
    expect(response.status).toBe(200);
    // The edit token lives only in an HttpOnly cookie scoped to this link; a
    // second cookie on the Google consent's path marks the browser as painted.
    const [tokenCookie, marker] = response.headers.getSetCookie();
    expect(tokenCookie).toMatch(new RegExp(`^${PAINT_COOKIE}=[A-Za-z0-9_-]{43}; Path=/g/${token}; Max-Age=\\d+; HttpOnly; SameSite=Lax$`));
    expect(marker).toMatch(/^fmat_painted_[0-9a-f]{16}=1; Path=\/connections\/google; Max-Age=\d+; HttpOnly; SameSite=Lax$/);
    const device = cookieOf(response).slice(PAINT_COOKIE.length + 1);
    const { answerId, progress } = (await response.json()) as { answerId: string; progress: unknown };
    expect(progress).toEqual({ done: 1, open: true, participants: 3 });

    const [row] = await db<{ contact_email: string | null; edit_token_hash: string; group_meeting_id: string; requester_name: string; state: string }[]>`
      select requester_name, contact_email, edit_token_hash, state, group_meeting_id from app.requests where id = ${answerId}
    `;
    expect(row).toEqual({ contact_email: null, edit_token_hash: sha256(device), group_meeting_id: groupId, requester_name: "박서연", state: "gathering" });
    expect(await db`select 1 from app.requester_grants where request_id = ${answerId}`).toHaveLength(0);
    // Only Friday evening is a time they can meet.
    expect(await times(answerId)).toEqual([
      { end: at(4, "18:00"), place: null, source: "stated", start: at(0, "00:00") },
      { end: new Date(`${day(5)}T00:00:00+09:00`).toISOString(), place: null, source: "stated", start: at(4, "21:00") },
    ]);
    // It is done and counted, but takes no place.
    expect(await doneCount(db, groupId)).toBe(1);
    expect(await seatedCount(db, groupId)).toBe(0);

    const group = (await readGroup(db, groupId))!;
    expect(await readPaintedAnswer(db, group, device)).toEqual({ answerId, available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], email: null, name: "박서연" });
    expect(await readPaintedAnswer(db, group, randomBytes(32).toString("base64url"))).toBeNull();
  });

  it("changes the device's own answer on its next send instead of adding one", async () => {
    const { groupId, token } = await roomGroup(3);
    const first = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
    const cookie = cookieOf(first);
    const { answerId } = (await first.json()) as { answerId: string };
    await settle(answerId);

    const second = await paint(token, { available: [{ end: at(2, "20:00"), start: at(2, "18:00") }], name: "박서연 (수정)" }, cookie);
    expect(second.status).toBe(200);
    expect(second.headers.get("set-cookie")).toBeNull();
    expect(((await second.json()) as { answerId: string }).answerId).toBe(answerId);
    const painted = await db<{ id: string; requester_name: string }[]>`
      select id, requester_name from app.requests where group_meeting_id = ${groupId} and edit_token_hash is not null
    `;
    expect(painted).toEqual([{ id: answerId, requester_name: "박서연 (수정)" }]);
    expect((await times(answerId)).map((time) => [time.start, time.end])).toEqual([
      [at(0, "00:00"), at(2, "18:00")],
      [at(2, "20:00"), new Date(`${day(5)}T00:00:00+09:00`).toISOString()],
    ]);
    expect(await doneCount(db, groupId)).toBe(1);
  });

  it("refuses a change of a painted answer from another device, and changes nothing", async () => {
    const { token } = await roomGroup(3);
    const mine = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
    const { answerId } = (await mine.json()) as { answerId: string };
    const before = await times(answerId);
    const other = cookieOf(await paint(token, { available: [{ end: at(1, "21:00"), start: at(1, "18:00") }], name: "최우진" }));

    for (const cookie of [undefined, other, `${PAINT_COOKIE}=${randomBytes(32).toString("base64url")}`]) {
      const refused = await paint(token, { answer: answerId, available: [{ end: at(0, "12:00"), start: at(0, "10:00") }], name: "바꿔치기" }, cookie);
      expect(refused.status).toBe(403);
      expect(((await refused.json()) as { code: string }).code).toBe("not_your_answer");
    }
    expect(await times(answerId)).toEqual(before);
    const [row] = await db<{ requester_name: string }[]>`select requester_name from app.requests where id = ${answerId}`;
    expect(row!.requester_name).toBe("박서연");
  });

  it("closes the meeting once painted answers bring the done count to the number, and the link then admits nobody (design 28)", async () => {
    const { groupId, token } = await roomGroup(3);
    const first = await googleMember(token, PEOPLE[3]!);
    expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" })).status).toBe(200);
    // Two of three done, one painted: still collecting, still admitting.
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    expect((await roomView(first.bookingId)).body.progress).toEqual({ done: 2, open: true, participants: 3 });
    const last = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "최우진" });
    expect(last.status).toBe(200);
    // The answer that reached the number closed it, and says so to its sender.
    expect(((await last.json()) as { progress: unknown }).progress).toEqual({ done: 3, open: false, participants: 3 });
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect(await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`)).not.toBeNull();
    expect((await startGroup(token, randomUUID())).status).not.toBe(201);
    const late = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "늦은사람" });
    expect(late.status).toBe(409);
    expect(((await late.json()) as { code: string }).code).toBe("group_closed");
  });

  it("refuses painted times off the grid, and closes at the painted answer that reaches the meeting's own number of people", async () => {
    const { token } = await roomGroup(3);
    const slots = (offset: number) => Array.from({ length: 16 }, (_, index) => ({ end: at(offset, `${String(8 + index).padStart(2, "0")}:30`), start: at(offset, `${String(8 + index).padStart(2, "0")}:00`) }));
    for (const available of [
      // Off the 30-minute slots, after the range, reversed, before the range.
      [{ end: at(0, "09:00"), start: at(0, "08:10") }],
      [{ end: at(5, "21:00"), start: at(5, "18:00") }],
      [{ end: at(0, "18:00"), start: at(0, "19:00") }],
      [{ end: at(-1, "21:00"), start: at(-1, "18:00") }],
      // Outside the drawn hours, 08:00 to midnight.
      [{ end: at(1, "04:00"), start: at(1, "03:00") }],
      [{ end: at(1, "09:00"), start: at(1, "07:30") }],
      // More runs than the grid can hold.
      [...slots(0), ...slots(1), ...slots(2), ...slots(3), ...slots(4)].concat(Array.from({ length: MAX_ROOM_SPANS - 80 + 1 }, () => slots(0)[0]!)),
    ]) {
      expect((await paint(token, { available, name: "박서연" })).status).toBe(400);
    }
    // Every other slot of every day is the most a real answer paints, and is taken.
    const most = await paint(token, { available: [0, 1, 2, 3, 4].flatMap(slots), name: "박서연" });
    expect(most.status).toBe(200);
    const { answerId } = (await most.json()) as { answerId: string };
    expect(await times(answerId)).toHaveLength(5 * 16 + 1);
    for (let index = 1; index < 3; index += 1) {
      expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: `칠한 사람 ${index}` })).status).toBe(200);
    }
    // A meeting for three takes three painted answers, and the third closes it (design 28).
    const past = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "한 명 더" });
    expect(past.status).toBe(409);
    expect(((await past.json()) as { code: string }).code).toBe("group_closed");
  });
});

describe("the painted-answer cap", () => {
  it("still refuses a painted answer past the meeting's number in a meeting left collecting from before design 28", async () => {
    const { groupId, token } = await hostlessGroup(3);
    for (const name of ["하나", "둘"]) expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name })).status).toBe(200);
    // Seeded: two painted answers in a meeting for two that still collects.
    await db`update app.group_meetings set participant_limit = 2 where id = ${groupId}`;
    const past = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "셋" });
    expect(past.status).toBe(409);
    expect(((await past.json()) as { code: string }).code).toBe("painted_full");
  });
});

// ---------------------------------------------------------------------------
// An email on a painted answer (design 20)

async function paintedRow(answerId: string) {
  const [row] = await db<{ contact_confirmed_email: string | null; contact_email: string | null; requester_name: string }[]>`
    select requester_name, contact_email, contact_confirmed_email from app.requests where id = ${answerId}
  `;
  return row!;
}

describe("an email on a painted answer (design 20)", () => {
  const friday = [{ end: at(4, "21:00"), start: at(4, "18:00") }];
  // Addresses unique to this run: an address gets at most three group
  // invitations a day, and the local stack keeps earlier runs'.
  const unique = (name: string) => `${name}-${randomUUID().slice(0, 8)}@example.test`;
  const typedGuest = unique("typed-guest");
  const typedOther = unique("typed-other");
  const one = unique("one");
  const two = unique("two");

  it("stores a typed address unconfirmed, gives it back only to its own device, and changes or clears it with the answer", async () => {
    const { groupId, token } = await hostlessGroup(3);
    const first = await paint(token, { available: friday, email: "  Minji.Kim@Example.TEST ", name: "김민지" });
    expect(first.status).toBe(200);
    const device = cookieOf(first);
    const { answerId } = (await first.json()) as { answerId: string };
    // Trimmed, its domain in lower case, and never the confirmed contact.
    expect(await paintedRow(answerId)).toEqual({ contact_confirmed_email: null, contact_email: "Minji.Kim@example.test", requester_name: "김민지" });
    const group = (await readGroup(db, groupId))!;
    expect((await readPaintedAnswer(db, group, device.slice(PAINT_COOKIE.length + 1)))!.email).toBe("Minji.Kim@example.test");
    // Another device's view holds no answer at all, so no address either.
    expect(await readPaintedAnswer(db, group, randomBytes(32).toString("base64url"))).toBeNull();

    await settle(answerId);
    expect((await paint(token, { available: friday, email: "minji.new@example.test", name: "김민지" }, device)).status).toBe(200);
    expect((await paintedRow(answerId)).contact_email).toBe("minji.new@example.test");
    await settle(answerId);
    expect((await paint(token, { available: friday, email: "", name: "김민지" }, device)).status).toBe(200);
    expect((await paintedRow(answerId)).contact_email).toBeNull();
    await settle(answerId);
    expect((await paint(token, { available: friday, email: "again@example.test", name: "김민지" }, device)).status).toBe(200);
    await settle(answerId);
    // A send with no email field keeps none.
    expect((await paint(token, { available: friday, name: "김민지" }, device)).status).toBe(200);
    expect((await paintedRow(answerId)).contact_email).toBeNull();
  });

  it("refuses an address that is not one, and changes or adds nothing", async () => {
    const { groupId, token } = await hostlessGroup(3);
    const first = await paint(token, { available: friday, email: "keep@example.test", name: "김민지" });
    const { answerId } = (await first.json()) as { answerId: string };
    await settle(answerId);
    for (const email of ["not-an-email", "two@@example.test", "a@b", `${"x".repeat(320)}@example.test`, "<x@example.test>"]) {
      const refused = await paint(token, { available: friday, email, name: "바뀐 이름" }, cookieOf(first));
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ code: "invalid_email" });
    }
    expect(await paintedRow(answerId)).toMatchObject({ contact_email: "keep@example.test", requester_name: "김민지" });
    const fresh = await paint(token, { available: friday, email: "nope", name: "새 사람" });
    expect(fresh.status).toBe(400);
    expect(fresh.headers.getSetCookie()).toEqual([]);
    expect(await db`select 1 from app.requests where group_meeting_id = ${groupId} and edit_token_hash is not null`).toHaveLength(1);
  });

  it("keeps a typed address another answer holds and answers exactly as for any other, never telling the typist", async () => {
    const { groupId, token } = await hostlessGroup(5);
    const joined = await googleMember(token, PEOPLE[3]!);
    const fresh = await paint(token, { available: friday, email: "nobody-else@example.test", name: "처음" });
    const taken = await paint(token, { available: friday, email: joined.email.toUpperCase(), name: "같은 주소" });
    const again = await paint(token, { available: friday, email: joined.email, name: "또 같은 주소" });
    for (const response of [fresh, taken, again]) expect(response.status).toBe(200);
    // Same shape, same cookies, nothing that says the address is taken.
    const bodies = await Promise.all([fresh, taken, again].map(async (response) => (await response.json()) as Record<string, unknown>));
    expect(bodies.map((body) => Object.keys(body).sort())).toEqual([["answerId", "progress"], ["answerId", "progress"], ["answerId", "progress"]]);
    expect([fresh, taken, again].map((response) => response.headers.getSetCookie().map((entry) => entry.split("=")[0]))).toEqual([
      [PAINT_COOKIE, expect.stringMatching(/^fmat_painted_/)],
      [PAINT_COOKIE, expect.stringMatching(/^fmat_painted_/)],
      [PAINT_COOKIE, expect.stringMatching(/^fmat_painted_/)],
    ]);
    // Both typed answers keep the address, and its own device gets it back.
    const group = (await readGroup(db, groupId))!;
    const [local, domain] = joined.email.toUpperCase().split("@");
    expect((await readPaintedAnswer(db, group, cookieOf(taken).slice(PAINT_COOKIE.length + 1)))!.email).toBe(`${local}@${domain!.toLowerCase()}`);
    const holders = await db<{ n: number }[]>`
      select count(*)::int as n from app.requests where group_meeting_id = ${groupId} and lower(contact_email) = ${joined.email.toLowerCase()} and closed_at is null
    `;
    expect(holders[0]!.n).toBe(3);
  });

  it("never blocks a member who signs in with Google with an address a painted answer typed first", async () => {
    const { groupId, token } = await hostlessGroup(3);
    const address = `room-${randomUUID().slice(0, 8)}@example.test`;
    expect((await paint(token, { available: friday, email: address, name: "먼저 적은 사람" })).status).toBe(200);
    const signedIn = await googleReturnWith(token, consentOf(address));
    expect(signedIn.back.headers.get("location")).toBe(`${ORIGIN}/booking/${signedIn.bookingId}?google=identified`);
    const rows = await db<{ confirmed: boolean; painted: boolean; state: string }[]>`
      select edit_token_hash is not null as painted, contact_confirmed_email is not null as confirmed, state from app.requests
      where group_meeting_id = ${groupId} and lower(contact_email) = ${address} order by created_at
    `;
    expect(rows).toEqual([
      { confirmed: false, painted: true, state: "gathering" },
      { confirmed: true, painted: false, state: "gathering" },
    ]);
  });

  it("never blocks a host who joins from their own chat with an address a painted answer typed first", async () => {
    const owner = await linkedHost();
    const { groupId, link, token } = await newGroup(owner, 3, "스터디");
    await bindRoom(db, groupId);
    const joiner = await linkedHost([{ day: 0, end: "16:00", location: "성수동 카페거리", start: "14:00", title: "고객 미팅" }], { displayName: "한지수" });
    // Someone typed the joining host's address on a painted answer, which is done at once.
    expect((await paint(token, { available: friday, email: joiner.email, name: "남이 적음" })).status).toBe(200);
    const first = await joinGroupForTool(toolDeps(), await hostSays(joiner, link), { commitments: [], link });
    if (!("queued" in first)) throw new Error(JSON.stringify(first));
    expect(await joinGroupForTool(toolDeps(), await hostSays(joiner, "응"), { commitments: [], confirm: first.fingerprint, link })).toMatchObject({ joined: true });
    const own = await db<{ n: number }[]>`
      select count(*)::int as n from app.requests r join app.group_participants p on p.request_id = r.id
      where r.group_meeting_id = ${groupId} and lower(r.contact_email) = ${joiner.email.toLowerCase()} and r.edit_token_hash is null and p.done_at is not null
    `;
    expect(own[0]!.n).toBe(1);
  });

  it("keeps a typed address off the host's event and emails it the service's own invitation with the event's UID and place", async () => {
    // Six places, so the five answers leave it to the host to close.
    const { groupId, host, token } = await roomGroup(6);
    const signedIn = await googleMember(token, PEOPLE[3]!);
    const evenings = [0, 1, 2, 3, 4].map((offset) => ({ end: new Date(`${day(offset + 1)}T00:00:00+09:00`).toISOString(), start: at(offset, "18:00") }));
    expect((await paint(token, { available: evenings, email: typedGuest, name: "메일 남김" })).status).toBe(200);
    // The Google member's address typed again, under another name: it is a guest already, so it gets nothing more.
    expect((await paint(token, { available: evenings, email: signedIn.email.toUpperCase(), name: "같은 주소" })).status).toBe(200);
    expect((await paint(token, { available: evenings, name: "메일 없음" })).status).toBe(200);
    expect((await paint(token, { available: evenings, email: typedOther, name: "바뀔 주소" })).status).toBe(200);

    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "지금 있는 사람들로 정하자"), {})).toMatchObject({ closed: true });
    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    const choice = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 });
    expect(choice).toMatchObject({ attendees: 1, booked: true, mailed: 2, painted: 1 });
    // The host is told how many, as addresses and participants, and never which address.
    const message = (choice as { message: string }).message;
    expect(message).toContain("1 participant who answered with Google is a guest");
    expect(message).toContain("2 addresses typed on painted answers get Find Me a Time's own invitation email instead");
    expect(message).toContain("1 participant who painted their times and left no email gets no invitation");
    expect(message).not.toContain("typed.guest");

    // The Google event is exactly as before: the Google member alone, no typed address and no typed name.
    const events = google.createdEvents(host.email) as (FakeEvent & { attendees: { email: string; displayName?: string }[] })[];
    expect(events).toHaveLength(1);
    expect(events[0]!.attendees.map((attendee) => attendee.email)).toEqual([signedIn.email]);
    for (const typed of [typedGuest, typedOther, "메일 남김", "같은 주소", "메일 없음", "바뀔 주소"]) expect(JSON.stringify(events[0])).not.toContain(typed);

    // The typed address gets exactly one service invitation, with the event's UID and its place.
    const [group] = await db<{ event_evidence: { iCalUID: string } }[]>`select event_evidence from app.group_meetings where id = ${groupId}`;
    const deliveries = await db<{ attachments: { content: string }[]; id: string; kind: string; parameters: { place: string | null }; recipients: string[]; request_id: string }[]>`
      select d.id, d.kind, d.recipients, d.request_id, d.attachments, d.parameters from app.email_deliveries d join app.requests r on r.id = d.request_id
      where r.group_meeting_id = ${groupId} and d.kind = 'group_invitation'
      order by d.recipients[1]
    `;
    expect(deliveries.map((entry) => entry.recipients)).toEqual([[typedGuest], [typedOther]]);
    const [option] = (await readOptions(db, groupId)).filter((entry) => entry.position === 1);
    const ics = Buffer.from(deliveries[0]!.attachments[0]!.content, "base64").toString("utf8").replaceAll("\r\n ", "");
    expect(ics).toContain(`UID:${group!.event_evidence.iCalUID}`);
    if (option!.mode === "in_person") {
      expect(deliveries[0]!.parameters.place).toBe(option!.place);
      expect(ics).toContain(`LOCATION:${option!.place}`);
    }
    expect(ics).not.toContain(signedIn.email);
    // Nothing of the service's own goes to the Google guest or to a painted answer that left none.
    expect(await db`select 1 from app.email_deliveries d join app.requests r on r.id = d.request_id where r.group_meeting_id = ${groupId} and d.kind = 'group_invitation' and r.edit_token_hash is null`).toHaveLength(0);

    // At dispatch, a hosted meeting's invitation is sent while it is booked and the address is still its answer's, and dropped otherwise.
    const cloudflare = await startFakeCloudflare();
    try {
      const deliver = async (id: string) => {
        const handler = createEmailDeliveryHandler(() => ({
          config: { accountId: "acct_test", apiToken: "cf_test_token", baseUrl: cloudflare.baseUrl, from: "no-reply@findmeatime.com", timeoutMs: 2_000 },
          db,
          env: {},
          tokenKeys: [testTokenKey],
        }));
        expect(await runJob(db, (await jobFor(db, EMAIL_DELIVERY_JOB, `email:${id}`))!.id, handler)).toBe("completed");
        return (await db<{ state: string }[]>`select state from app.email_deliveries where id = ${id}`)[0]!.state;
      };
      expect(await deliver(deliveries[0]!.id)).toBe("accepted");
      expect(cloudflare.messagesTo(typedGuest)[0]!.attachments?.map((attachment) => attachment.filename)).toEqual(["invite.ics"]);
      await db`update app.requests set contact_email = 'someone.else@example.test' where id = ${deliveries[1]!.request_id}`;
      expect(await deliver(deliveries[1]!.id)).toBe("suppressed");
      expect(cloudflare.messagesTo(typedOther)).toHaveLength(0);
    } finally {
      await cloudflare.close();
    }
  });

  it("emails one address at most three group invitations a day across meetings, and tells nobody of the rest", async () => {
    const address = `capped-${randomUUID().slice(0, 8)}@example.test`;
    const deliveredTo = async () =>
      (await db<{ n: number }[]>`select count(*)::int as n from app.email_deliveries where kind = 'group_invitation' and lower(recipients[1]) = ${address}`)[0]!.n;
    const confirmOne = async () => {
      const { groupId, token } = await hostlessGroup(2);
      const response = await paint(token, { available: friday, email: address.toUpperCase(), name: "같은 사람" });
      expect(response.status).toBe(200);
      const { answerId } = (await response.json()) as { answerId: string };
      const group = (await readGroup(db, groupId))!;
      return db.begin((tx) =>
        enqueueGroupInvitations(tx, {
          calendarUrl: `${ORIGIN}/g/${token}/calendar`,
          end: new Date(at(4, "19:00")),
          group,
          invitees: [{ email: address.toUpperCase(), requestId: answerId, typed: true }],
          start: new Date(at(4, "18:00")),
          tokenKey: testTokenKey,
        }),
      );
    };
    for (let index = 0; index < GROUP_INVITATIONS_PER_ADDRESS_DAY; index += 1) expect(await confirmOne()).toBe(1);
    // The fourth in 24 hours is not recorded, and the booking goes on as for any other.
    expect(await confirmOne()).toBe(0);
    expect(await deliveredTo()).toBe(GROUP_INVITATIONS_PER_ADDRESS_DAY);
    // The cap is on typed addresses alone: the same address as a Google member's is still invited, and is not counted.
    const { groupId: verifiedGroup, token: verifiedToken } = await hostlessGroup(2);
    const verified = await paint(verifiedToken, { available: friday, name: "구글 멤버" });
    const { answerId: verifiedRequest } = (await verified.json()) as { answerId: string };
    const invited = await db.begin(async (tx) => {
      // As a participation that did not paint: no edit token.
      await tx`update app.requests set edit_token_hash = null, contact_email = ${address} where id = ${verifiedRequest}`;
      return enqueueGroupInvitations(tx, {
        calendarUrl: `${ORIGIN}/g/${verifiedToken}/calendar`,
        end: new Date(at(4, "19:00")),
        group: (await readGroup(tx, verifiedGroup))!,
        invitees: [{ email: address, requestId: verifiedRequest, typed: false }],
        start: new Date(at(4, "18:00")),
        tokenKey: testTokenKey,
      });
    });
    expect(invited).toBe(1);
    expect(await confirmOne()).toBe(0);
    // A day later the address can get one again.
    await db`update app.email_deliveries set created_at = created_at - interval '25 hours' where kind = 'group_invitation' and lower(recipients[1]) = ${address}`;
    expect(await confirmOne()).toBe(1);
  });

  it("bounds a meeting's invitations by its people: one per address, and no more typed addresses than painted answers it takes", async () => {
    const { groupId, token } = await hostlessGroup(3);
    // Painted answers stop at the meeting's number of people, whatever address they type.
    for (const [index, email] of [one, two, one].entries()) {
      expect((await paint(token, { available: friday, email, name: `칠함${index}` })).status).toBe(200);
    }
    // The third reached the number and closed the meeting (design 28).
    const over = await paint(token, { available: friday, email: "three@example.test", name: "넘침" });
    expect(over.status).toBe(409);
    expect(await over.json()).toMatchObject({ code: "group_closed" });
    // At confirmation each address is invited once.
    await db`update app.group_meetings set state = 'closed', closed_at = now() where id = ${groupId}`;
    await db`
      insert into app.group_meeting_options (group_meeting_id, position, mode, place, starts_at, ends_at, missing_request_ids)
      values (${groupId}, 1, 'unplaced', null, ${at(4, "18:00")}, ${at(4, "19:00")}, ${[] as string[]})
    `;
    expect(await chooseGroupOption(closeDeps(), groupId, 1)).toMatchObject({ booked: true, mailed: 2 });
    const recipients = await db<{ recipients: string[] }[]>`
      select d.recipients from app.email_deliveries d join app.requests r on r.id = d.request_id where r.group_meeting_id = ${groupId} and d.kind = 'group_invitation'
    `;
    expect(recipients.map((entry) => entry.recipients[0]).sort()).toEqual([one, two].sort());
  });

  it("sends a painted answer's typed address no expiry notice: it is for the invitation alone", async () => {
    const { token } = await roomGroup(3);
    const signedIn = await googleMember(token, PEOPLE[3]!);
    const painted = await paint(token, { available: friday, email: "only-invite@example.test", name: "알림 없음" });
    const { answerId } = (await painted.json()) as { answerId: string };
    // Nobody books: both answers expire, as after a close nobody confirmed.
    await db`update app.requests set expires_at = now() - interval '1 minute' where id in ${db([answerId, signedIn.requestId])}`;
    await db.begin((tx) => createRequestExpiryHandler(() => testNotices)(tx, { attempts: 1, fence: 1, id: randomUUID(), kind: "request_expiry", maxAttempts: 1, payload: {} }));
    expect(await db`select state from app.requests where id = ${answerId}`).toEqual([{ state: "expired" }]);
    expect(await db`select 1 from app.email_deliveries where request_id = ${answerId}`).toHaveLength(0);
    // A Google member of a hosted meeting is told, as before.
    expect((await db<{ kind: string }[]>`select kind from app.email_deliveries where request_id = ${signedIn.requestId}`).map((row) => row.kind)).toContain("status_expired");
  });
});

describe("a group meeting with no room binding", () => {
  it("keeps group-scheduling's flow: no grid, no one-send answer and no painting", async () => {
    const host = await linkedHost();
    const { groupId, token } = await newGroup(host, 2);
    const joined = await joinWithGoogle(token, PEOPLE[1]!);
    expect((await roomView(joined.bookingId)).status).toBe(404);
    expect((await send(joined.bookingId, "0".repeat(64))).status).toBe(404);
    expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" })).status).toBe(404);
    expect(await doneCount(db, groupId)).toBe(0);
    // The same account continuing again is told it already joined, as before.
    expect(await joinAgain(token, joined)).toBe(`${ORIGIN}/g/${token}?google=joined`);
  });
});

describe("booking a room meeting with a painted participant", () => {
  it("finds options with the painted answer and invites only the members who signed in with Google", async () => {
    const { groupId, host, token } = await roomGroup(3);
    const signedIn = [await googleMember(token, PEOPLE[3]!), await googleMember(token, PEOPLE[1]!)];
    // The painted member can make any weekday from 18:00.
    const evenings = [0, 1, 2, 3, 4].map((offset) => ({ end: new Date(`${day(offset + 1)}T00:00:00+09:00`).toISOString(), start: at(offset, "18:00") }));
    expect((await paint(token, { available: evenings, name: "직접 칠한 사람" })).status).toBe(200);
    // The painted answer brought the done count to the number and closed the meeting (design 28).
    expect((await readGroup(db, groupId))!.state).toBe("closed");

    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    const options = await readOptions(db, groupId);
    expect(options.length).toBeGreaterThan(0);
    // The painted answer is in the options: each fits it, or names it as missing.
    for (const option of options) {
      const fits = evenings.some((span) => Date.parse(span.start) <= option.start.getTime() && option.end.getTime() <= Date.parse(span.end));
      expect(fits || option.missing.includes("직접 칠한 사람")).toBe(true);
    }

    const choice = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 });
    expect(choice).toMatchObject({ attendees: 2, booked: true });
    const events = google.createdEvents(host.email) as (FakeEvent & { attendees: { email: string; displayName?: string }[] })[];
    expect(events).toHaveLength(1);
    expect(events[0]!.attendees.map((attendee) => attendee.email).sort()).toEqual(signedIn.map((entry) => entry.email).sort());
    expect(JSON.stringify(events[0])).not.toContain("직접 칠한 사람");
    const states = await db<{ state: string }[]>`select state from app.requests where group_meeting_id = ${groupId} and state <> 'draft'`;
    expect(states.map((row) => row.state)).toEqual(["booked", "booked", "booked"]);
  });
});

// ---------------------------------------------------------------------------
// The security review's fixes (H1, M1 to M3, L1 to L6)

// Continue with Google on a new draft of the link and come back with this
// consent, the browser carrying any extra cookie; returns the callback's answer.
async function googleReturnWith(token: string, consent: FakeConsent, extraCookie = "") {
  const started = await startGroup(token, randomUUID());
  expect(started.status).toBe(201);
  const { bookingId } = (await started.json()) as { bookingId: string };
  google.setConsent(consent);
  const deps = harness.googleDeps();
  const consentStart = await createGoogleStartHandler(() => deps)(
    new Request(`${ORIGIN}/connections/google/start`, {
      body: new URLSearchParams({ bookingId, language: "ko", purpose: "request", timezone: "Asia/Seoul" }),
      headers: { "content-type": "application/x-www-form-urlencoded", origin: ORIGIN, "x-forwarded-for": "10.9.8.7" },
      method: "POST",
    }),
  );
  const binding = (consentStart.headers.get("set-cookie") ?? "").split(";")[0]!;
  const screen = await fetch(consentStart.headers.get("location")!, { redirect: "manual" });
  const back = await createGoogleCallbackHandler(() => deps)(
    new Request(screen.headers.get("location")!, { headers: { cookie: [binding, extraCookie].filter(Boolean).join("; "), "x-forwarded-for": "10.9.8.7" } }),
  );
  return { back, bookingId };
}

const consentOf = (email: string, overrides: Partial<NonNullable<FakeConsent["identity"]>> = {}): FakeConsent => ({
  decision: "approve",
  identity: { email, email_verified: true, name: "새 사람", sub: `sub-${randomUUID()}`, ...overrides },
  refreshToken: `1//room-${randomUUID()}`,
  scopes: ALL_SCOPES,
});

describe("bounded writes under the meeting's lock", () => {
  it("refuses a change of the same answer within a couple of seconds, painted or Google", async () => {
    const { token } = await roomGroup(3);
    const first = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
    const cookie = cookieOf(first);
    const { answerId } = (await first.json()) as { answerId: string };
    const soon = await paint(token, { available: [{ end: at(2, "20:00"), start: at(2, "18:00") }], name: "박서연" }, cookie);
    expect(soon.status).toBe(429);
    expect(soon.headers.get("retry-after")).toBe(String(EDIT_INTERVAL_SECONDS));
    expect(((await soon.json()) as { code: string }).code).toBe("too_soon");
    expect((await times(answerId)).map((time) => time.end)).toContain(at(4, "18:00"));
    await settle(answerId);
    expect((await paint(token, { available: [{ end: at(2, "20:00"), start: at(2, "18:00") }], name: "박서연" }, cookie)).status).toBe(200);

    const joined = await googleMember(token, PEOPLE[3]!);
    const again = await send(joined.bookingId, null, [{ end: at(3, "12:00"), start: at(3, "10:00") }]);
    expect(again.status).toBe(429);
    expect(((await again.json()) as { error: { reason: string } }).error.reason).toBe("answer_changed_recently");
    await settle(joined.requestId);
    expect((await send(joined.bookingId, null, [{ end: at(3, "12:00"), start: at(3, "10:00") }])).status).toBe(200);
  });

  it("answers busy at once instead of queueing behind a meeting row another write holds", async () => {
    const { groupId, token } = await roomGroup(3);
    const joined = await googleMember(token, PEOPLE[3]!);
    await settle(joined.requestId);
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    let held!: () => void;
    const holding = new Promise<void>((resolve) => (held = resolve));
    const holder = db.begin(async (tx) => {
      await tx`select id from app.group_meetings where id = ${groupId} for update`;
      held();
      await released;
    });
    await holding;
    try {
      const started = Date.now();
      const painted = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
      expect(painted.status).toBe(503);
      expect(painted.headers.get("retry-after")).toBe(String(EDIT_INTERVAL_SECONDS));
      expect(((await painted.json()) as { code: string }).code).toBe("busy");
      const changed = await send(joined.bookingId, null, [{ end: at(3, "12:00"), start: at(3, "10:00") }]);
      expect(changed.status).toBe(429);
      expect(((await changed.json()) as { error: { reason: string } }).error.reason).toBe("answer_busy");
      expect(Date.now() - started).toBeLessThan(8_000);
    } finally {
      release();
      await holder;
    }
    expect(await db`select 1 from app.requests where group_meeting_id = ${groupId} and edit_token_hash is not null`).toHaveLength(0);
  });

  it("refuses bad spans on the Google path too, and stores nothing", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[3]!);
    const { body } = await roomView(joined.bookingId);
    for (const unavailable of [[{ end: at(0, "04:00"), start: at(0, "03:00") }], [{ end: at(-1, "20:00"), start: at(-1, "19:00") }], [{ end: at(0, "19:10"), start: at(0, "19:00") }]]) {
      expect((await send(joined.bookingId, body.fingerprint, unavailable)).status).toBe(400);
    }
    expect(await times(joined.requestId)).toEqual([]);
    expect((await roomView(joined.bookingId)).body.done).toBe(false);
  });
});

describe("painted answers bounded per meeting, per network and per browser", () => {
  it("counts painted answers toward the network's creations and refuses past the bound for one host", async () => {
    const { host, token } = await roomGroup(3);
    const address = "203.0.113.77";
    const source = sourceHash(testTokenKey, new Request(ORIGIN, { headers: { "x-forwarded-for": address } }));
    await db`
      insert into app.request_creations (source_hash, host_account_id)
      select ${source}, ${host.hostAccountId} from generate_series(1, ${PAINTED_PER_SOURCE_HOST_DAY - 1})
    `;
    try {
      expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" }, undefined, address)).status).toBe(200);
      const [counted] = await db<{ count: number }[]>`
        select count(*)::int as count from app.request_creations where source_hash = ${source} and host_account_id = ${host.hostAccountId}
      `;
      expect(counted!.count).toBe(PAINTED_PER_SOURCE_HOST_DAY);
      const past = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "최우진" }, undefined, address);
      expect(past.status).toBe(429);
      expect(((await past.json()) as { code: string }).code).toBe("rate_limited");
      // Another network still paints.
      expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "최우진" })).status).toBe(200);
    } finally {
      await db`delete from app.request_creations where source_hash = ${source}`;
    }
  });

  it("keeps a browser that answered with Google from painting, and one that painted from adding a Google answer", async () => {
    const { groupId, token } = await roomGroup(3);
    // A Google return marks its browser on the link's path.
    const email = `room-${randomUUID().slice(0, 8)}@example.test`;
    const { back } = await googleReturnWith(token, consentOf(email));
    expect(back.status).toBe(303);
    const marker = back.headers.getSetCookie().find((entry) => entry.startsWith(`${ROOM_GOOGLE_COOKIE}=`))!;
    expect(marker).toMatch(new RegExp(`^${ROOM_GOOGLE_COOKIE}=[0-9a-f-]{36}; Path=/g/${token}; Max-Age=\\d+; HttpOnly; SameSite=Lax$`));
    const refused = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "또 다른 나" }, marker.split(";")[0]);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { code: string }).code).toBe("answered_with_google");

    // A painted browser's Google return adds no participation.
    const painted = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
    const paintedMarker = cookieOf(painted, "fmat_painted_");
    expect(paintedMarker).toMatch(/^fmat_painted_[0-9a-f]{16}=1$/);
    const second = await googleReturnWith(token, consentOf(`room-${randomUUID().slice(0, 8)}@example.test`), paintedMarker);
    expect(second.back.headers.get("location")).toBe(`${ORIGIN}/g/${token}?google=painted`);
    const [draft] = await db<{ state: string }[]>`
      select r.state from app.requests r join app.booking_links l on l.request_id = r.id
      where l.link_hash = encode(sha256(convert_to(${second.bookingId}, 'UTF8')), 'hex')
    `;
    expect(draft!.state).toBe("draft");
    const identified = await db`select 1 from app.requests where group_meeting_id = ${groupId} and contact_email is not null`;
    expect(identified).toHaveLength(1);
  });
});

describe("what the host reads of painted answers", () => {
  it("cleans a typed name, and refuses one that is empty or reads as a link", async () => {
    const { token } = await roomGroup(3);
    for (const name of ["www.example.com", "박서연 bit.ly/x", " ​‮ ", "가".repeat(61)]) {
      const refused = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name });
      expect(refused.status).toBe(400);
      expect(((await refused.json()) as { code: string }).code).toBe("invalid_name");
    }
    const cleaned = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: " 박\u0000서‮연\n " });
    const { answerId } = (await cleaned.json()) as { answerId: string };
    const [row] = await db<{ requester_name: string }[]>`select requester_name from app.requests where id = ${answerId}`;
    expect(row!.requester_name).toBe("박 서연");
  });

  it("marks painted names in the host's progress, options and close notice, and says those with no email get no invitation", async () => {
    // Four places, so the three answers leave it to the host to close.
    const { groupId, host, token } = await roomGroup(4);
    await googleMember(token, PEOPLE[3]!);
    await googleMember(token, PEOPLE[1]!);
    // Late at night only, when the host never meets: in no option for everyone.
    expect((await paint(token, { available: [{ end: at(1, "23:30"), start: at(1, "22:30") }], name: "직접 칠한 사람" })).status).toBe(200);

    const progress = await groupProgressForTool(toolDeps(), await hostSays(host, "몇 명 했어?"));
    expect(progress.groups[0]).toMatchObject({ done: 3, painted: 1 });
    expect(progress.groups[0]!.doneNames).toContain("직접 칠한 사람(직접 칠함, 로그인 안 함)");

    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "지금 있는 사람들로 정하자"), {})).toMatchObject({ closed: true });
    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    const notices = (await im.outbox({ hostAccountId: host.hostAccountId, kind: "notice" })).filter((row) => row.state !== "cancelled");
    const text = textOf((await im.send(notices.at(-1)!.id)).sent).join("\n");
    expect(text).toContain("3명이 답했어요. 그중 1명은 구글 없이 칠하고 메일을 남기지 않아서 초대장이 가지 않아요.");
    expect(text).toContain("직접 칠한 사람(직접 칠함, 로그인 안 함)님 불가");

    const choice = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 });
    expect(choice).toMatchObject({ attendees: 2, booked: true, painted: 1 });
    expect((choice as { message: string }).message).toContain("left no email gets no invitation");
  });

  it("books an event with no attendees when every participant painted", async () => {
    const { groupId, host, token } = await roomGroup(2);
    const daytime = [0, 1, 2, 3, 4].map((offset) => ({ end: at(offset, "21:00"), start: at(offset, "10:00") }));
    for (const name of ["박서연", "최우진"]) expect((await paint(token, { available: daytime, name })).status).toBe(200);
    // The second painted answer reached the number and closed it (design 28).
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
    expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
    const choice = await chooseGroupOptionForTool(toolDeps(), await hostSays(host, "1번으로 해줘"), { position: 1 });
    expect(choice).toMatchObject({ attendees: 0, booked: true, painted: 2 });
    const events = google.createdEvents(host.email) as (FakeEvent & { attendees?: unknown[] })[];
    expect(events).toHaveLength(1);
    expect(events[0]!.attendees ?? []).toEqual([]);
  });
});

describe("the room flow's edges", () => {
  it("leads back to the answer only for the same verified address", async () => {
    const { token } = await roomGroup(3);
    const joined = await googleMember(token, PEOPLE[3]!);
    // Another address is another member.
    const other = await googleReturnWith(token, consentOf(`room-${randomUUID().slice(0, 8)}@example.test`));
    expect(other.back.headers.get("location")).toBe(`${ORIGIN}/booking/${other.bookingId}?google=identified`);
    // The same address unverified by Google is told it already joined, and is not led in.
    const unverified = await googleReturnWith(token, consentOf(joined.email, { email_verified: false }));
    expect(unverified.back.headers.get("location")).toBe(`${ORIGIN}/g/${token}?google=joined`);
  });

  it("keeps the room flow for a meeting whose binding is detached or ended", async () => {
    for (const binding of [{ detached: true }, { ended: true }]) {
      const host = await linkedHost();
      const { token, groupId } = await newGroup(host, 3, "스터디");
      await bindRoom(db, groupId, binding);
      const joined = await joinWithGoogle(token, PEOPLE[3]!);
      expect((await roomView(joined.bookingId)).status).toBe(200);
      expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" })).status).toBe(200);
    }
  });

  it("never takes group-scheduling's question from a room meeting's member", async () => {
    const { token } = await roomGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[3]!);
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: [joined.email] })).status).toBe(200);
    const answered = await command(joined.bookingId, "request.group.answer", { commitments: [{ allDay: false, end: at(2, "12:00"), start: at(2, "10:00") }] });
    expect(answered.status).toBe(404);
    const { body } = await roomView(joined.bookingId);
    expect((await send(joined.bookingId, body.fingerprint)).status).toBe(200);
    expect((await times(joined.requestId)).every((time) => time.source === "calendar")).toBe(true);
  });
});

describe("the paint route", () => {
  it("refuses a cross-site request and one that is not JSON", async () => {
    const { token } = await roomGroup(3);
    const body = { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" };
    expect((await call(paintRoute, { token }, `/g/${token}/answer`, { body, headers: { origin: "https://elsewhere.example" } })).status).toBe(403);
    expect((await call(paintRoute, { token }, `/g/${token}/answer`, { body, headers: { "content-type": "text/plain" } })).status).toBe(415);
  });

  it("sets its cookies Secure under an https origin", async () => {
    const { token } = await roomGroup(3);
    const https = "https://findmeatime.test";
    const route = createRoomPaintHandler(() => ({ appOrigin: https, db, tokenKey: () => testTokenKey }));
    const response = await route(
      new Request(`${https}/g/${token}/answer`, {
        body: JSON.stringify({ available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" }),
        headers: { "content-type": "application/json", origin: https, "x-forwarded-for": "10.4.5.6" },
        method: "POST",
      }),
      { params: Promise.resolve({ token }) },
    );
    expect(response.status).toBe(200);
    const cookies = response.headers.getSetCookie();
    expect(cookies).toHaveLength(2);
    for (const entry of cookies) expect(entry.endsWith("; Secure")).toBe(true);
  });

  it("reports what happened to a painted answer, never its token, name or typed email", async () => {
    const { groupId, token } = await roomGroup(3);
    const events: { distinctId: string; event: string; properties: Record<string, unknown> }[] = [];
    setAnalyticsSinkForTests({ capture: (message) => events.push(message), flush: () => Promise.resolve() });
    try {
      const first = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], email: "seoyeon.secret@example.test", name: "박서연" });
      const { answerId } = (await first.json()) as { answerId: string };
      await settle(answerId);
      await paint(token, { available: [{ end: at(3, "21:00"), start: at(3, "18:00") }], name: "박서연" }, cookieOf(first));
      await paint(token, { answer: answerId, available: [{ end: at(3, "21:00"), start: at(3, "18:00") }], name: "남" });
      const mine = events.filter((entry) => entry.event === ROOM_PAINT_OPERATION || entry.properties.operation === ROOM_PAINT_OPERATION);
      expect(mine.map((entry) => [entry.event, entry.properties.outcome ?? entry.properties.reason])).toEqual([
        [ROOM_PAINT_OPERATION, "created"],
        [ROOM_PAINT_OPERATION, "changed"],
        ["command_failed", "painted_answer_not_yours"],
      ]);
      expect(new Set(mine.map((entry) => entry.distinctId))).toEqual(new Set([anonymousAnalyticsId("group_meeting", groupId)]));
      const sent = JSON.stringify(mine);
      for (const secret of ["박서연", "seoyeon.secret", cookieOf(first).split("=")[1]!, groupId, answerId]) expect(sent).not.toContain(secret);
    } finally {
      setAnalyticsSinkForTests(undefined);
    }
  });
});

describe("a room meeting with no host (design 12)", () => {
  it("lets a member choose which calendars are read", async () => {
    const { token } = await hostlessGroup(3);
    const joined = await joinWithGoogle(token, PEOPLE[0]!);
    const before = await roomView(joined.bookingId);
    const chosen = ["개인", "수업 시간표"].map((name) => joined.calendarIds[name]!);
    expect((await command(joined.bookingId, "calendar.select", { calendarIds: chosen })).status).toBe(200);
    const after = await roomView(joined.bookingId);
    expect(after.body.events.length).toBeGreaterThan(before.body.events.length);
    expect((await send(joined.bookingId, after.body.fingerprint)).status).toBe(200);
  });

  it("lets members answer in two taps or by painting with no host to check, sends no creation email, and closes when the number is done", async () => {
    const { groupId, token } = await hostlessGroup(3);
    const joined = await googleMember(token, PEOPLE[3]!);
    const [request] = await db<{ host_account_id: string | null; state: string }[]>`select host_account_id, state from app.requests where id = ${joined.requestId}`;
    expect(request).toEqual({ host_account_id: null, state: "gathering" });
    expect(await db`select 1 from app.email_deliveries where request_id = ${joined.requestId}`).toHaveLength(0);
    // The consent round trip had no host either.
    const [consent] = await db<{ host_account_id: string | null }[]>`
      select host_account_id from app.requester_oauth_transactions where request_id = ${joined.requestId} order by created_at desc limit 1
    `;
    expect(consent!.host_account_id).toBeNull();
    const { body } = await roomView(joined.bookingId);
    expect(body.done).toBe(true);
    // Its calendar was read once, at the send: the calendar grant is gone, and no place is kept.
    expect(await db`select 1 from app.requester_grants where request_id = ${joined.requestId} and kind = 'calendar' and revoked_at is null`).toHaveLength(0);
    expect(await db`select 1 from app.requester_grants where request_id = ${joined.requestId} and kind = 'calendar' and revoked_at is not null`).toHaveLength(1);
    expect(await db`select 1 from app.group_unavailable_times where request_id = ${joined.requestId} and place is not null`).toHaveLength(0);
    expect(await db`select 1 from app.group_unavailable_times where request_id = ${joined.requestId} and source = 'calendar'`).not.toHaveLength(0);
    // It still changes the times it painted, with no calendar read.
    await settle(joined.requestId);
    expect((await send(joined.bookingId, null, [{ end: at(1, "21:00"), start: at(1, "20:00") }])).status).toBe(200);
    // A lost link is not emailed again: the way back is Google on the room's link.
    const retryKey = randomUUID();
    const asked = await createLinkResendRouteHandler(() => ({ appOrigin: ORIGIN, db, tokenKey: () => testTokenKey }))(
      new Request(`${ORIGIN}/api/booking-links/resend`, { body: JSON.stringify({ email: joined.email, retryKey }), headers: { "content-type": "application/json", origin: ORIGIN }, method: "POST" }),
    );
    expect(asked.status).toBeLessThan(300);
    const [attempt] = await db<{ id: string }[]>`
      select id from app.link_resend_attempts where address_hash = ${addressHash(testTokenKey, joined.email)} and retry_key = ${retryKey}
    `;
    const resendJob = await jobFor(db, LINK_RESEND_JOB, `attempt:${attempt!.id}`);
    expect(await runJob(db, resendJob!.id, createLinkResendHandler(() => ({ origin: ORIGIN, tokenKey: testTokenKey, tokenKeys: [testTokenKey] })))).toBe("completed");
    expect(await db`select 1 from app.email_deliveries where request_id = ${joined.requestId} and kind = 'link_resend'`).toHaveLength(0);
    // Its own pages speak of the group, never of a host.
    expect((await readRequesterView(db, joined.requestId))!.host.displayName).toBe("your KakaoTalk group");
    // A requester command that needs a host refuses a participation with none (lockOpenRequest).
    expect((await command(joined.bookingId, "request.withdraw", {})).status).not.toBe(200);
    expect(await db`select state from app.requests where id = ${joined.requestId}`).toEqual([{ state: "gathering" }]);

    expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" })).status).toBe(200);
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    // The third done answer closes it, the painted one counted (design 28).
    const second = await googleMember(token, PEOPLE[4]!);
    expect((await readGroup(db, groupId))!.state).toBe("closed");
    expect(await doneCount(db, groupId)).toBe(3);

    // Nobody confirms: a done member's request expires as after any close, and they get no email of it.
    await db`update app.requests set expires_at = now() - interval '1 minute' where id = ${second.requestId}`;
    await db.begin((tx) => createRequestExpiryHandler(() => testNotices)(tx, { attempts: 1, fence: 1, id: randomUUID(), kind: "request_expiry", maxAttempts: 1, payload: {} }));
    expect(await db`select state from app.requests where id = ${second.requestId}`).toEqual([{ state: "expired" }]);
    expect(await db`select 1 from app.email_deliveries where request_id = ${second.requestId}`).toHaveLength(0);
  });

  it("counts painted answers of a meeting with no host per organizer, the bound a host would key", async () => {
    const { organizerHash, token } = await hostlessGroup(3);
    const address = "203.0.113.78";
    const source = sourceHash(testTokenKey, new Request(ORIGIN, { headers: { "x-forwarded-for": address } }));
    await db`
      insert into app.request_creations (source_hash, host_account_id, organizer_hash)
      select ${source}, null, ${organizerHash} from generate_series(1, ${PAINTED_PER_SOURCE_HOST_DAY - 1})
    `;
    try {
      expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" }, undefined, address)).status).toBe(200);
      const [counted] = await db<{ count: number }[]>`
        select count(*)::int as count from app.request_creations where source_hash = ${source} and organizer_hash = ${organizerHash} and host_account_id is null
      `;
      expect(counted!.count).toBe(PAINTED_PER_SOURCE_HOST_DAY);
      const past = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "최우진" }, undefined, address);
      expect(past.status).toBe(429);
      // Another organizer's meeting from the same network still paints.
      const other = await hostlessGroup(3);
      expect((await paint(other.token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "최우진" }, undefined, address)).status).toBe(200);
    } finally {
      await db`delete from app.request_creations where source_hash = ${source}`;
    }
  });
});
