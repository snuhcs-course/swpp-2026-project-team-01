import { createHash, randomBytes, randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { RoomAnswerView } from "../../lib/contracts/group-meeting";
import { createGroupCloseHandler, readOptions } from "../../lib/server/group-close";
import { chooseGroupOptionForTool, closeGroupForTool } from "../../lib/server/group-host-tools";
import { doneCount, GROUP_CLOSE_JOB, readGroup, seatedCount } from "../../lib/server/group-meetings";
import { createRoomPaintHandler, MAX_PAINTED_ANSWERS, PAINT_COOKIE, readPaintedAnswer } from "../../lib/server/group-room-answers";
import { createRoomAnswerHandler } from "../../lib/server/requester-routes";
import type { FakeEvent, FakeGoogle } from "./support/fake-google";
import { at, day, groupMeetingHarness, type Joined, PEOPLE, type Person } from "./support/group-meetings";
import { call, ORIGIN } from "./support/guests";
import { jobFor, runJob, testTokenKey } from "./support/requests";
import { bindRoom } from "./support/room-meetings";

// A room meeting's link (group-chat-scheduling task 2.5; design 4, D4, D15):
// a group meeting bound to a KakaoTalk room, over the routes the browser calls.
// A member continues with Google and is done with one send of a grid that
// holds their calendar's busy times; comes back and changes the times they
// painted until the close, and their calendar is not read again; another
// member paints the times they can make with no sign-in, as a participant
// request with no grant and no email that only the device holding its edit
// token can change; painted answers never close the meeting; and the booked
// event invites only the members who signed in. A group meeting with no room
// binding keeps group-scheduling's flow. The room binding is inserted
// directly, since nothing outside tests creates one yet.

const harness = groupMeetingHarness();
const { closeDeps, command, db, fixtureOf, guest, hostSays, joinAgain, joinWithGoogle, linkedHost, newGroup, startGroup, toolDeps } = harness;
let google: FakeGoogle;
beforeAll(() => {
  google = harness.google;
});

const paintRoute = createRoomPaintHandler(() => ({ appOrigin: ORIGIN, db, tokenKey: () => testTokenKey }));

function paint(token: string, body: unknown, cookie?: string) {
  return call(paintRoute, { token }, `/g/${token}/answer`, { body, headers: cookie ? { cookie } : {} });
}

// The device's cookie, as the browser sends it back: "fmat_paint=<token>".
function cookieOf(response: Response) {
  return (response.headers.get("set-cookie") ?? "").split(";")[0]!;
}

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

async function roomView(bookingId: string) {
  const response = await call(createRoomAnswerHandler(() => guest), { bookingId }, `/api/requests/${bookingId}/room-answer`);
  return { body: (await response.json()) as RoomAnswerView, status: response.status };
}

function send(bookingId: string, fingerprint: string | null, unavailable: { start: string; end: string }[] = []) {
  return command(bookingId, "request.group.room_answer", { fingerprint, unavailable });
}

async function roomGroup(participants: number) {
  const host = await linkedHost();
  const group = await newGroup(host, participants, "스터디");
  await bindRoom(db, group.groupId);
  return { ...group, host };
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
    // busy times are on the grid, with no event titles.
    const shown = await roomView(joined.bookingId);
    expect(shown.status).toBe(200);
    expect(shown.body).toMatchObject({ calendar: "read", done: false, progress: { done: 0, open: true, participants: 3 }, unavailable: [] });
    expect(shown.body.busy).toEqual([
      { end: at(1, "22:00"), start: at(1, "18:00") },
      { end: at(2, "21:00"), start: at(2, "19:00") },
    ]);
    expect(JSON.stringify(shown.body)).not.toContain("알바");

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

    // Their calendar gains an event after they sent; nothing reads it.
    const { fixture } = fixtureOf(PEOPLE[0]!, joined.email, [{ day: 3, end: "21:00", start: "18:00", title: "새 일정" }]);
    google.setFixture(joined.refreshToken, fixture({ ...joined.calendarIds }));
    const reads = eventReads();

    // Opening their link again shows what they sent and the done count.
    const again = await roomView(joined.bookingId);
    expect(again.body).toEqual({ ...shown.body, done: true, fingerprint: null, progress: { done: 1, open: true, participants: 3 }, unavailable: [{ end: at(0, "20:00"), start: at(0, "19:00") }] });
    const changed = await send(joined.bookingId, null, [{ end: at(3, "12:00"), start: at(3, "10:00") }]);
    expect(changed.status).toBe(200);
    expect((await times(joined.requestId)).filter((time) => time.source === "stated")).toEqual([{ end: at(3, "12:00"), place: null, source: "stated", start: at(3, "10:00") }]);
    expect((await times(joined.requestId)).filter((time) => time.source === "calendar")).toHaveLength(2);
    expect(eventReads()).toBe(reads);

    // Continuing with Google again on the shared link leads back to their own answer.
    expect(await joinAgain(token, joined)).toBe(`${ORIGIN}/booking/${joined.bookingId}?google=returned`);

    // Once the host closes the meeting, the answer stays as it is.
    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "지금 있는 사람들로 정하자"), {})).toMatchObject({ closed: true });
    expect((await send(joined.bookingId, null, [])).status).toBe(409);
    expect((await times(joined.requestId)).filter((time) => time.source === "stated")).toHaveLength(1);
  });
});

describe("painting without Google", () => {
  it("stores a painted answer with a typed name, no email and no grant, and its unpainted times as unavailable", async () => {
    const { groupId, token } = await roomGroup(3);
    const response = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
    expect(response.status).toBe(200);
    // The edit token lives only in an HttpOnly cookie scoped to this link.
    expect(response.headers.get("set-cookie")).toMatch(new RegExp(`^${PAINT_COOKIE}=[A-Za-z0-9_-]{43}; Path=/g/${token}; Max-Age=\\d+; HttpOnly; SameSite=Lax$`));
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
    expect(await readPaintedAnswer(db, group, device)).toEqual({ answerId, available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
    expect(await readPaintedAnswer(db, group, randomBytes(32).toString("base64url"))).toBeNull();
  });

  it("changes the device's own answer on its next send instead of adding one", async () => {
    const { groupId, token } = await roomGroup(3);
    const first = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "박서연" });
    const cookie = cookieOf(first);
    const { answerId } = (await first.json()) as { answerId: string };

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

  it("never closes the meeting on painted answers: the link still admits, and signed-in members fill it", async () => {
    const { groupId, token } = await roomGroup(2);
    for (const name of ["박서연", "최우진"]) {
      expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name })).status).toBe(200);
    }
    // Painted answers reach the number: still collecting, still admitting.
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    expect((await startGroup(token, randomUUID())).status).toBe(201);

    const first = await googleMember(token, PEOPLE[3]!);
    expect((await roomView(first.bookingId)).body.progress).toEqual({ done: 3, open: true, participants: 2 });
    expect((await readGroup(db, groupId))!.state).toBe("collecting");
    // The second signed-in member takes the last place and closes it.
    await googleMember(token, PEOPLE[1]!);
    expect((await readGroup(db, groupId))!.state).toBe("closed");
  });

  it("refuses painted times outside the range or off its slots, and painted answers past the bound", async () => {
    const { token } = await roomGroup(3);
    for (const available of [
      [{ end: at(0, "09:00"), start: at(0, "08:10") }],
      [{ end: at(5, "21:00"), start: at(5, "18:00") }],
      [{ end: at(0, "18:00"), start: at(0, "19:00") }],
    ]) {
      expect((await paint(token, { available, name: "박서연" })).status).toBe(400);
    }
    for (let index = 0; index < MAX_PAINTED_ANSWERS; index += 1) {
      expect((await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: `칠한 사람 ${index}` })).status).toBe(200);
    }
    const past = await paint(token, { available: [{ end: at(4, "21:00"), start: at(4, "18:00") }], name: "한 명 더" });
    expect(past.status).toBe(409);
    expect(((await past.json()) as { code: string }).code).toBe("painted_full");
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
    expect((await readGroup(db, groupId))!.state).toBe("collecting");

    expect(await closeGroupForTool(toolDeps(), await hostSays(host, "지금 있는 사람들로 정하자"), {})).toMatchObject({ closed: true });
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
