# Design

## Context

See [proposal.md](proposal.md) for the motivation. This change builds on the guest email channel that [`requester-email-channel`](../archive/2026-11-24-requester-email-channel/design.md) built:

- the AgentMail receiver (`agent/channels/agentmail.ts`, `lib/server/agentmail-receiver.ts`), which stores a signed, deduplicated receipt and one `email_receipt` job, and never stores a body, sender or recipient;
- the `email_receipt` job (`lib/server/email-receipts.ts`), which reads the message from AgentMail and runs the checks of its design section 5 in order: own message, auto-reply, delivery class, sender evidence, link code, bound thread, new thread;
- `email_replies` and the `email_reply` job (`lib/server/email-replies.ts`), which wait for a turn to end, freeze its text and send one reply with `Idempotency-Key`, never repeating an uncertain send after 23 hours;
- the AgentMail adapter (`lib/server/agentmail.ts`), whose `ReceivedMessage` has no `to` or `cc` and whose `reply` posts only `{ text }`.

Two things in the schema shape this design. `app.bookings` requires a request, a proposal and an approval (`bookings.sql`), and `app.email_threads` requires a request (`email_threads.sql`). An email meeting has none of these. Group meetings already book without them: `group_meetings` holds its own `calendar_id`, `event_id` and `event_attempt`, and `lib/server/group-close.ts` derives a fixed event ID from the group's ID ([`group-scheduling`](../../specs/group-scheduling/spec.md#requirement-hosts-choice-books-one-group-event)). An email meeting follows that shape.

Host Google sign-in addresses are in `app.google_identities.email`. The closest existing conversation is the room meeting of [`group-chat-scheduling`](../group-chat-scheduling/design.md): one organizer, several people in one shared conversation, and fixed rules about who may settle the time.

Before designing each module, read how the reference repositories structure a shared-conversation channel and its tests ([reference repositories](../../../documentations/technical_specification/02_frontend_architecture.md#reference-repositories)), and name the revision in the pull request.

## Goals / Non-Goals

**Goals:** a host delegates by copying the inbox. Thyme settles a time with the people on the thread and books it. A message proves who wrote it, and no participant can act for another or choose who Thyme writes to. Retries, outages and lost responses neither duplicate a reply nor create a second event.

**Non-Goals:**
- delegating from an address other than the Google sign-in address (Q2);
- the group link `/g/<token>` in a thread;
- attachments, calendar files sent by participants, and reading an attendee's calendar;
- a host's private email conversation with Thyme (the inbox alone answers the host with a fixed line);
- changing the guest email channel's rules for request-bound threads, `app.bookings` or `app.approvals`.

## Decisions

### 1. Routing in the receipt job

The `email_receipt` job keeps its first four checks (own message, auto-reply, delivery class, sender evidence). It then adds two checks before the link-code check, under `EMAIL_DELEGATION=on`:

| Check | Matches when | Effect |
|---|---|---|
| Delegated thread | An `email_meetings` row holds this inbox and thread | Section 5's reading rules; the request-binding checks never run for it |
| New delegation | No such row, and the From address's keyed hash equals the hash of an active host's Google sign-in address | Section 2 |

Everything else falls through to today's checks unchanged. A message that fails sender evidence in a delegated thread is still dropped by the fourth check, so it never reaches section 5 and never changes who Thyme writes to.

A host who writes to the inbox alone, with another host's `@handle` in the subject, books that host as a guest today. That case has no other recipient, so it gets the fixed reply of section 2 instead. A host who wants to book another host uses that host's page or their own messenger.

Rejected: a separate inbox for delegation. A second inbox would make hosts remember two addresses, and the account's inbox count is limited. Rejected: an `email_threads` row with a nullable request. That breaks the one-binding-per-request index, its cleanup's join on `requests`, and the bound-thread forwarding in `processReceivedMessage`, which would forward a delegated reply into a request.

### 2. Recognizing a delegation

The host is found by the keyed hash of the lowercased From address against a keyed hash of `google_identities.email`, which this change adds and keeps up to date at sign-in. The hash avoids scanning addresses in plain text. The host must be active with setup finished (the same guard as a public host page). A host found but not set up gets the fixed reply, to the host only.

The adapter gains `to` and `cc` on `ReceivedMessage`. Recipients are the union of `to` and `cc`, less the host's address and the inbox. The inbox is in neither when it was in Bcc, or when the mail came through a list or alias. (Task 1.3 found that AgentMail also reports `bcc` when the inbox was a Bcc recipient; the rule stays "in neither `to` nor `cc`", so a list or alias delivery is refused the same way.) Both cases get the same fixed reply: "Put Thyme in To or Cc so it can reply to everyone." No recipients, more than 10 To recipients, or the daily limit each get their own fixed reply. These refusals go with `reply` and an explicit `to` of the sender alone.

A delegation that starts writes, in one transaction:
- the `email_meetings` row with the inbox and thread;
- its `email_meeting_people`;
- the first message as the meeting's first input, keyed by the receipt ID, with its provider message ID as the meeting's latest accepted message.

When the host added Thyme to an existing thread, the host's message includes the quoted history, which is the context Thyme needs. So for the first message only, the input is the full plain text, not the extracted new text.

### 3. Attendees and copied people

`email_meeting_people` holds one row per address:
- the role (`host`, `attendee`, `copied`);
- the keyed hash, and the sealed address and display name;
- the label the model sees (`Attendee 1`, `Copied 1`);
- the person's timezone when they name one;
- `present`, which says whether they are on the thread now;
- when they joined.

To recipients are attendees and Cc recipients are copied. Only an **accepted** message changes the list. An accepted message is one that passed sender evidence and came from a person of the meeting. Its To and Cc addresses that are not yet rows are added as `copied`. Rows missing from its recipients and From are marked not `present`, unless the row is the host or an attendee.

A meeting has at most 20 people, and an addition past that is not stored. The first time this happens, the host gets one messenger notice.

Only a host-authored input can run the `email_meeting.set_role` tool, which promotes or removes a person by label. The server checks the input's author role, not the model's claim.

Rejected: everyone must agree (see D2). Rejected: treating a later addition as an attendee, which would let any attendee add people whose agreement then blocks the host.

### 4. Offering times

The meeting's terms come from the host's first message and the host's settings:
- length: from the message, else the host's default meeting length;
- date range: from the message, else the next 14 days;
- form and place: from the message, else the host's default and online-link plan.

The model sets them with `email_meeting.set_terms`, and only from a host-authored input. The service runs the existing feasibility evaluation for the host and offers the first three of its spread order. Times the evaluation keeps beyond three are offered when attendees ask, as `laterCandidates` are today.

An attendee's own suggestion goes through `email_meeting.check_time`. A time that fits becomes an offer, with that attendee's agreement recorded. Offers render in the host's zone and in each zone a person named.

### 5. Agreement and booking

Each accepted message becomes one input of the meeting's eve session, with its author's person row. Turns run one input at a time, as every session does through the session-owner hook, so a tool call always belongs to exactly one author. The session is created like a group conversation's: owned by no requester and indexed by the meeting.

| Tool | Who may cause it | Effect |
|---|---|---|
| `email_meeting.agree(offer)` | The input's author, if an attendee | Records that attendee's agreement to the offer |
| `email_meeting.withdraw(offer)` | The input's author, if an attendee | Removes it |
| `email_meeting.settle(offer or time)` | The host | Settles the time |
| `email_meeting.set_terms`, `set_role`, `check_first` | The host | Changes terms or people, or records that the host asked to check before booking |
| `email_meeting.stop` | Anyone on the meeting | Stops the meeting (section 8) |

When the agreements cover every attendee for one offer, the meeting goes to `booking`. With `check_first` set, it goes to `awaiting_host` instead, and the host gets one messenger notice with the time and the attendees. Then only the host's settle books it: in the thread, in the messenger or in `/app`.

Booking follows the group meeting's path, not `app.bookings`:
- `email_meetings` stores `calendar_id`, `event_id` (the meeting's ID as 32 hex digits plus `event_attempt` in base 32, as `groupEventId` does) and `event_attempt`. The event ID is fixed before dispatch.
- Under the per-host lock, the job rechecks the interval with the shared evaluation. The host's other in-flight and confirmed bookings and group events count as busy.
- It inserts the event in the host's booking destination with the attendees' sealed addresses as guests, and lets Google send the invitations.
- A lost response is reconciled by reading the fixed ID.
- A failed recheck books nothing. It marks the offer `gone`, increments `event_attempt`, returns the meeting to `offering`, and queues a reply with new times.

The booking authority is the meeting's starting message and the agreement or settle rows. That is the modified [`calendar-booking`](specs/calendar-booking/spec.md) requirement, which adds email meeting attendees beside group participants.

**From the host's messenger and `/app`.** The host's conversation gets `email_meetings.list`, `email_meetings.settle`, `email_meetings.stop` and `email_meetings.cancel`. A meeting is named by its attendees' display names and subject. When the host has exactly one open email meeting, that one is meant. Otherwise Thyme asks which one, as one question with the open meetings as choices. `/app` acts on the card the host pressed.

### 6. Records

| Table | Holds |
|---|---|
| `email_meetings` | ID, host, inbox and thread IDs (one meeting per thread), eve session, state (`offering`, `awaiting_host`, `booking`, `booked`, `stopped`, `expired`, `cancelled`), terms, `check_first`, latest accepted message ID, `calendar_id`, `event_id`, `event_attempt`, booked start and end, and the start, stop, expiry and end times |
| `email_meeting_people` | ID, meeting, role, keyed address hash, sealed address, display name, label, timezone, `present`, joined time. One row per meeting and address |
| `email_meeting_offers` | ID, meeting, start and end, source (`evaluation`, `attendee`, `host`), state (`open`, `gone`, `booked`) |
| `email_meeting_agreements` | Meeting, offer, person, the provider message ID it came from, time. One per person and offer. It keeps the message ID, not a receipt reference, so it outlives the 30-day receipt deletion |

`email_replies.request_id` is already nullable. It gains a nullable `email_meeting_id`, a check that exactly one of the two is set, and the kinds `delegation_refusal`, `booked`, `stopped`, `expired` and `cancelled`. Every new table has row-level security and no grants to `anon` or `authenticated`.

### 7. Replies

Thyme never uses `reply-all`. That would let whoever wrote last choose the recipients, including a spoofed message that the receipt job dropped.

Every reply in a delegated thread is a `POST /v0/inboxes/{inbox}/messages/{message}/reply` to the meeting's latest accepted message, with an explicit recipient list built from the meeting's people:
- `to`: the host and the present attendees;
- `cc`: the present copied people.

The send keeps today's freeze, `Idempotency-Key` and at-most-once rule for uncertain sends. The recipients are frozen with the text, so a retry cannot change them.

The model never sees an address (D8). Its input is a header line, `From: Attendee 1 (Jane Kim)`, followed by the extracted text. In the body, an address that belongs to the meeting is replaced by that person's label, and any other address by `[email]`. Thyme's instructions for a delegated thread (`agent/instructions/host-email.ts`) are short, in the language of the host's message, and say who Thyme acts for. They forbid naming the host's other events, and tell the model that only the tools settle anything.

### 8. Limits and stopping

The daily limit of 20 is counted per host from `email_meetings.created_at`. The limit of 10 attendees is applied at start and on `set_role`, and the limit of 20 people on every accepted message. Model use counts against the host's existing model allowance, as the host's own conversation does.

- **Expiry:** a job due 14 days after start sets the state to `expired` if no event was booked. It queues one fixed reply and sends the host one messenger notice.
- **Stop:** `stop` sets the state to `stopped`, queues one fixed reply ("{host}'s assistant is stepping away from this thread."), and sends the host one messenger notice.
- **After either:** later messages in the thread are stored as receipts and ignored.
- **Cancel:** only the host cancels a booked event. Cancelling deletes it through Google, sets `cancelled` and queues one fixed reply. An attendee's request to cancel is answered with a fixed line and becomes a host notice.

### 9. As implemented

Recorded on 2026-12-11 with the implementation (#697). Where these differ from the sections above, these hold.

- **Address hash.** People's keyed address hashes reuse `senderHash` from the guest email channel, so one rule hashes every sender.
- **Inbox alone in To.** When the inbox is the only To address besides the host's, the Cc people are the attendees: a host who writes "To: Thyme, Cc: Jane" means Jane must agree.
- **Stop without the model.** A message whose text is only `stop`, `unsubscribe`, `중지` or `그만` stops the meeting as a fixed command (`asksToStop` in `lib/server/email-meetings.ts`); no model turn runs. The `email_meeting.stop` tool covers other wordings.
- **No travel estimate.** Offers use the host's settings and calendars, but an email meeting runs no route estimate: attendees' places are unknown.
- **Expiry job at start.** The 14-day expiry job is published in the same transaction that starts the meeting, so a meeting never lacks one.
- **A fifth table.** `email_meeting_inputs` links each conversation input to the meeting, the author's person row, the receipt and the provider message ID, so a tool finds its input's author from `agent_sessions.current_input_id` without trusting the model.
- **Reply kinds.** `email_replies` also gains `offers` for the reply with new times after a failed recheck, beside the kinds of section 6.
- **Which meetings hold time.** A meeting counts as busy for the host's other bookings, group meetings and email meetings only when it is `booked`, or `booking` with its `event_id` fixed (`emailMeetingHolds`). Two meetings racing for one time therefore cannot both release it; the one whose recheck runs second fails. Email meeting offers also count the host's `reserved`, `dispatching` and `confirmed` request bookings as busy while their events are not yet listed.
- **Agreement race.** `recordAgreement` locks the meeting row before it inserts, so of two last agreements arriving together exactly one moves the meeting on.
- **Tool names.** The tools are named with underscores; the meeting session has only these: `email_meeting_status`, `offer_times`, `check_time`, `agree`, `withdraw`, `settle`, `set_terms` (whose `checkFirst` replaces a separate `check_first` tool), `set_role`, `set_timezone`, `stop` and `request_cancel`. The host's conversation gets `email_meetings_list`, `email_meetings_settle`, `email_meetings_stop` and `email_meetings_cancel`.
- **Naming a meeting to the host.** A host tool names a meeting by its attendees, subject and a short reference, the first 8 hex digits of its ID. With several open and none named, it returns the choices and changes nothing.
- **A booking that runs out of attempts (review).** The booking job's `onExhausted` releases the time with a new event ID, offers other times in the thread and tells the host, so a meeting never stays `booking`. Every release re-arms the expiry check, which skipped the meeting while it was booking.
- **Stop while booking (review).** A stop that arrives while the meeting is `booking` sends its reply and notice at once. The booking job then sees the stop: a created event is kept and the meeting ends `stopped` with no booked reply, or nothing was booked and the meeting ends `stopped`. A stopped meeting with a booked event still holds its time, and the host can still cancel the event; that cancel sends nothing to the thread.
- **Display names (review).** A display name that contains `@` is not stored, so an address never reaches the model or `/app` as a name.
- **Offer positions (review).** Recording an offer locks the meeting row, so the meeting's turn and the host's messenger cannot take the same position.
- **Notices.** The host's fixed messenger lines are `EMAIL_MEETING_NOTICES` in `lib/server/channel-texts.ts`, in English and Korean.
- **`/app`.** `GET /api/host/email-meetings` and `POST /api/host/email-meetings/{id}` (`settle` or `cancel`) serve the cards; they authenticate the host as the request routes do. Email cards count under **All** and **Received**.
- **Tool callbacks hold no functions (task 7.1).** eve keeps each dynamic tool's callbacks across steps and accepts only JSON data in their closures. The meeting tools call `meetingToolDependencies()` from their module and capture nothing; the first Production run of task 7.1 lost every tool to a captured dependency function. `tests/integration/email-meeting-eve.test.ts` runs a meeting's first turn through `eve dev` and checks that the model is offered the tools.

## Risks / Trade-offs

- [AgentMail may not deliver mail that names the inbox only in Cc] → Task 1.3 found on 2026-12-11 that it does, from Gmail and Google Workspace senders, and that an explicit-recipient reply threads in Gmail. Outlook was not checked, on the owner's decision.
- [A Workspace domain filed AgentMail's replies as spam in task 1.3] → The host would see Thyme going quiet. The owner decides whether a custom sending domain is needed before the switch goes on in Production.
- [A reply with explicit `to` and `cc` may not thread in Gmail or Outlook] → Task 1.3 records the `In-Reply-To` and `References` that AgentMail sends, and how both clients show them.
- [AgentMail does not document `Idempotency-Key` for messages] → The guest channel already depends on it. Task 1.3 checks it once with a repeated key. Without it, an uncertain send is never repeated at all, so a missed reply is possible and a duplicate is not.
- [Participants never asked to talk to an AI, and their addresses are processed] → The first reply says what Thyme is, "stop" works for anyone, and Thyme writes only to people an accepted message named. Addresses are sealed, and the privacy policy is updated. AgentMail forbids cold outreach, and Thyme never starts a thread.
- [An attendee's domain fails DMARC and DKIM, so their replies are ignored] → The host can settle the time in the thread, the messenger or `/app`. The expiry notice tells the host a thread stalled.
- [The host names a time the attendees have not agreed to] → That is the host's call, as with any calendar invitation. The invitation lets attendees decline in Google.
- [The free plan's 100 emails a day and its footer] → Task 1.2 records the plan, and the owner chooses before the switch goes on in Production.
- [A model turn could try to settle the time on an attendee's say-so] → The tools check the input author's role on the server. The model's text cannot change it.
- [Email meeting events are a third booking shape beside requests and group meetings] → The recheck counts all three as busy. Task 5.1 tests an email meeting that competes with a request for one slot.

## Migration Plan

The switch stays `off` in Production until tasks 1.2 and 1.3 are recorded and the owner turns it on. The schema change only adds tables and columns and widens a check. Rollback is `EMAIL_DELEGATION=off`: delegated threads then get no further replies, and booked events stay in the host's calendar.

## Open Questions

- Q2 (delegating from another address) is deferred. It adds a verified-address list and changes only the lookup in section 2.
