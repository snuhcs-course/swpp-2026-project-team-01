import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { REQUESTER_IMESSAGE_OPERATIONS } from "../../lib/contracts/requester-imessage";
import { enqueueStatusNotice } from "../../lib/server/booking-notices";
import { type CommandDefinition, runCommand } from "../../lib/server/commands";
import { helpText, requestRef } from "../../lib/server/imessage-commands";
import { createImessageNoticeHandler, GUEST_NOTICE_TEXTS } from "../../lib/server/imessage-notice-job";
import { enqueueHostNotice, guestNoticeKey, IMESSAGE_NOTICE_JOB } from "../../lib/server/imessage-notices";
import { GUEST_TEXTS } from "../../lib/server/imessage-receipts";
import { imessageHash } from "../../lib/server/photon-receiver";
import {
  createRequesterImessageLinkCommand,
  readRequesterImessageStatus,
  unlinkRequesterImessageCommand,
} from "../../lib/server/requester-imessage-links";
import { approveCommand } from "../../lib/server/bookings";
import { readAccountSentAccess } from "../../lib/server/account-requests";
import { listSentRequests } from "../../lib/server/host-sent-requests";
import { agreedRequest, asHost, bookingDeps, runBooking } from "./support/booking";
import { revisionOf } from "./support/scheduling";
import { testDatabase } from "./support/database";
import { type FakeGoogle, startFakeGoogle } from "./support/fake-google";
import { type FakePhoton, startFakePhoton } from "./support/fake-photon";
import { hostWithUser, imessageHarness, textOf } from "./support/imessage";
import { newSender, TEST_LINE } from "./support/photon";
import { makeHostReady } from "./support/ready-host";
import { createTestRequest, jobFor, runJob, testNotices, testTokenKey } from "./support/requests";

// A guest's messages and notices in iMessage against the local stack and the
// Photon stand-in (guest-flow-completion task 4.4): a message follows the last
// message the line sent its sender, between two hosts' requests and between a
// host's own conversation and their guest request; `request <ref>` switches; a
// replayed receipt records one input; the guest's notices are frozen without the
// booking link, and the booking confirmation ends the binding, after which the
// booked request answers once; and an unlinked guest's text goes nowhere.

const db = testDatabase();
let photon: FakePhoton;
const im = imessageHarness(db, () => photon);
const options = { lineNumber: TEST_LINE, registrar: im.registrar, tokenKey: testTokenKey, tokenKeys: [testTokenKey] };
const commands: Readonly<Record<string, CommandDefinition<unknown, unknown>>> = Object.fromEntries(
  [createRequesterImessageLinkCommand(options), unlinkRequesterImessageCommand].map(
    (command) => [command.operation, command as unknown as CommandDefinition<unknown, unknown>],
  ),
);
const noticeHandler = createImessageNoticeHandler(() => ({ db, origin: "http://localhost:3000", tokenKey: testTokenKey, tokenKeys: [testTokenKey] }));

let google: FakeGoogle;

beforeAll(async () => {
  photon = await startFakePhoton();
  google = await startFakeGoogle();
});

afterAll(async () => {
  await photon.close();
  await google.close();
  await db.end();
});

function asGuest(requestId: string, operation: string, input: unknown = {}) {
  return runCommand({ authenticate: async () => ({ id: requestId, kind: "requester_request" }), db }, commands[operation]!, {
    input,
    resourceId: requestId,
    retryKey: randomUUID(),
  });
}

// Links the sender as the request's guest, as the card and the guest's message do.
async function linkGuest(sender: string, requestId: string) {
  expect((await asGuest(requestId, REQUESTER_IMESSAGE_OPERATIONS.create, { number: "+15557654321" })).ok).toBe(true);
  const pending = await readRequesterImessageStatus(db, [testTokenKey], requestId, TEST_LINE);
  if (pending.state !== "pending") throw new Error("Expected a pending code.");
  // The code links on arrival (link-on-code D1).
  expect((await im.deliver({ sender, text: pending.message })).outcome).toBe("link_received");
  expect(await readRequesterImessageStatus(db, [testTokenKey], requestId, TEST_LINE)).toMatchObject({ state: "linked" });
}

// A request of a ready host named hostName, with the sender linked as its guest.
async function linkedGuest(sender: string, hostName = "Ada Lovelace", hostAccountId?: string) {
  const request = await createTestRequest(db, hostAccountId ? { hostAccountId } : {});
  if (!hostAccountId) await makeHostReady(db, request.hostAccountId, { displayName: hostName });
  await linkGuest(sender, request.requestId);
  return request;
}

async function guestInputs(requestId: string) {
  return db<{ id: string; message: string }[]>`
    select i.id, i.message from app.conversation_inputs i
    join app.discussions d on d.id = i.discussion_id
    where d.principal_type = 'requester_request' and d.principal_id = ${requestId} and d.audience = 'requester'
    order by i.accepted_at
  `;
}

async function hostInputs(hostAccountId: string) {
  return (await im.inputsOf(hostAccountId)).map((input) => input.message);
}

// The sender's outbound messages so far, to compare with later.
async function outboxOf(sender: string) {
  const rows = await db<{ id: string }[]>`
    select id from app.imessage_outbox where recipient_hash = ${imessageHash(testTokenKey, "sender", sender)} order by created_at, id
  `;
  return new Set(rows.map((row) => row.id));
}

// The texts of the sender's queued messages recorded after `before`, sending them.
async function sentTo(sender: string, before: ReadonlySet<string>) {
  const rows = await db<{ id: string }[]>`
    select id from app.imessage_outbox
    where recipient_hash = ${imessageHash(testTokenKey, "sender", sender)} and state = 'queued'
    order by created_at, id
  `;
  const texts: string[] = [];
  for (const row of rows.filter((entry) => !before.has(entry.id))) texts.push(...textOf((await im.send(row.id)).sent));
  return texts;
}

async function runGuestNotice(requestId: string, notice: Parameters<typeof guestNoticeKey>[1]) {
  const job = await jobFor(db, IMESSAGE_NOTICE_JOB, guestNoticeKey(requestId, notice));
  return runJob(db, job.id, noticeHandler);
}

describe("routing a guest's message", () => {
  it("stops every request linked to this iMessage before the assistant and can be reconnected", async () => {
    const sender = newSender();
    const first = await linkedGuest(sender, "Ada Lovelace");
    const second = await linkedGuest(sender, "Grace Hopper");
    for (const request of [first, second]) {
      await db.begin((tx) => enqueueStatusNotice(tx, testNotices, request.requestId, { kind: "status_declined" }).then(() => undefined));
      await runGuestNotice(request.requestId, { kind: "status_declined" });
    }
    const before = await outboxOf(sender);

    const stopped = await im.deliver({ sender, text: "STOP" });
    expect(stopped.outcome).toBe("command");
    expect(await guestInputs(first.requestId)).toHaveLength(0);
    expect(await guestInputs(second.requestId)).toHaveLength(0);
    expect(await db<{ state: string }[]>`
      select state from app.requester_imessage_bindings
      where request_id in (${first.requestId}, ${second.requestId}) order by request_id
    `).toEqual([{ state: "unlinked" }, { state: "unlinked" }]);
    expect(await db<{ state: string }[]>`
      select state from app.imessage_outbox where request_id in (${first.requestId}, ${second.requestId}) and kind = 'notice'
    `).toEqual([{ state: "suppressed" }, { state: "suppressed" }]);
    expect(await sentTo(sender, before)).toEqual([
      "Stopped. You won't get request updates from Find Me a Time on this channel. To start again, open the booking link from your request email and connect this messenger again.",
    ]);

    await linkGuest(sender, first.requestId);
    expect(await db<{ state: string }[]>`
      select state from app.requester_imessage_bindings where request_id = ${first.requestId} order by created_at desc limit 1
    `).toEqual([{ state: "active" }]);
  });

  it("does not forward ambiguous free text when a sender has multiple guest requests", async () => {
    const sender = newSender();
    const first = await linkedGuest(sender, "Ada Lovelace");
    const second = await linkedGuest(sender, "Grace Hopper");
    const before = await outboxOf(sender);

    expect((await im.deliver({ sender, text: "Private meeting details" })).outcome).toBe("replied");
    expect(await guestInputs(first.requestId)).toHaveLength(0);
    expect(await guestInputs(second.requestId)).toHaveLength(0);
    const texts = await sentTo(sender, before);
    // The question names each conversation and asks for no command (#137).
    expect(texts.join("\n")).toContain(`your request with Ada Lovelace (${requestRef(first.requestId)})`);
    expect(texts.join("\n")).toContain(`your request with Grace Hopper (${requestRef(second.requestId)})`);
    expect(texts.join("\n")).not.toContain(`request ${requestRef(first.requestId)}`);
  });

  it("forwards a message that names one of the conversations in words (#137)", async () => {
    const sender = newSender();
    const first = await linkedGuest(sender, "Ada Lovelace");
    const second = await linkedGuest(sender, "Grace Hopper");
    const before = await outboxOf(sender);

    expect((await im.deliver({ sender, text: "Grace, is Friday possible?" })).outcome).toBe("forwarded");
    expect(await guestInputs(first.requestId)).toHaveLength(0);
    expect((await guestInputs(second.requestId)).map((input) => input.message)).toEqual(["[iMessage] Grace, is Friday possible?"]);
    expect(await sentTo(sender, before)).toEqual([GUEST_TEXTS.switched("Grace Hopper")]);

    // The choice holds for the next message.
    await im.deliver({ sender, text: "Or Monday" });
    expect((await guestInputs(second.requestId)).map((input) => input.message)).toContain("[iMessage] Or Monday");
  });

  it("asks in Korean, in words, when a Korean message names no conversation (#137)", async () => {
    const sender = newSender();
    await linkedGuest(sender, "Ada Lovelace");
    await linkedGuest(sender, "Grace Hopper");
    const before = await outboxOf(sender);

    expect((await im.deliver({ sender, text: "금요일 괜찮아요?" })).outcome).toBe("replied");
    const [question] = await sentTo(sender, before);
    expect(question).toContain("어느 대화에 보내는 메시지인가요?");
    expect(question).toContain("Ada Lovelace님과의 예약 요청 (");
    expect(question).not.toMatch(/request [0-9A-Z]{6}|send setup/);
  });

  it("asks again after another request produces a notice", async () => {
    const sender = newSender();
    const first = await linkedGuest(sender, "Ada Lovelace");
    const second = await linkedGuest(sender, "Grace Hopper");
    await im.deliver({ sender, text: `request ${requestRef(second.requestId)}` });
    await db.begin((tx) => enqueueStatusNotice(tx, testNotices, first.requestId, { kind: "status_declined" }).then(() => undefined));
    await runGuestNotice(first.requestId, { kind: "status_declined" });

    expect((await im.deliver({ sender, text: "Private meeting details" })).outcome).toBe("replied");
    expect(await guestInputs(first.requestId)).toHaveLength(0);
    expect(await guestInputs(second.requestId)).toHaveLength(0);
  });

  it("asks again when an older notice finishes after a different request was selected", async () => {
    const sender = newSender();
    const first = await linkedGuest(sender, "Ada Lovelace");
    const second = await linkedGuest(sender, "Grace Hopper");
    await db.begin((tx) => enqueueStatusNotice(tx, testNotices, first.requestId, { kind: "status_declined" }).then(() => undefined));
    await runGuestNotice(first.requestId, { kind: "status_declined" });
    await im.deliver({ sender, text: `request ${requestRef(second.requestId)}` });
    await db`
      update app.imessage_outbox set state = 'accepted', completed_at = now(), recipient_ciphertext = null, text_ciphertext = null
      where request_id = ${first.requestId} and kind = 'notice'
    `;

    expect((await im.deliver({ sender, text: "Private meeting details" })).outcome).toBe("replied");
    expect(await guestInputs(first.requestId)).toHaveLength(0);
    expect(await guestInputs(second.requestId)).toHaveLength(0);
  });

  it("does not forward while another request's notice is being dispatched", async () => {
    const sender = newSender();
    const first = await linkedGuest(sender, "Ada Lovelace");
    const second = await linkedGuest(sender, "Grace Hopper");
    await db.begin((tx) => enqueueStatusNotice(tx, testNotices, first.requestId, { kind: "status_declined" }).then(() => undefined));
    await runGuestNotice(first.requestId, { kind: "status_declined" });
    await db`update app.imessage_outbox set state = 'dispatching', dispatched_at = now() where request_id = ${first.requestId} and kind = 'notice'`;
    await im.deliver({ sender, text: `request ${requestRef(second.requestId)}` });

    expect((await im.deliver({ sender, text: "Private meeting details" })).outcome).toBe("replied");
    expect(await guestInputs(first.requestId)).toHaveLength(0);
    expect(await guestInputs(second.requestId)).toHaveLength(0);
  });

  it("keeps a linked host in the account conversation when a different host request produces a notice", async () => {
    const host = await hostWithUser(db);
    await makeHostReady(db, host.hostAccountId, { displayName: "Dana Scully" });
    const { sender } = await im.link(host.hostAccountId);
    const guest = await linkedGuest(sender, "Fox Mulder");
    const first = await createTestRequest(db, { submitted: true, hostAccountId: host.hostAccountId });
    const second = await createTestRequest(db, { submitted: true, hostAccountId: host.hostAccountId });
    expect((await im.deliver({ sender, text: `request ${requestRef(first.requestId)}` })).outcome).toBe("command");
    await db.begin((tx) => enqueueHostNotice(tx, second.requestId, { kind: "new_request" }));
    const job = await jobFor(db, IMESSAGE_NOTICE_JOB, `notice:new_request:${second.requestId}`);
    await runJob(db, job.id, noticeHandler);

    // No role picker: the account holder's text continues the account discussion.
    const before = await outboxOf(sender);
    expect((await im.deliver({ sender, text: "Private meeting details" })).outcome).toBe("forwarded");
    expect(await hostInputs(host.hostAccountId)).toEqual(["[iMessage] Private meeting details"]);
    expect(await guestInputs(guest.requestId)).toHaveLength(0);
    expect((await sentTo(sender, before)).join("\n")).not.toContain("Choose a conversation");
  });

  it.each(["waiting", "queued", "dispatching", "accepted", "failed", "uncertain", "suppressed"])(
    "does not infer a conversation from an outbound message in state %s",
    async (state) => {
      const sender = newSender();
      const first = await linkedGuest(sender, "Ada Lovelace");
      const second = await linkedGuest(sender, "Grace Hopper");
      await db.begin((tx) => enqueueStatusNotice(tx, testNotices, first.requestId, { kind: "status_declined" }).then(() => undefined));
      await runGuestNotice(first.requestId, { kind: "status_declined" });
      const final = ["accepted", "failed", "uncertain", "suppressed"].includes(state);
      await db`
        update app.imessage_outbox set state = ${state}, completed_at = ${final ? new Date() : null},
          recipient_ciphertext = case when ${final} then null else recipient_ciphertext end,
          text_ciphertext = case when ${final} then null else text_ciphertext end
        where request_id = ${first.requestId} and kind = 'notice'
      `;
      expect((await im.deliver({ sender, text: "Private meeting details" })).outcome).toBe("replied");
      expect(await guestInputs(first.requestId)).toHaveLength(0);
      expect(await guestInputs(second.requestId)).toHaveLength(0);
    },
  );

  it("forwards text into the request's requester discussion and sends the turn's reply", async () => {
    const sender = newSender();
    const request = await linkedGuest(sender);

    // Processed, then processed again as a rolled-back job would leave it.
    const receiptId = await im.store({ sender, text: "Can we do Tuesday instead?" });
    await im.processTwice(receiptId);
    const inputs = await guestInputs(request.requestId);
    expect(inputs).toHaveLength(1);
    const input = inputs[0];
    expect(input!.message).toBe("[iMessage] Can we do Tuesday instead?");

    const [reply] = await db<{ id: string; requester_binding_id: string | null; state: string }[]>`
      select id, requester_binding_id, state from app.imessage_outbox where kind = 'turn' and input_id = ${input!.id}
    `;
    expect(reply).toMatchObject({ state: "waiting" });
    expect(reply!.requester_binding_id).not.toBeNull();
    await im.endTurn(input!.id, `Sure. Pick Tuesday on the times card on your booking page ${request.bookingId}.`);
    const { sent } = await im.send(reply!.id);
    expect(textOf(sent)).toHaveLength(1);
    expect(textOf(sent)[0]).not.toContain(request.bookingId);
    expect(await guestInputs(request.requestId)).toHaveLength(1);
  });

  it("switches between two hosts' requests with request <ref>", async () => {
    const sender = newSender();
    const first = await linkedGuest(sender, "Ada Lovelace");
    const second = await linkedGuest(sender, "Grace Hopper");

    // The guest explicitly selects the second request.
    await im.deliver({ sender, text: `request ${requestRef(second.requestId)}` });
    await im.deliver({ sender, text: "Hello there" });
    expect(await guestInputs(second.requestId)).toHaveLength(1);
    expect(await guestInputs(first.requestId)).toHaveLength(0);

    // A notice about the first request makes it the conversation.
    await db.begin((tx) => enqueueStatusNotice(tx, testNotices, first.requestId, { kind: "status_declined" }).then(() => undefined));
    await db`update app.requests set state = 'declined', closed_at = now() where id = ${first.requestId}`;
    const since = await outboxOf(sender);
    await runGuestNotice(first.requestId, { kind: "status_declined" });
    expect(await sentTo(sender, since)).toEqual([GUEST_NOTICE_TEXTS.en.status_declined("Ada Lovelace")]);
    // Explicitly select the declined request before continuing it.
    await im.deliver({ sender, text: `request ${requestRef(first.requestId)}` });
    expect((await im.deliver({ sender, text: "Why not?" })).outcome).toBe("forwarded");
    expect(await guestInputs(first.requestId)).toHaveLength(0);
    const [revised] = await db<{ id: string }[]>`select id from app.requests where revised_from_request_id = ${first.requestId}`;
    expect((await guestInputs(revised!.id)).map((input) => input.message)).toContain("[iMessage] Why not?");
    expect(await guestInputs(second.requestId)).toHaveLength(1);

    // request <ref> switches back to the second request.
    const switched = await outboxOf(sender);
    expect((await im.deliver({ sender, text: `request ${requestRef(second.requestId)}` })).outcome).toBe("command");
    expect(await sentTo(sender, switched)).toEqual([GUEST_TEXTS.switched("Grace Hopper")]);
    await im.deliver({ sender, text: "Back to this one" });
    expect((await guestInputs(second.requestId)).map((input) => input.message)).toContain("[iMessage] Back to this one");
  });

  it("keeps a host who is also a guest in their own account conversation (#137)", async () => {
    const host = await hostWithUser(db);
    await makeHostReady(db, host.hostAccountId, { displayName: "Eunwoo Lee" });
    const { sender } = await im.link(host.hostAccountId);
    // The host booked with themself, so the guest request names them too.
    const guest = await linkedGuest(sender, "Eunwoo Lee", host.hostAccountId);
    const before = await outboxOf(sender);

    // The account holder's message goes to the account discussion.
    expect((await im.deliver({ sender, text: "먼소리야. 호스트인데 나" })).outcome).toBe("forwarded");
    expect(await hostInputs(host.hostAccountId)).toEqual(["[iMessage] 먼소리야. 호스트인데 나"]);
    expect(await guestInputs(guest.requestId)).toHaveLength(0);
    // There is no conversation to switch to, so no switch is announced and no picker asked.
    const texts = await sentTo(sender, before);
    expect(texts.join("\n")).not.toContain("이제 호스트로서");
    expect(texts.join("\n")).not.toContain("Choose a conversation");

    // So does the next one.
    expect((await im.deliver({ sender, text: "들어온 예약 있어?" })).outcome).toBe("forwarded");
    expect(await hostInputs(host.hostAccountId)).toContain("[iMessage] 들어온 예약 있어?");
    expect(await guestInputs(guest.requestId)).toHaveLength(0);
  });

  it("sends a guest's message to their request when their host binding's account lost its sign-in", async () => {
    const host = await hostWithUser(db);
    await makeHostReady(db, host.hostAccountId, { displayName: "Eunwoo Lee" });
    const { sender } = await im.link(host.hostAccountId);
    // The host's Google sign-in is gone, but their binding stays active.
    await db`delete from app.google_identities where host_account_id = ${host.hostAccountId}`;
    const guest = await linkedGuest(sender, "Ada Lovelace");

    expect((await im.deliver({ sender, text: "Can we do Tuesday instead?" })).outcome).toBe("forwarded");
    expect((await guestInputs(guest.requestId)).map((input) => input.message)).toEqual(["[iMessage] Can we do Tuesday instead?"]);
    expect(await hostInputs(host.hostAccountId)).toEqual([]);
    // A later message goes there too, rather than being dropped after a refusal.
    expect((await im.deliver({ sender, text: "Mornings are best" })).outcome).toBe("forwarded");
    expect(await guestInputs(guest.requestId)).toHaveLength(2);
  });

  it("makes another host's request the account's sent request for a host who is also a guest", async () => {
    const host = await hostWithUser(db);
    await makeHostReady(db, host.hostAccountId, { displayName: "Dana Scully" });
    const { sender } = await im.link(host.hostAccountId);
    const other = await createTestRequest(db);
    await makeHostReady(db, other.hostAccountId, { displayName: "Fox Mulder" });
    const guest = await linkedGuest(sender, "Fox Mulder", other.hostAccountId);
    // The host booked with themself too: that request is theirs as its host, never a sent one.
    const self = await linkedGuest(sender, "Dana Scully", host.hostAccountId);
    expect(await listSentRequests(db, host.hostAccountId, null)).toEqual([]);

    // The account holder's message goes to the account assistant, which now
    // reaches the other host's request as a sent request, by ref.
    expect((await im.deliver({ sender, text: "Is Friday possible?" })).outcome).toBe("forwarded");
    expect(await hostInputs(host.hostAccountId)).toEqual(["[iMessage] Is Friday possible?"]);
    expect(await guestInputs(guest.requestId)).toHaveLength(0);
    expect((await listSentRequests(db, host.hostAccountId, null)).map((item) => item.requestId)).toEqual([guest.requestId]);
    expect(await readAccountSentAccess(db, host.hostAccountId, guest.requestId)).toMatchObject({ host_account_id: other.hostAccountId, closed: false });
    expect(await readAccountSentAccess(db, host.hostAccountId, self.requestId)).toBeNull();
    // The receiving host gains nothing: the match is the guest's side only.
    expect(await listSentRequests(db, other.hostAccountId, null)).toEqual([]);

    // An exact command is the host's.
    const since = await outboxOf(sender);
    expect((await im.deliver({ sender, text: "help" })).outcome).toBe("command");
    // A command gets the read mark beside its reply, in no set order (D20).
    expect((await sentTo(sender, since)).sort()).toEqual(["[signal]", helpText("http://localhost:3000", "en")].sort());

    // A later message stays in the account conversation and records nothing twice.
    await im.deliver({ sender, text: "Mornings are best" });
    expect(await hostInputs(host.hostAccountId)).toEqual(["[iMessage] Is Friday possible?", "[iMessage] Mornings are best"]);
    expect(await db`select request_id from app.requester_host_profiles where host_account_id = ${host.hostAccountId}`).toHaveLength(1);
  });
});

describe("a guest's notices", () => {
  it("freezes the expiry notice without the booking link", async () => {
    const sender = newSender();
    const request = await linkedGuest(sender, "Ada Lovelace");
    await db`update app.requests set state = 'expired', closed_at = now() where id = ${request.requestId}`;
    await db.begin((tx) => enqueueStatusNotice(tx, testNotices, request.requestId, { kind: "status_expired" }).then(() => undefined));
    const since = await outboxOf(sender);
    await runGuestNotice(request.requestId, { kind: "status_expired" });
    const texts = await sentTo(sender, since);
    expect(texts).toEqual([GUEST_NOTICE_TEXTS.en.status_expired("Ada Lovelace")]);
    expect(texts.join("\n")).not.toContain(request.bookingId);
  });

  it("tells the guest the meeting is booked, keeps the binding, and forwards later questions (U18)", async () => {
    const sender = newSender();
    const request = await agreedRequest(db, google);
    await linkGuest(sender, request.requestId);
    const approved = await asHost(db, request.hostAccountId, request.requestId, approveCommand, { version: 1 }, {
      expectedRevision: await revisionOf(db, request.requestId),
    });
    if (!approved.ok) throw new Error(`approve failed: ${approved.error.category}`);
    expect(await runBooking(db, bookingDeps(db, google), approved.result.bookingId)).toBe("completed");

    const since = await outboxOf(sender);
    await runGuestNotice(request.requestId, { bookingId: approved.result.bookingId, kind: "booking_confirmation" });
    const [text] = await sentTo(sender, since);
    expect(text).toMatch(/^✅ Booked with Ada Lovelace\n.+\n\nThe invitation is in your email\. Ask here anytime about the time or place\.$/);
    expect(text).not.toContain(request.bookingId);
    const [binding] = await db<{ state: string }[]>`select state from app.requester_imessage_bindings where request_id = ${request.requestId}`;
    expect(binding!.state).toBe("active");

    // A later question reaches the booked request's discussion.
    expect((await im.deliver({ sender, text: "When is it again?" })).outcome).toBe("forwarded");
    expect(await guestInputs(request.requestId)).toHaveLength(1);
  });

  it("sends nothing to a guest who unlinked, and their text goes nowhere", async () => {
    const sender = newSender();
    const request = await linkedGuest(sender);
    expect((await asGuest(request.requestId, REQUESTER_IMESSAGE_OPERATIONS.unlink)).ok).toBe(true);

    await db.begin((tx) => enqueueStatusNotice(tx, testNotices, request.requestId, { kind: "status_declined" }).then(() => undefined));
    expect(await db`select 1 from app.jobs where kind = ${IMESSAGE_NOTICE_JOB} and dedupe_key = ${guestNoticeKey(request.requestId, { kind: "status_declined" })}`).toHaveLength(0);

    expect((await im.deliver({ sender, text: "Still there?" })).outcome).toBe("unlinked_reply");
    expect(await guestInputs(request.requestId)).toHaveLength(0);
  });
});
