import { randomUUID } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { createGroupCloseHandler, groupEventId, readOptions } from "../../lib/server/group-close";
import { chooseGroupOptionForTool, closeGroupForTool, groupRef } from "../../lib/server/group-host-tools";
import { doneCount, GROUP_CLOSE_JOB, readGroup } from "../../lib/server/group-meetings";
import { recordGroupAnswersForTool } from "../../lib/server/request-tools";
import { createRequesterStateHandler } from "../../lib/server/requester-routes";
import type { FakeGoogle } from "./support/fake-google";
import { ALL_SCOPES, groupMeetingHarness, type Joined, PEOPLE } from "./support/group-meetings";
import { call, ORIGIN } from "./support/guests";
import { holdLock, inOrder, within } from "./support/locks";
import { jobFor, runJob } from "./support/requests";
import { indexRequesterSession } from "./support/scheduling";

// Two callers acting on one group meeting at once (group-scheduling design 7
// and 8). Each race is forced into one order rather than left to timing: the
// test holds a row lock in its own transaction (the group, or a participant's
// answers), starts the first caller, waits until it queues behind the lock,
// starts the second, waits until it queues too, and lets them go; or it holds
// the host's event insert at the Google stand-in so another caller acts while
// that write is in flight. The order the code takes its locks in (the group,
// then a participant's request) decides each outcome, and a wrong order
// shows as a deadlock, a double seat or a lost participant.

const harness = groupMeetingHarness();
const {
  answer,
  atReview,
  chooseCalendars,
  closeDeps,
  closedWithOptions,
  confirm,
  db,
  doneParticipant,
  fixtureOf,
  googleReturn,
  guest,
  hostSays,
  im,
  joinWithGoogle,
  linkedHost,
  newGroup,
  review,
  startGroup,
  toolDeps,
} = harness;
let google: FakeGoogle;
beforeAll(() => {
  google = harness.google;
});

const holdGroup = (groupId: string) => holdLock(db, (tx) => tx`select id from app.group_meetings where id = ${groupId} for update`);

async function stateOf(requestId: string) {
  const [row] = await db<{ state: string }[]>`select state from app.requests where id = ${requestId}`;
  return row!.state;
}

async function answering(joined: Joined) {
  const session = await indexRequesterSession(db, joined.requestId);
  return (input: Parameters<typeof recordGroupAnswersForTool>[2]) =>
    recordGroupAnswersForTool(db, { auth: session.auth, callId: randomUUID(), sessionId: session.sessionId }, input);
}

async function runClose(groupId: string) {
  const job = (await jobFor(db, GROUP_CLOSE_JOB, `group:${groupId}`))!;
  expect(await runJob(db, job.id, createGroupCloseHandler(() => closeDeps()))).toBe("completed");
  return readOptions(db, groupId);
}

async function noticesTo(hostAccountId: string) {
  return (await im.outbox({ hostAccountId, kind: "notice" })).filter((row) => row.state !== "cancelled");
}

describe("the host's choice made twice at once", () => {
  it("books one event when the same option is chosen twice at once", async () => {
    const { groupId, host, leaves, stays } = await closedWithOptions();
    const ref = groupRef(groupId);
    const eventId = groupEventId((await readGroup(db, groupId))!);
    const turns = [await hostSays(host, "1번으로 해줘"), await hostSays(host, "1번으로 해줘")];

    const hold = google.holdInserts(host.email);
    const choices = turns.map((turn) => chooseGroupOptionForTool(toolDeps(), turn, { group: ref, position: 1 }));
    for (const choice of choices) choice.catch(() => {});
    try {
      // Both writes reach Google, under the group's one event ID, before either is answered.
      const held = await within(hold.arrived(2));
      expect(held === "pending" ? held : held.map((event) => event.id)).toEqual([eventId, eventId]);
    } finally {
      hold.release();
    }

    const results = await Promise.all(choices);
    expect(results).toEqual(
      expect.arrayContaining([expect.objectContaining({ already: false, booked: true }), expect.objectContaining({ already: true, booked: true })]),
    );
    const events = google.createdEvents(host.email);
    expect(events).toHaveLength(1);
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: 1, event_id: events[0]!.id, state: "booked" });
    expect([await stateOf(stays.requestId), await stateOf(leaves.requestId)]).toEqual(["booked", "booked"]);
  });

  it("books one option when two are chosen at once, and tells the other caller the first is still being written", async () => {
    const { groupId, host, options } = await closedWithOptions();
    const ref = groupRef(groupId);
    const turns = [await hostSays(host, "1번으로 해줘"), await hostSays(host, "아니 2번으로 해줘")];

    const hold = google.holdInserts(host.email);
    const choices = [1, 2].map((position, index) => chooseGroupOptionForTool(toolDeps(), turns[index]!, { group: ref, position }));
    for (const choice of choices) choice.catch(() => {});
    let winner: number;
    let other: Awaited<(typeof choices)[number]> | "pending";
    try {
      const held = await within(hold.arrived(1));
      if (held === "pending") throw new Error("No event write reached Google.");
      // The write in flight is the reserved option's.
      winner = (await readGroup(db, groupId))!.chosen_position!;
      expect(Date.parse(held[0]!.start.dateTime!)).toBe(options.find((option) => option.position === winner)!.start.getTime());
      // The other caller is answered while it is in flight, and writes nothing.
      other = await within(choices[winner === 1 ? 1 : 0]!);
    } finally {
      hold.release();
    }
    expect(other).toEqual({ booked: false, note: expect.any(String), problem: "booking_in_progress" });

    expect(await choices[winner - 1]).toMatchObject({ already: false, booked: true });
    expect(google.createdEvents(host.email)).toHaveLength(1);
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: winner, state: "booked" });
  });
});

describe("a participant's step during a close or a booking", () => {
  it("closes on the last confirmation while another participant answers the question, without a deadlock", async () => {
    const host = await linkedHost();
    const { groupId, token } = await newGroup(host, 2);
    await doneParticipant(token, PEOPLE[3]!);
    const last = await atReview(token, PEOPLE[0]!);
    const late = await joinWithGoogle(token, PEOPLE[4]!);
    await chooseCalendars(late);
    const lateAnswers = await answering(late);

    const [confirmed, answered] = await inOrder(
      db,
      await holdGroup(groupId),
      () => confirm(last.joined.bookingId, last.shown.fingerprint),
      () => lateAnswers({ travelMode: "transit", usualPlace: "잠실 롯데월드타워" }),
    );
    expect(confirmed.status).toBe(200);
    expect(await confirmed.json()).toMatchObject({ result: { closed: true, done: true } });
    // The close took the place first; the late answer finds its request closed.
    expect(answered).toEqual({ message: "The request is closed; nothing changed.", recorded: false });
    expect(await readGroup(db, groupId)).toMatchObject({ state: "closed" });
    expect(await doneCount(db, groupId)).toBe(2);
    expect(await stateOf(late.requestId)).toBe("expired");
    expect(await db`select usual_place, travel_mode, answered_at from app.group_participants where request_id = ${late.requestId}`).toEqual([
      { answered_at: null, travel_mode: null, usual_place: null },
    ]);
  });

  it("books while a done participant writes again, without a deadlock", async () => {
    const { groupId, host, leaves, stays } = await closedWithOptions();
    const ref = groupRef(groupId);
    const staysAnswers = await answering(stays);
    const turn = await hostSays(host, "1번으로 해줘");

    // The choice is reserved and its event is being written ...
    const hold = google.holdInserts(host.email);
    const choosing = chooseGroupOptionForTool(toolDeps(), turn, { group: ref, position: 1 });
    choosing.catch(() => {});
    let held: Awaited<ReturnType<typeof holdGroup>>;
    try {
      expect(await within(hold.arrived(1))).not.toBe("pending");
      // ... and the group is held, so the booking waits to be recorded while the participant writes.
      held = await holdGroup(groupId);
    } finally {
      hold.release();
    }
    const [choice, answered] = await inOrder(db, held, () => choosing, () => staysAnswers({ usualPlace: "어딘가" }));

    expect(choice).toMatchObject({ already: false, attendees: 2, booked: true });
    expect(answered).toEqual({ message: "The request is closed; nothing changed.", recorded: false });
    expect([await stateOf(stays.requestId), await stateOf(leaves.requestId)]).toEqual(["booked", "booked"]);
    expect(await readGroup(db, groupId)).toMatchObject({ chosen_position: 1, state: "booked" });
    expect(google.createdEvents(host.email)).toHaveLength(1);
  });

  it("counts a participant who finishes while the host closes the group early", async () => {
    const host = await linkedHost();
    const { groupId, ref, token } = await newGroup(host, 3);
    await doneParticipant(token, PEOPLE[3]!);
    const { joined, shown } = await atReview(token, PEOPLE[0]!);
    const closeTurn = await hostSays(host, "지금 있는 사람들로 정하자");

    // Their own answers are held, so the host's close arrives while they finish.
    const [finished, closed] = await inOrder(
      db,
      await holdLock(db, (tx) => tx`select request_id from app.group_participants where request_id = ${joined.requestId} for update`),
      () => confirm(joined.bookingId, shown.fingerprint),
      () => closeGroupForTool(toolDeps(), closeTurn, { group: ref }),
    );
    expect(finished.status).toBe(200);
    expect(closed).toMatchObject({ closed: true });
    // Told they are done, they are counted: their request stays open and the host hears of two.
    expect(await doneCount(db, groupId)).toBe(2);
    expect(await stateOf(joined.requestId)).toBe("gathering");
    expect((await runClose(groupId)).length).toBeGreaterThan(0);
    const notices = await noticesTo(host.hostAccountId);
    expect(notices).toHaveLength(1);
  });

  it("closes once when the host closes early as the last participant finishes, in either order", async () => {
    for (const order of ["host first", "participant first"] as const) {
      const host = await linkedHost();
      const { groupId, ref, token } = await newGroup(host, 2);
      await doneParticipant(token, PEOPLE[3]!);
      const { joined, shown } = await atReview(token, PEOPLE[0]!);
      const closeTurn = await hostSays(host, "지금 있는 사람들로 정하자");
      const close = () => closeGroupForTool(toolDeps(), closeTurn, { group: ref });
      const finish = () => confirm(joined.bookingId, shown.fingerprint);

      const held = await holdGroup(groupId);
      const [closed, finished] = order === "host first" ? await inOrder(db, held, close, finish) : (await inOrder(db, held, finish, close)).reverse() as [Awaited<ReturnType<typeof close>>, Response];

      if (order === "host first") {
        expect(closed).toMatchObject({ closed: true });
        expect(finished.status).toBe(409);
        expect(await finished.json()).toMatchObject({ error: { category: "request_closed" } });
        expect(await stateOf(joined.requestId)).toBe("expired");
        expect(await doneCount(db, groupId)).toBe(1);
      } else {
        expect(finished.status).toBe(200);
        expect(await finished.json()).toMatchObject({ result: { closed: true, done: true } });
        expect(closed).toEqual({ closed: false, problem: "not_collecting" });
        expect(await doneCount(db, groupId)).toBe(2);
      }
      // Either way the group closed once and the host hears once.
      expect((await runClose(groupId)).length).toBeGreaterThan(0);
      expect(await noticesTo(host.hostAccountId)).toHaveLength(1);
    }
  });
  it("leaves out a draft that signs in while the host closes the group, and does not identify it", async () => {
    const host = await linkedHost();
    const { groupId, ref, token } = await newGroup(host, 3);
    await doneParticipant(token, PEOPLE[3]!);
    const opened = await startGroup(token, randomUUID());
    expect(opened.status).toBe(201);
    const { bookingId } = (await opened.json()) as { bookingId: string };
    const [draft] = await db<{ expires_at: Date; id: string }[]>`
      select id, expires_at from app.requests where group_meeting_id = ${groupId} and state = 'draft'
    `;
    const person = PEOPLE[0]!;
    const email = `${person.key}-${randomUUID().slice(0, 8)}@example.test`;
    const refreshToken = `1//participant-${randomUUID()}`;
    google.setConsent({ decision: "approve", identity: { email, email_verified: true, name: person.name, sub: `sub-${randomUUID()}` }, refreshToken, scopes: ALL_SCOPES });
    google.setFixture(refreshToken, fixtureOf(person, email).fixture());
    const signIn = await googleReturn(bookingId);
    const closeTurn = await hostSays(host, "지금 있는 사람들로 정하자");

    // The close holds the group; the sign-in holds its draft and waits for the group.
    const [closed, back] = await inOrder(db, await holdGroup(groupId), () => closeGroupForTool(toolDeps(), closeTurn, { group: ref }), signIn);
    expect(closed).toMatchObject({ closed: true });
    // The sign-in then finds the group closed: the draft is not identified and takes no place.
    // They go back to the shared link, which shows the closed screen, not to
    // the generic sign-in page that offers a start without Google.
    expect(back.status).toBe(303);
    expect(back.headers.get("location")).toBe(`${ORIGIN}/g/${token}?google=failed`);
    expect(await db`select state, contact_email from app.requests where id = ${draft!.id}`).toEqual([{ contact_email: null, state: "draft" }]);
    expect(await doneCount(db, groupId)).toBe(1);
    // The close skipped the draft it found locked; it expires on its own schedule, as any draft does.
    const [after] = await db<{ expires_at: Date }[]>`select expires_at from app.requests where id = ${draft!.id}`;
    expect(after!.expires_at).toEqual(draft!.expires_at);
  });
});

describe("the shared link opened at once", () => {
  it("admits two people who open it for the last place at once, and lets only one of them take it", async () => {
    const host = await linkedHost();
    const { groupId, token } = await newGroup(host, 2);
    await doneParticipant(token, PEOPLE[3]!);

    // Opening takes no place: both are let in.
    const nonces = [randomUUID(), randomUUID()];
    const opened = await Promise.all(nonces.map((nonce) => startGroup(token, nonce)));
    expect(opened.map((response) => response.status)).toEqual([201, 201]);
    const ready: { joined: Joined; shown: Awaited<ReturnType<typeof review>> }[] = [];
    for (const [index, person] of [PEOPLE[0]!, PEOPLE[4]!].entries()) {
      const joined = await joinWithGoogle(token, person, nonces[index]);
      await chooseCalendars(joined);
      await answer(joined);
      ready.push({ joined, shown: await review(joined.bookingId) });
    }

    const [first, second] = await inOrder(
      db,
      await holdGroup(groupId),
      () => confirm(ready[0]!.joined.bookingId, ready[0]!.shown.fingerprint),
      () => confirm(ready[1]!.joined.bookingId, ready[1]!.shown.fingerprint),
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ result: { closed: true, done: true } });
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: { category: "request_closed" } });
    expect(await doneCount(db, groupId)).toBe(2);
    expect(await stateOf(ready[1]!.joined.requestId)).toBe("expired");
    // The one turned away is told the meeting is full.
    const view = await call(createRequesterStateHandler(() => guest), { bookingId: ready[1]!.joined.bookingId }, "/state");
    expect(await view.json()).toMatchObject({ groupFull: true, open: false });
  });

  it("starts nothing for someone who opens it as the last place is taken", async () => {
    const host = await linkedHost();
    const { groupId, token } = await newGroup(host, 2);
    await doneParticipant(token, PEOPLE[3]!);
    const { joined, shown } = await atReview(token, PEOPLE[0]!);

    const [confirmed, opened] = await inOrder(
      db,
      await holdGroup(groupId),
      () => confirm(joined.bookingId, shown.fingerprint),
      () => startGroup(token, randomUUID()),
    );
    expect(confirmed.status).toBe(200);
    expect(opened.status).toBe(404);
    expect(await opened.json()).toMatchObject({ code: "group_closed" });
    expect(await db`select id from app.requests where group_meeting_id = ${groupId}`).toHaveLength(2);
  });

  it("takes one participation when one Google account comes back in two tabs at once", async () => {
    const host = await linkedHost();
    const { groupId, token } = await newGroup(host, 3);
    const person = PEOPLE[3]!;
    const tabs: string[] = [];
    for (const nonce of [randomUUID(), randomUUID()]) tabs.push(((await (await startGroup(token, nonce)).json()) as { bookingId: string }).bookingId);

    const email = `${person.key}-${randomUUID().slice(0, 8)}@example.test`;
    const refreshToken = `1//participant-${randomUUID()}`;
    google.setConsent({ decision: "approve", identity: { email, email_verified: true, name: person.name, sub: `sub-${randomUUID()}` }, refreshToken, scopes: ALL_SCOPES });
    google.setFixture(refreshToken, fixtureOf(person, email).fixture());
    const returns = [await googleReturn(tabs[0]!), await googleReturn(tabs[1]!)];

    const backs = await inOrder(db, await holdGroup(groupId), returns[0]!, returns[1]!);
    expect(backs.map((back) => back.headers.get("location"))).toEqual([`${ORIGIN}/booking/${tabs[0]}?google=identified`, `${ORIGIN}/g/${token}?google=joined`]);
    expect(await db`select state from app.requests where group_meeting_id = ${groupId} and lower(contact_email) = ${email}`).toEqual([{ state: "gathering" }]);
    expect(await db`select count(*)::int as count from app.requests where group_meeting_id = ${groupId} and state = 'draft'`).toEqual([{ count: 1 }]);
  });
});
