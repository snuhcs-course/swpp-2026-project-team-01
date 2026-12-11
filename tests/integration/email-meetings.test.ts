import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { senderHash } from "../../lib/server/agentmail";
import { DELEGATION_REPLIES, MEETING_DAILY_LIMIT } from "../../lib/server/email-meetings";
import { FIXED_REPLIES } from "../../lib/server/email-receipts";
import { bindingContext } from "../../lib/server/imessage-links";
import { imessageHash } from "../../lib/server/photon-receiver";
import { sealToken } from "../../lib/server/token-encryption";
import { testDatabase } from "./support/database";
import { emailHarness } from "./support/email";
import { type FakeAgentMail, startFakeAgentMail } from "./support/fake-agentmail";
import { makeHostReady, newHostAccount } from "./support/ready-host";
import { testTokenKey, uniqueEmail } from "./support/requests";

// Host email delegation, recognition and start (host-email-cc tasks 3.1 and
// 3.2) against the local stack and the AgentMail stand-in: a set-up host who
// copies the inbox starts one email meeting whose people come from To and Cc;
// Bcc and alias deliveries, a host without setup, a host writing to the inbox
// alone, too many attendees and a 21st delegation in a day each get one fixed
// reply addressed to the host alone; with EMAIL_DELEGATION off a host's email
// follows the guest rules; replies in a delegated thread reach the meeting and
// never a request.

const db = testDatabase();
let agentmail: FakeAgentMail;
const email = emailHarness(db, () => agentmail);
const { deliver, endTurn, inbox, receiptDeps, runReply } = email;
const on = () => receiptDeps({ delegation: true });

beforeAll(async () => {
  agentmail = await startFakeAgentMail();
  await email.register();
});

afterAll(async () => {
  await agentmail?.close();
  await db.end();
});

async function delegatingHost({ ready = true } = {}) {
  const address = uniqueEmail("host");
  const userId = randomUUID();
  await db`insert into auth.users (id, email) values (${userId}, ${address})`;
  const hostAccountId = await newHostAccount(db);
  await db`
    insert into app.google_identities (google_subject, host_account_id, auth_user_id, email, email_hash)
    values (${`sub-${randomUUID()}`}, ${hostAccountId}, ${userId}, ${address}, ${senderHash(testTokenKey, address)})
  `;
  if (ready) await makeHostReady(db, hostAccountId, { displayName: "Ada Lovelace" });
  return { address, hostAccountId, from: `Ada Lovelace <${address}>` };
}

async function meetingOf(threadId: string) {
  const [row] = await db<{ id: string; state: string; host_account_id: string }[]>`
    select id, state, host_account_id from app.email_meetings where inbox_id = ${inbox} and thread_id = ${threadId}
  `;
  return row ?? null;
}

async function peopleOf(meetingId: string) {
  return db<{ role: string; label: string; address_hash: string; present: boolean }[]>`
    select role, label, address_hash, present from app.email_meeting_people where meeting_id = ${meetingId} order by role, label
  `;
}

async function meetingInputs(meetingId: string) {
  return db<{ id: string; message: string; state: string }[]>`
    select i.id, i.message, i.state from app.conversation_inputs i
    join app.email_meeting_inputs m on m.input_id = i.id
    where m.meeting_id = ${meetingId} order by i.accepted_at
  `;
}

async function repliesOf(receiptMessageId: string) {
  return db<{ id: string; kind: string; state: string; email_meeting_id: string | null }[]>`
    select id, kind, state, email_meeting_id from app.email_replies where inbox_id = ${inbox} and reply_to_message_id = ${receiptMessageId}
  `;
}

// Sends a fixed reply and returns who the stand-in saw it addressed to.
async function sentRecipients(replyId: string) {
  await runReply(replyId);
  const [sent] = agentmail.replies.filter((entry) => entry.idempotencyKey === replyId);
  return sent?.recipients ?? null;
}

describe("starting an email meeting", () => {
  it("starts one meeting when a set-up host writes to a colleague with the inbox in Cc", async () => {
    const host = await delegatingHost();
    const jane = uniqueEmail("jane");
    const assistant = uniqueEmail("assistant");
    const { message, outcome } = await deliver(
      {
        cc: [inbox, `Sam <${assistant}>`],
        from: host.from,
        subject: "Catch-up",
        text: `Copying Thyme to find us 30 minutes next week.\n\nAda\n${host.address}`,
        to: [`Jane Kim <${jane}>`],
      },
      on(),
    );

    expect(outcome).toBe("started");
    const meeting = (await meetingOf(message.thread_id))!;
    expect(meeting).toMatchObject({ host_account_id: host.hostAccountId, state: "offering" });

    const people = await peopleOf(meeting.id);
    expect(people.map(({ role, label }) => ({ label, role }))).toEqual([
      { label: "Attendee 1", role: "attendee" },
      { label: "Copied 1", role: "copied" },
      { label: "Host", role: "host" },
    ]);
    expect(people.find((person) => person.role === "attendee")!.address_hash).toBe(senderHash(testTokenKey, jane));

    // The first input names its author by role and name, and holds no address.
    const [input] = await meetingInputs(meeting.id);
    expect(input!.message).toBe("From: Host (Ada Lovelace)\nSubject: Catch-up\n\nCopying Thyme to find us 30 minutes next week.\n\nAda\nHost");
    expect(input!.message).not.toContain("@");
    expect(input!.state).toBe("sent");

    // No request and no request binding is made for the thread.
    const [binding] = await db`select id from app.email_threads where inbox_id = ${inbox} and thread_id = ${message.thread_id}`;
    expect(binding).toBeUndefined();

    // The turn's reply goes to the host and the attendee, and the copied person in Cc.
    const [reply] = await repliesOf(message.message_id);
    expect(reply).toMatchObject({ email_meeting_id: meeting.id, kind: "turn", state: "waiting" });
    await endTurn(input!.id, "Here are three times.");
    const recipients = await sentRecipients(reply!.id);
    expect(recipients).toEqual({ cc: [assistant], to: [host.address, jane] });
    const [sent] = agentmail.replies.filter((entry) => entry.idempotencyKey === reply!.id);
    expect(sent!.text).toContain("Thyme is an AI scheduling assistant acting for Ada Lovelace.");
    expect(sent!.text).toContain('Reply "stop"');
  });

  it("starts with the inbox in To beside the attendee", async () => {
    const host = await delegatingHost();
    const jane = uniqueEmail("jane");
    const { message, outcome } = await deliver({ from: host.from, subject: "Sync", text: "Let's find a time.", to: [inbox, jane] }, on());
    expect(outcome).toBe("started");
    const people = await peopleOf((await meetingOf(message.thread_id))!.id);
    expect(people.map((person) => person.role)).toEqual(["attendee", "host"]);
  });

  it("makes the Cc people attendees when the inbox is alone in To", async () => {
    const host = await delegatingHost();
    const { message, outcome } = await deliver({ cc: [uniqueEmail("jane")], from: host.from, text: "Please find us a time.", to: [inbox] }, on());
    expect(outcome).toBe("started");
    const people = await peopleOf((await meetingOf(message.thread_id))!.id);
    expect(people.map((person) => person.role)).toEqual(["attendee", "host"]);
  });
});

describe("delegations that cannot start", () => {
  async function refused(input: Parameters<typeof deliver>[0], host: { address: string }, text: string) {
    const { message, outcome } = await deliver(input, on());
    expect(outcome).toBe("replied");
    expect(await meetingOf(message.thread_id)).toBeNull();
    const [reply] = await repliesOf(message.message_id);
    expect(reply).toMatchObject({ email_meeting_id: null, kind: "delegation_refusal", state: "queued" });
    expect(await sentRecipients(reply!.id)).toEqual({ cc: [], to: [host.address] });
    const [sent] = agentmail.replies.filter((entry) => entry.idempotencyKey === reply!.id);
    expect(sent!.text).toBe(text);
  }

  it("answers the host alone when the inbox was in Bcc", async () => {
    const host = await delegatingHost();
    await refused({ from: host.from, text: "Thyme, find us a time.", to: [uniqueEmail("jane")] }, host, DELEGATION_REPLIES.notCopied.en);
  });

  it("answers the host alone when the mail came through a list or alias", async () => {
    const host = await delegatingHost();
    await refused({ cc: ["team@lists.example.test"], from: host.from, text: "Find a time.", to: [uniqueEmail("jane")] }, host, DELEGATION_REPLIES.notCopied.en);
  });

  it("asks a host who has not finished setup to finish it first", async () => {
    const host = await delegatingHost({ ready: false });
    await refused({ cc: [inbox], from: host.from, text: "Find a time.", to: [uniqueEmail("jane")] }, host, DELEGATION_REPLIES.notSetUp.en);
  });

  it("answers a host who wrote to the inbox alone", async () => {
    const host = await delegatingHost();
    await refused({ from: host.from, subject: "Meeting with @someone", text: "Book me with someone.", to: [inbox] }, host, DELEGATION_REPLIES.noRecipients.en);
  });

  it("refuses eleven attendees", async () => {
    const host = await delegatingHost();
    const attendees = Array.from({ length: 11 }, () => uniqueEmail("attendee"));
    await refused({ cc: [inbox], from: host.from, text: "Find a time for all of us.", to: attendees }, host, DELEGATION_REPLIES.tooMany.en);
  });

  it("refuses the twenty-first delegation in a day", async () => {
    const host = await delegatingHost();
    for (let n = 0; n < MEETING_DAILY_LIMIT; n += 1) {
      await db`
        insert into app.email_meetings (host_account_id, inbox_id, thread_id, sealed_key_id, duration_minutes, range_start, range_end, timezone, latest_message_id)
        values (${host.hostAccountId}, ${inbox}, ${`thr_${randomUUID()}`}, 'k', 30, current_date, current_date + 14, 'UTC', ${`<${randomUUID()}@x>`})
      `;
    }
    await refused({ cc: [inbox], from: host.from, text: "Find a time.", to: [uniqueEmail("jane")] }, host, DELEGATION_REPLIES.limited.en);
  });
});

describe("what does not start a meeting", () => {
  it("leaves a host's email on the guest rules with the switch off", async () => {
    const host = await delegatingHost();
    const { message, outcome } = await deliver({ cc: [inbox], from: host.from, text: "Find a time.", to: [uniqueEmail("jane")] }, receiptDeps({ delegation: false }));
    expect(outcome).toBe("replied");
    expect(await meetingOf(message.thread_id)).toBeNull();
    const [reply] = await repliesOf(message.message_id);
    expect(reply!.kind).toBe("start_refusal");
    await runReply(reply!.id);
    const [sent] = agentmail.replies.filter((entry) => entry.idempotencyKey === reply!.id);
    expect(sent!.text).toBe(FIXED_REPLIES.unknownHost.en);
  });

  it("does nothing for a spoofed host address", async () => {
    const host = await delegatingHost();
    const { message, outcome } = await deliver({ authenticated: false, cc: [inbox], from: host.from, text: "Find a time.", to: [uniqueEmail("jane")] }, on());
    expect(outcome).toBe("ignored");
    expect(await meetingOf(message.thread_id)).toBeNull();
    expect(await repliesOf(message.message_id)).toEqual([]);
  });
});

describe("messages in a delegated thread", () => {
  async function startMeeting() {
    const host = await delegatingHost();
    const jane = uniqueEmail("jane");
    const first = await deliver({ cc: [inbox], from: host.from, subject: "Sync", text: "Find us 30 minutes.", to: [`Jane Kim <${jane}>`] }, on());
    const meeting = (await meetingOf(first.message.thread_id))!;
    const [input] = await meetingInputs(meeting.id);
    await endTurn(input!.id, "Three times.");
    return { first, host, jane, meeting };
  }

  it("reads an attendee's authenticated reply into the meeting, never into a request", async () => {
    const { first, host, jane, meeting } = await startMeeting();
    const { outcome } = await deliver(
      { cc: [inbox], from: `Jane Kim <${jane}>`, inReplyTo: first.message.message_id, text: `Tuesday works. Write to ${jane} or ${host.address}.`, threadId: first.message.thread_id, to: [host.address] },
      on(),
    );
    expect(outcome).toBe("forwarded");
    const inputs = await meetingInputs(meeting.id);
    expect(inputs).toHaveLength(2);
    expect(inputs[1]!.message).toBe("From: Attendee 1 (Jane Kim)\n\nTuesday works. Write to Attendee 1 or Host.");
    const [binding] = await db`select id from app.email_threads where inbox_id = ${inbox} and thread_id = ${first.message.thread_id}`;
    expect(binding).toBeUndefined();
  });

  it("ignores someone who was never on the thread, and an unauthenticated attendee", async () => {
    const { first, jane, meeting } = await startMeeting();
    const stranger = await deliver({ cc: [inbox], from: uniqueEmail("stranger"), inReplyTo: first.message.message_id, text: "Me too.", threadId: first.message.thread_id }, on());
    expect(stranger.outcome).toBe("ignored");
    const spoofed = await deliver(
      { authenticated: false, cc: [inbox, uniqueEmail("added")], from: jane, inReplyTo: first.message.message_id, text: "Tuesday.", threadId: first.message.thread_id },
      on(),
    );
    expect(spoofed.outcome).toBe("ignored");
    expect(await meetingInputs(meeting.id)).toHaveLength(1);
    expect(await peopleOf(meeting.id)).toHaveLength(2);
    expect(await repliesOf(stranger.message.message_id)).toEqual([]);
    expect(await repliesOf(spoofed.message.message_id)).toEqual([]);
  });
});

// Who each reply in a delegated thread reaches (host-email-cc task 4.3,
// design 3 and 7): the people of the latest accepted message, frozen with the
// text, never an address from a message that was not accepted.
describe("who each reply reaches", () => {
  async function started(extraCc: string[] = []) {
    const host = await delegatingHost();
    const jane = uniqueEmail("jane");
    const first = await deliver({ cc: [inbox, ...extraCc], from: host.from, subject: "Sync", text: "Find us 30 minutes.", to: [`Jane Kim <${jane}>`] }, on());
    const meeting = (await meetingOf(first.message.thread_id))!;
    const [input] = await meetingInputs(meeting.id);
    await endTurn(input!.id, "Three times.");
    const fromJane = async (cc: string[], authenticated = true) =>
      deliver({ authenticated, cc, from: `Jane Kim <${jane}>`, inReplyTo: first.message.message_id, text: "Tuesday works.", threadId: first.message.thread_id, to: [host.address] }, on());
    // Ends the turn the latest input started and sends its reply.
    const nextReply = async (received: Awaited<ReturnType<typeof fromJane>>) => {
      const inputs = await meetingInputs(meeting.id);
      await endTurn(inputs.at(-1)!.id, "Noted.");
      const [reply] = await repliesOf(received.message.message_id);
      return sentRecipients(reply!.id);
    };
    return { fromJane, host, jane, meeting, nextReply };
  }

  it("sends the next reply to a person an attendee added", async () => {
    const { fromJane, host, jane, nextReply } = await started();
    const newcomer = uniqueEmail("newcomer");
    const received = await fromJane([inbox, newcomer]);
    expect(received.outcome).toBe("forwarded");
    expect(await nextReply(received)).toEqual({ cc: [newcomer], to: [host.address, jane] });
  });

  it("leaves out a copied person the latest authenticated message left off", async () => {
    const assistant = uniqueEmail("assistant");
    const { fromJane, host, jane, nextReply } = await started([assistant]);
    const received = await fromJane([inbox]);
    expect(await nextReply(received)).toEqual({ cc: [], to: [host.address, jane] });
  });

  it("never sends to an address from a spoofed message", async () => {
    const { fromJane, host, jane, meeting, nextReply } = await started();
    const planted = uniqueEmail("planted");
    expect((await fromJane([inbox, planted], false)).outcome).toBe("ignored");
    const received = await fromJane([inbox]);
    const recipients = await nextReply(received);
    expect(recipients).toEqual({ cc: [], to: [host.address, jane] });
    expect((await peopleOf(meeting.id)).map((person) => person.address_hash)).not.toContain(senderHash(testTokenKey, planted));
  });

  it("adds no 21st person and tells the host once", async () => {
    const { fromJane, host, meeting } = await started();
    // The host's messenger, where the notice goes.
    const bindingId = randomUUID();
    const phone = `+1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
    const sealed = sealToken(testTokenKey, phone, bindingContext(bindingId));
    await db`
      insert into app.imessage_bindings (id, host_account_id, sender_hash, sender_ciphertext, sealed_key_id)
      values (${bindingId}, ${host.hostAccountId}, ${imessageHash(testTokenKey, "sender", phone)}, ${sealed.ciphertext}, ${sealed.keyId})
    `;
    // Host and Jane are two; nineteen more fill the meeting and the twentieth is one too many.
    const crowd = Array.from({ length: 19 }, () => uniqueEmail("crowd"));
    expect((await fromJane([inbox, ...crowd, uniqueEmail("late")])).outcome).toBe("forwarded");
    expect(await peopleOf(meeting.id)).toHaveLength(20);
    const inputs = await meetingInputs(meeting.id);
    await endTurn(inputs.at(-1)!.id, "Noted.");
    await fromJane([inbox, ...crowd, uniqueEmail("later")]);
    expect(await peopleOf(meeting.id)).toHaveLength(20);
    const notices = await db`select id from app.imessage_outbox where dedupe_key = ${`email_meeting_people:${meeting.id}`}`;
    expect(notices).toHaveLength(1);
  });

  it("does not send an uncertain reply again after 23 hours", async () => {
    const { fromJane, nextReply } = await started();
    const received = await fromJane([inbox]);
    agentmail.nextReply("drop");
    await nextReply(received).catch(() => null);
    const [reply] = await repliesOf(received.message.message_id);
    await db`update app.email_replies set first_dispatched_at = now() - interval '24 hours' where id = ${reply!.id}`;
    const before = agentmail.attempts.length;
    expect(await runReply(reply!.id)).toBe("completed");
    expect(agentmail.attempts.length).toBe(before);
    const [after] = await db<{ state: string; recipients_ciphertext: string | null }[]>`select state, recipients_ciphertext from app.email_replies where id = ${reply!.id}`;
    expect(after).toEqual({ recipients_ciphertext: null, state: "uncertain" });
  });
});
