import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GOOGLE_CALENDAR_SCOPES } from "../../lib/contracts/google-scopes";
import { senderHash } from "../../lib/server/agentmail";
import { approveCommand } from "../../lib/server/bookings";
import { eventIdFor } from "../../lib/server/calendar-events";
import { assignHandle } from "../../lib/server/handles";
import { type BookingDependencies, cancelMeeting, recordAgreement, createEmailMeetingBookingHandler, EMAIL_MEETING_BOOKING_JOB } from "../../lib/server/email-meeting-booking";
import { recordGoogleGrant } from "../../lib/server/provider-grants";
import { cancelEmailMeetingForTool, settleEmailMeetingForTool, stopEmailMeetingForTool } from "../../lib/server/host-email-meeting-tools";
import { createMeetingExpiryHandler, MEETING_EXPIRY_JOB, stopMeeting } from "../../lib/server/email-meetings";
import { insertPerson, readPeople } from "../../lib/server/email-meeting-people";
import { bindingContext } from "../../lib/server/imessage-links";
import { sessionIdHash } from "../../lib/server/model-limits";
import { imessageHash } from "../../lib/server/photon-receiver";
import { sealToken } from "../../lib/server/token-encryption";
import { agreeForTool, checkTimeForTool, offerTimesForTool, setTermsForTool, settleForTool, setTimezoneForTool } from "../../lib/server/email-meeting-tools";
import { createCalendarHost, fakeGoogleConfig, runJob } from "./support/calendar-host";
import { testDatabase } from "./support/database";
import { emailHarness } from "./support/email";
import { type FakeAgentMail, startFakeAgentMail } from "./support/fake-agentmail";
import { type FakeEvent, type FakeGoogle, startFakeGoogle } from "./support/fake-google";
import { makeHostReady } from "./support/ready-host";
import { testTokenKey, uniqueEmail } from "./support/requests";
import { agreedRequest, asHost, bookingDeps, bookingOf, runBooking as runRequestBooking } from "./support/booking";
import { calendarKey, revisionOf, settingsFor } from "./support/scheduling";

// Email meeting offers and booking (host-email-cc tasks 4.4 and 5.1) against
// the local stack, the AgentMail stand-in and a fixed calendar on the fake
// Google: three offers in every zone named, an attendee's suggestion that fits
// and one that does not, booking under the meeting's fixed event ID once
// everyone agrees, a time taken before booking that brings new offers, the
// host's check_first, two meetings settling the same time, and cancellation.

const db = testDatabase();
let agentmail: FakeAgentMail;
let google: FakeGoogle;
const email = emailHarness(db, () => agentmail);
const { deliver, endTurn, inbox, receiptDeps } = email;
const on = () => receiptDeps({ delegation: true });

beforeAll(async () => {
  agentmail = await startFakeAgentMail();
  google = await startFakeGoogle();
  await email.register();
});

afterAll(async () => {
  await agentmail?.close();
  await google?.close();
  await db.end();
});

// The request suites seal their hosts' grants with calendarKey.
const deps = (): BookingDependencies => ({ calendar: fakeGoogleConfig(google), db, tokenKey: testTokenKey, tokenKeys: [testTokenKey, calendarKey] });

type Host = { readonly email: string; readonly calendarId: string; readonly hostAccountId: string; readonly refreshToken: string | null };

async function calendarHost(events: FakeEvent[] = []) {
  const host = await createCalendarHost(db, testTokenKey);
  await db`update app.google_identities set email_hash = ${senderHash(testTokenKey, host.email)} where host_account_id = ${host.hostAccountId}`;
  // Ready as confirmation leaves a host, then with the grant the fake Google knows.
  const { handle } = await makeHostReady(db, host.hostAccountId);
  await recordGoogleGrant(db, testTokenKey, { grantedScopes: [...GOOGLE_CALENDAR_SCOPES], hostAccountId: host.hostAccountId, refreshToken: host.refreshToken! });
  await db`
    update app.host_settings set settings = ${db.json(settingsFor(host.email, { handle, meetingMode: "online" }) as never)}
    where host_account_id = ${host.hostAccountId}
  `;
  const calendars = [{ accessRole: "owner", conferenceSolutionTypes: ["hangoutsMeet"], id: host.email, primary: true, summary: "Work" }];
  const setEvents = (list: FakeEvent[]) => google.setFixture(host.refreshToken!, { calendars, events: { [host.email]: list } });
  setEvents(events);
  return { ...host, calendarId: host.email, setEvents };
}

async function startMeeting(host: Host, attendees = 1) {
  const people = Array.from({ length: attendees }, (_entry, index) => ({ address: uniqueEmail(`guest${index + 1}`), name: `Guest ${index + 1}` }));
  const first = await deliver(
    { cc: [inbox], from: `Ada Lovelace <${host.email}>`, subject: "Sync", text: "Find us 30 minutes.", to: people.map((entry) => `${entry.name} <${entry.address}>`) },
    on(),
  );
  expect(first.outcome).toBe("started");
  const [meeting] = await db<{ id: string; discussion_id: string }[]>`
    select m.id, d.id as discussion_id from app.email_meetings m
    join app.discussions d on d.principal_type = 'email_meeting' and d.principal_id = m.id
    where m.inbox_id = ${inbox} and m.thread_id = ${first.message.thread_id}
  `;
  const meetingId = meeting!.id;

  // The turn now serving an input, as the conversation layer records it.
  const serve = async (inputId: string) => {
    const [input] = await db<{ session_id: string }[]>`select session_id from app.conversation_inputs where id = ${inputId}`;
    await db`update app.agent_sessions set current_input_id = ${inputId} where session_id = ${input!.session_id}`;
    return { auth: { attributes: { audience: "email_meeting" }, principalId: `email:${meetingId}`, principalType: "user" }, callId: randomUUID(), sessionId: input!.session_id } as never;
  };
  const inputs = () =>
    db<{ id: string }[]>`
      select i.id from app.conversation_inputs i join app.email_meeting_inputs m on m.input_id = i.id
      where m.meeting_id = ${meetingId} order by i.accepted_at
    `;
  const [hostInput] = await inputs();
  const hostCall = await serve(hostInput!.id);
  await endTurn(hostInput!.id, "Three times.");

  // A later message from one of the people, served by the next turn.
  let serving: string | null = null;
  const from = async (person: { address: string; name: string }, text: string) => {
    // The turn serving the previous message ends first, as the session owner records it.
    if (serving) await endTurn(serving, "Noted.");
    const received = await deliver(
      { cc: [inbox], from: `${person.name} <${person.address}>`, inReplyTo: first.message.message_id, text, threadId: first.message.thread_id, to: [host.email] },
      on(),
    );
    expect(received.outcome).toBe("forwarded");
    const list = await inputs();
    serving = list.at(-1)!.id;
    return serve(serving);
  };
  return { from, hostCall, meetingId, people };
}

async function meetingRow(meetingId: string) {
  const [row] = await db<{ state: string; event_id: string | null; booked_start: Date | null; event_attempt: number }[]>`
    select state, event_id, booked_start, event_attempt from app.email_meetings where id = ${meetingId}
  `;
  return row!;
}

async function bookingJob(meetingId: string) {
  const [job] = await db<{ id: string }[]>`
    select id from app.jobs where kind = ${EMAIL_MEETING_BOOKING_JOB} and payload ->> 'meetingId' = ${meetingId} and state = 'pending'
  `;
  return job?.id ?? null;
}

const runBooking = async (meetingId: string) => runJob(db, (await bookingJob(meetingId))!, createEmailMeetingBookingHandler(deps));

async function meetingReplies(meetingId: string) {
  return db<{ kind: string }[]>`select kind from app.email_replies where email_meeting_id = ${meetingId} order by created_at`;
}

// The offer view of an offer_times result.
type Offered = { offer: number; times: string[]; state: string };

describe("offers", () => {
  it("offers three times from the calendar, in the host's zone and each one a person named", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host);
    const call = await meeting.from(meeting.people[0]!, "I'm in New York.");
    expect((await setTimezoneForTool(deps(), call, { timezone: "America/New_York" })).ok).toBe(true);

    const result = (await offerTimesForTool(deps(), call, {})) as { ok: boolean; offers: Offered[] };
    expect(result.ok).toBe(true);
    expect(result.offers).toHaveLength(3);
    for (const offer of result.offers) {
      expect(offer.times).toHaveLength(2);
      expect(offer.times[0]).toContain("Asia/Seoul");
      expect(offer.times[1]).toContain("America/New_York");
    }
    // Asked again, the same three stand: nothing new is offered.
    const again = (await offerTimesForTool(deps(), call, {})) as { newOffers: number[]; offers: Offered[] };
    expect(again.newOffers).toEqual([]);
    expect(again.offers).toHaveLength(3);
    // Asked for other times, three later ones join them, none repeated.
    const more = (await offerTimesForTool(deps(), call, { more: true })) as { newOffers: number[]; offers: Offered[] };
    expect(more.newOffers).toEqual([4, 5, 6]);
    expect(new Set(more.offers.map((offer) => offer.times[0])).size).toBe(6);
  });

  it("takes an attendee's suggestion that fits and refuses one that does not", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host, 2);
    // A weekday at least a week ahead, 11:00 in Seoul.
    const day = new Date(Date.now() + 8 * 86_400_000);
    while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
    const date = day.toISOString().slice(0, 10);
    host.setEvents([{ end: { dateTime: `${date}T12:00:00+09:00` }, id: "busy-1", start: { dateTime: `${date}T11:00:00+09:00` }, status: "confirmed" }]);

    const busyCall = await meeting.from(meeting.people[0]!, `How about ${date} 11:00?`);
    expect(await checkTimeForTool(deps(), busyCall, { start: `${date}T11:00` })).toMatchObject({ fits: false, ok: true });
    const fitCall = await meeting.from(meeting.people[0]!, `Or ${date} 14:00?`);
    const fits = (await checkTimeForTool(deps(), fitCall, { start: `${date}T14:00` })) as { fits: boolean; offers: (Offered & { agreedBy: string[] })[] };
    expect(fits, JSON.stringify(fits)).toMatchObject({ fits: true });
    // The attendee who suggested it agrees to it; the other has not yet.
    expect(fits.offers.at(-1)!.agreedBy).toEqual(["Attendee 1"]);
    expect((await meetingRow(meeting.meetingId)).state).toBe("offering");
  });
});

describe("booking", () => {
  it("books once every attendee agrees, under the meeting's fixed event ID with them as guests", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host, 2);
    await offerTimesForTool(deps(), meeting.hostCall, {});

    const first = await meeting.from(meeting.people[0]!, "Option 2 works.");
    expect((await agreeForTool(deps(), first, { offer: 2 })).ok).toBe(true);
    expect((await meetingRow(meeting.meetingId)).state).toBe("offering");
    const second = await meeting.from(meeting.people[1]!, "2 is fine for me too.");
    expect(await agreeForTool(deps(), second, { offer: 2 })).toMatchObject({ ok: true });
    expect((await meetingRow(meeting.meetingId)).state).toBe("booking");

    await runBooking(meeting.meetingId);
    const row = await meetingRow(meeting.meetingId);
    expect(row.state).toBe("booked");
    expect(row.event_id).toBe(eventIdFor(meeting.meetingId));
    const [event] = google.createdEvents(host.calendarId);
    expect(event!.id).toBe(row.event_id);
    expect((event!.attendees as { email: string }[]).map((entry) => entry.email).sort()).toEqual(meeting.people.map((entry) => entry.address).sort());
    expect(await meetingReplies(meeting.meetingId)).toContainEqual({ kind: "booked" });
  });

  it("offers new times when the settled time was taken before booking", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host);
    const offered = (await offerTimesForTool(deps(), meeting.hostCall, {})) as { offers: Offered[] };
    const [first] = await db<{ starts_at: Date; ends_at: Date }[]>`
      select starts_at, ends_at from app.email_meeting_offers where meeting_id = ${meeting.meetingId} and position = 1
    `;
    const call = await meeting.from(meeting.people[0]!, "1 please.");
    await agreeForTool(deps(), call, { offer: 1 });
    expect(offered.offers).toHaveLength(3);

    // Someone else takes the time before the job runs.
    host.setEvents([{ end: { dateTime: first!.ends_at.toISOString() }, id: "taken", start: { dateTime: first!.starts_at.toISOString() }, status: "confirmed" }]);
    await runBooking(meeting.meetingId);

    expect((await meetingRow(meeting.meetingId)).state).toBe("offering");
    expect(google.createdEvents(host.calendarId)).toEqual([]);
    const [gone] = await db<{ state: string }[]>`select state from app.email_meeting_offers where meeting_id = ${meeting.meetingId} and position = 1`;
    expect(gone!.state).toBe("gone");
    expect(await meetingReplies(meeting.meetingId)).toContainEqual({ kind: "offers" });
    const open = await db`select id from app.email_meeting_offers where meeting_id = ${meeting.meetingId} and state = 'open'`;
    expect(open.length).toBeGreaterThanOrEqual(3);
  });

  it("waits for the host when they asked to check first, and books when the host names the time", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host);
    expect((await setTermsForTool(deps(), meeting.hostCall, { checkFirst: true })).ok).toBe(true);
    await offerTimesForTool(deps(), meeting.hostCall, {});
    const call = await meeting.from(meeting.people[0]!, "Option 3.");
    await agreeForTool(deps(), call, { offer: 3 });
    expect((await meetingRow(meeting.meetingId)).state).toBe("awaiting_host");
    expect(await bookingJob(meeting.meetingId)).toBeNull();

    // An attendee cannot settle it; the host can.
    expect((await settleForTool(deps(), call, { offer: 3 })).ok).toBe(false);
    const hostReply = await meeting.from({ address: host.email, name: "Ada Lovelace" }, "3 is good, book it.");
    expect(await settleForTool(deps(), hostReply, { offer: 3 })).toMatchObject({ ok: true });
    await runBooking(meeting.meetingId);
    expect((await meetingRow(meeting.meetingId)).state).toBe("booked");
  });

  it("books one of two meetings of a host that settle the same time, and gives the other new times", async () => {
    const host = await calendarHost();
    const a = await startMeeting(host);
    const b = await startMeeting(host);
    await offerTimesForTool(deps(), a.hostCall, {});
    await offerTimesForTool(deps(), b.hostCall, {});
    const [time] = await db<{ starts_at: Date }[]>`select starts_at from app.email_meeting_offers where meeting_id = ${a.meetingId} and position = 1`;
    const local = new Date(time!.starts_at.getTime() + 9 * 3_600_000).toISOString().slice(0, 16);
    for (const meeting of [a, b]) {
      const hostReply = await meeting.from({ address: host.email, name: "Ada Lovelace" }, `Book ${local}.`);
      expect((await settleForTool(deps(), hostReply, { start: local })).ok).toBe(true);
    }

    await Promise.all([runBooking(a.meetingId), runBooking(b.meetingId)]);
    const states = [(await meetingRow(a.meetingId)).state, (await meetingRow(b.meetingId)).state].sort();
    expect(states).toEqual(["booked", "offering"]);
    expect(google.createdEvents(host.calendarId)).toHaveLength(1);
  });

  it("makes one event from two last agreements arriving together", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host, 2);
    await offerTimesForTool(deps(), meeting.hostCall, {});
    const [offer] = await db<{ id: string }[]>`select id from app.email_meeting_offers where meeting_id = ${meeting.meetingId} and position = 1`;
    const persons = await db<{ id: string }[]>`select id from app.email_meeting_people where meeting_id = ${meeting.meetingId} and role = 'attendee'`;
    // Both agreements land in parallel transactions; neither may miss the other.
    const outcomes = await Promise.all(
      persons.map((person, index) =>
        db.begin((tx) => recordAgreement(tx, deps(), { meetingId: meeting.meetingId, offerId: offer!.id, personId: person.id, providerMessageId: `<agree-${index}@x>` })),
      ),
    );
    expect(outcomes.filter((outcome) => outcome === "booking")).toHaveLength(1);
    const jobs = await db`select id from app.jobs where kind = ${EMAIL_MEETING_BOOKING_JOB} and payload ->> 'meetingId' = ${meeting.meetingId}`;
    expect(jobs).toHaveLength(1);
    await runBooking(meeting.meetingId);
    expect((await meetingRow(meeting.meetingId)).state).toBe("booked");
    expect(google.createdEvents(host.calendarId)).toHaveLength(1);
  });

  it("reads the event back after a lost insert response and records it once", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host);
    await offerTimesForTool(deps(), meeting.hostCall, {});
    await agreeForTool(deps(), await meeting.from(meeting.people[0]!, "1."), { offer: 1 });
    google.setFixture(host.refreshToken!, {
      calendars: [{ accessRole: "owner", conferenceSolutionTypes: ["hangoutsMeet"], id: host.calendarId, primary: true, summary: "Work" }],
      events: { [host.calendarId]: [] },
      insertBehavior: { [host.calendarId]: "lost_after_create" },
    });
    await runBooking(meeting.meetingId);
    const row = await meetingRow(meeting.meetingId);
    expect(row.state).toBe("booked");
    expect(google.createdEvents(host.calendarId).map((event) => event.id)).toEqual([eventIdFor(meeting.meetingId)]);
    expect((await meetingReplies(meeting.meetingId)).filter((reply) => reply.kind === "booked")).toHaveLength(1);
  });

  it("gives way to an approved request reserved for the same time", async () => {
    // A request of the host, agreed for Monday 10:00 in Seoul and awaiting approval.
    const request = await agreedRequest(db, google);
    const [settings] = await db<{ handle: string }[]>`select settings ->> 'handle' as handle from app.host_settings where host_account_id = ${request.hostAccountId}`;
    await db.begin((tx) => assignHandle(tx, request.hostAccountId, settings!.handle));
    const [identity] = await db<{ email: string }[]>`select email from app.google_identities where host_account_id = ${request.hostAccountId}`;
    await db`update app.google_identities set email_hash = ${senderHash(testTokenKey, identity!.email)} where host_account_id = ${request.hostAccountId}`;
    const host = { calendarId: request.calendarId, email: identity!.email, hostAccountId: request.hostAccountId, refreshToken: request.refreshToken };

    // The host settles the same time in an email meeting, then approves the request.
    const meeting = await startMeeting(host);
    const local = new Date(Date.parse(request.start) + 9 * 3_600_000).toISOString().slice(0, 16);
    const hostReply = await meeting.from({ address: host.email, name: "Ada Lovelace" }, `Book ${local}.`);
    expect(await settleForTool(deps(), hostReply, { start: local })).toMatchObject({ ok: true });
    const approved = await asHost(db, request.hostAccountId, request.requestId, approveCommand, { version: 1 }, { expectedRevision: await revisionOf(db, request.requestId) });
    if (!approved.ok) throw new Error(`approve failed: ${approved.error.category}`);

    // The meeting's recheck finds the reserved booking, so the request books it.
    await runBooking(meeting.meetingId);
    expect((await meetingRow(meeting.meetingId)).state).toBe("offering");
    await runRequestBooking(db, bookingDeps(db, google), approved.result.bookingId);
    expect((await bookingOf(db, approved.result.bookingId)).state).toBe("confirmed");
    expect(google.createdEvents(request.calendarId)).toHaveLength(1);
  });

  it("cancels a booked meeting through Google and tells the thread", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host);
    await offerTimesForTool(deps(), meeting.hostCall, {});
    await agreeForTool(deps(), await meeting.from(meeting.people[0]!, "1."), { offer: 1 });
    await runBooking(meeting.meetingId);
    expect((await meetingRow(meeting.meetingId)).state).toBe("booked");

    expect(await cancelMeeting(deps(), meeting.meetingId)).toBe(true);
    expect((await meetingRow(meeting.meetingId)).state).toBe("cancelled");
    expect(google.createdEvents(host.calendarId)).toEqual([]);
    expect(await meetingReplies(meeting.meetingId)).toContainEqual({ kind: "cancelled" });
    // A second cancel finds nothing to do.
    expect(await cancelMeeting(deps(), meeting.meetingId)).toBe(false);
  });
});

// Review fixes: a booking whose attempts run out, a stop that arrives while
// booking, a stopped meeting's event cancelled by the host, and a display
// name that is an address.
describe("booking edges", () => {
  it("releases the time and tells the host when the booking job's attempts run out", async () => {
    const host = await calendarHost();
    await bindMessenger(host.hostAccountId);
    const meeting = await startMeeting(host);
    await offerTimesForTool(deps(), meeting.hostCall, {});
    await agreeForTool(deps(), await meeting.from(meeting.people[0]!, "1."), { offer: 1 });
    const [row] = await db<{ booking_attempt: string; event_attempt: number }[]>`select booking_attempt, event_attempt from app.email_meetings where id = ${meeting.meetingId}`;
    const handler = createEmailMeetingBookingHandler(deps);
    await db.begin((tx) =>
      handler.onExhausted!(tx, { attempts: 8, fence: 1, id: randomUUID(), kind: EMAIL_MEETING_BOOKING_JOB, maxAttempts: 8, payload: { attempt: row!.booking_attempt, meetingId: meeting.meetingId } }),
    );
    const after = await meetingRow(meeting.meetingId);
    expect(after.state).toBe("offering");
    expect(after.event_attempt).toBe(row!.event_attempt + 1);
    expect(await meetingReplies(meeting.meetingId)).toContainEqual({ kind: "offers" });
    expect(await noticesOf(`email_meeting_failed:${meeting.meetingId}:${row!.booking_attempt}`)).toHaveLength(1);
    // The expiry is checked again, since the first check may have skipped the booking meeting.
    expect(await db`select id from app.jobs where kind = ${MEETING_EXPIRY_JOB} and dedupe_key like ${`${meeting.meetingId}:release:%`}`).toHaveLength(1);
  });

  it("keeps the event of a meeting stopped while booking without a booked reply, and lets the host cancel it", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host);
    await offerTimesForTool(deps(), meeting.hostCall, {});
    await agreeForTool(deps(), await meeting.from(meeting.people[0]!, "1."), { offer: 1 });
    expect((await meetingRow(meeting.meetingId)).state).toBe("booking");
    expect(await stopMeeting(deps(), meeting.meetingId, { by: "participant" })).toBe(true);

    await runBooking(meeting.meetingId);
    const row = await meetingRow(meeting.meetingId);
    expect(row.state).toBe("stopped");
    expect(row.booked_start).not.toBeNull();
    expect(google.createdEvents(host.calendarId)).toHaveLength(1);
    const kinds = (await meetingReplies(meeting.meetingId)).map((reply) => reply.kind);
    expect(kinds.filter((kind) => kind === "stopped")).toHaveLength(1);
    expect(kinds).not.toContain("booked");

    expect(await cancelMeeting(deps(), meeting.meetingId)).toBe(true);
    expect((await meetingRow(meeting.meetingId)).state).toBe("cancelled");
    expect(google.createdEvents(host.calendarId)).toEqual([]);
    expect((await meetingReplies(meeting.meetingId)).map((reply) => reply.kind)).not.toContain("cancelled");
  });

  it("keeps no display name that is an address", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host);
    const address = uniqueEmail("plain");
    const taken = new Set((await readPeople(db, [testTokenKey], meeting.meetingId)).map((person) => person.label));
    await db.begin((tx) => insertPerson(tx, testTokenKey, meeting.meetingId, "copied", { address, name: address }, taken));
    const person = (await readPeople(db, [testTokenKey], meeting.meetingId)).find((entry) => entry.address === address);
    expect(person?.name).toBeNull();
  });
});

// The host's own conversation (host-email-cc task 5.2): a setup session of the
// host, as the runtime starts one for their linked messenger.
async function hostSession(hostAccountId: string) {
  const [discussion] = await db<{ id: string }[]>`
    insert into app.discussions (principal_type, principal_id, audience) values ('host_account', ${hostAccountId}, 'host_setup')
    on conflict (principal_type, principal_id, audience, request_id) do update set audience = excluded.audience
    returning id
  `;
  const sessionId = `session_${randomUUID()}`;
  await db`
    insert into app.agent_sessions (session_id, session_id_hash, discussion_id, principal_type, principal_id, generation, agent_version)
    values (${sessionId}, ${sessionIdHash(sessionId)}, ${discussion!.id}, 'host_account', ${hostAccountId}, 1, 'test')
  `;
  return {
    auth: { attributes: { audience: "host_setup", discussionId: discussion!.id, generation: "1" }, authenticator: "findmeatime", issuer: "findmeatime", principalId: hostAccountId, principalType: "user" },
    callId: randomUUID(),
    sessionId,
  } as never;
}

// The host's linked messenger, where notices go.
async function bindMessenger(hostAccountId: string) {
  const id = randomUUID();
  const phone = `+1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  const sealed = sealToken(testTokenKey, phone, bindingContext(id));
  await db`
    insert into app.imessage_bindings (id, host_account_id, sender_hash, sender_ciphertext, sealed_key_id)
    values (${id}, ${hostAccountId}, ${imessageHash(testTokenKey, "sender", phone)}, ${sealed.ciphertext}, ${sealed.keyId})
  `;
}

const noticesOf = (key: string) => db`select id from app.imessage_outbox where dedupe_key = ${key}`;

describe("the host's email meetings", () => {
  it("asks which one when two are open, then settles and stops the one named", async () => {
    const host = await calendarHost();
    const a = await startMeeting(host);
    const b = await startMeeting(host);
    await offerTimesForTool(deps(), a.hostCall, {});
    await offerTimesForTool(deps(), b.hostCall, {});
    const session = await hostSession(host.hostAccountId);

    const unnamed = (await settleEmailMeetingForTool(deps(), session, { offer: 1 })) as { ok: boolean; choose?: { ref: string }[] };
    expect(unnamed.ok).toBe(false);
    expect(unnamed.choose).toHaveLength(2);
    expect((await meetingRow(a.meetingId)).state).toBe("offering");
    expect((await meetingRow(b.meetingId)).state).toBe("offering");

    expect(await settleEmailMeetingForTool(deps(), session, { meeting: b.meetingId.slice(0, 8), offer: 1 })).toMatchObject({ ok: true });
    expect((await meetingRow(b.meetingId)).state).toBe("booking");
    expect((await meetingRow(a.meetingId)).state).toBe("offering");

    // Only a is still offering, so stopping needs no name; b is being booked.
    expect(await stopEmailMeetingForTool(deps(), session, { meeting: a.meetingId.slice(0, 8) })).toMatchObject({ ok: true });
    expect((await meetingRow(a.meetingId)).state).toBe("stopped");
    expect((await meetingReplies(a.meetingId)).filter((reply) => reply.kind === "stopped")).toHaveLength(1);

    // No reply follows a stop: a later message in a's thread is not taken in.
    const before = (await meetingReplies(a.meetingId)).length;
    const [thread] = await db<{ thread_id: string; latest_message_id: string }[]>`select thread_id, latest_message_id from app.email_meetings where id = ${a.meetingId}`;
    const late = await deliver(
      { cc: [inbox], from: `${a.people[0]!.name} <${a.people[0]!.address}>`, inReplyTo: thread!.latest_message_id, text: "Still around?", threadId: thread!.thread_id, to: [host.email] },
      on(),
    );
    expect(late.outcome).not.toBe("forwarded");
    expect(await meetingReplies(a.meetingId)).toHaveLength(before);
  });

  it("cancels a booked meeting from the host's conversation and replies once", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host);
    await offerTimesForTool(deps(), meeting.hostCall, {});
    await agreeForTool(deps(), await meeting.from(meeting.people[0]!, "1."), { offer: 1 });
    await runBooking(meeting.meetingId);
    const session = await hostSession(host.hostAccountId);

    expect(await cancelEmailMeetingForTool(deps(), session, {})).toMatchObject({ ok: true });
    expect((await meetingRow(meeting.meetingId)).state).toBe("cancelled");
    expect(google.createdEvents(host.calendarId)).toEqual([]);
    expect(await cancelEmailMeetingForTool(deps(), session, {})).toMatchObject({ ok: false });
    expect((await meetingReplies(meeting.meetingId)).filter((reply) => reply.kind === "cancelled")).toHaveLength(1);
  });

  it("expires a meeting after 14 days with one reply and one host notice", async () => {
    const host = await calendarHost();
    await bindMessenger(host.hostAccountId);
    const meeting = await startMeeting(host);
    await db`update app.email_meetings set expires_at = now() - interval '1 minute' where id = ${meeting.meetingId}`;
    const [job] = await db<{ id: string }[]>`select id from app.jobs where kind = ${MEETING_EXPIRY_JOB} and dedupe_key = ${meeting.meetingId}`;
    await db`update app.jobs set run_after = now() where id = ${job!.id}`;
    await runJob(db, job!.id, createMeetingExpiryHandler(() => deps()));

    expect((await meetingRow(meeting.meetingId)).state).toBe("expired");
    expect((await meetingReplies(meeting.meetingId)).filter((reply) => reply.kind === "expired")).toHaveLength(1);
    expect(await noticesOf(`email_meeting_expired:${meeting.meetingId}`)).toHaveLength(1);
  });

  it("does not expire a booked meeting", async () => {
    const host = await calendarHost();
    const meeting = await startMeeting(host);
    await offerTimesForTool(deps(), meeting.hostCall, {});
    await agreeForTool(deps(), await meeting.from(meeting.people[0]!, "2."), { offer: 2 });
    await runBooking(meeting.meetingId);
    await db`update app.email_meetings set expires_at = now() - interval '1 minute' where id = ${meeting.meetingId}`;
    const [job] = await db<{ id: string }[]>`select id from app.jobs where kind = ${MEETING_EXPIRY_JOB} and dedupe_key = ${meeting.meetingId}`;
    await db`update app.jobs set run_after = now() where id = ${job!.id}`;
    await runJob(db, job!.id, createMeetingExpiryHandler(() => deps()));
    expect((await meetingRow(meeting.meetingId)).state).toBe("booked");
  });
});
