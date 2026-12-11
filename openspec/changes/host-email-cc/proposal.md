# Proposal

Tracking issue: [#697](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/697).

**Status: proposed on 2026-12-11 from the repository owner's request ("호스트가 CC로 Thyme 넣는 기능 기획해줘"). The owner chose D5 (book without a second approval) on 2026-12-11. No teammate has reviewed it. The other choices are marked proposed under [Decisions](#decisions).**

## Why

A host who is already writing to someone by email has to send them to the booking link, or move the conversation to their messenger, before Thyme can help. The usual way to hand scheduling to an assistant is to copy the assistant on the email: "Copying Thyme, who will find us a time." Today the product inbox only serves guests. A guest starts a thread with a host's `@handle` in the subject ([`meeting-requests`](../../specs/meeting-requests/spec.md#requirement-requests-started-by-email), [`requester-email-threads`](../../specs/requester-email-threads/spec.md)). The [product requirements](../../../documentations/02_product_requirements.md#10-dependencies-and-open-decisions) and the [guest booking flow](../../../documentations/user_experience/06_guest_booking_flow.md) list the host's own email channel as a proposed extension that has not been designed.

The product inbox `findmeatime@agentmail.to` exists (owner, 2026-12-11). The provider setup and decision log still record it as blocked, and task 1.2 corrects them. AgentMail's message has `to`, `cc`, `from`, `authentication_results` and the thread locators. Its reply endpoint takes explicit `to` and `cc`, and a message allows up to 50 recipients ([AgentMail messages](https://docs.agentmail.to/messages), opened 2026-12-11). Its documentation does not say whether mail that names the inbox only in Cc is delivered. Task 1.3 checks that on the real inbox first.

## What Changes

- **Copy Thyme to delegate.** A set-up host writes to one or more people from their Google sign-in address and puts the product inbox in Cc (or To). Thyme replies to everyone on the thread. It introduces itself as the host's scheduling assistant, offers three times from the host's calendars under the host's settings, and asks which works.
- **Who is who.** The sender is the host only when the From address matches the host's Google sign-in address and passes the existing DMARC or aligned DKIM check. People in To, other than the host and the inbox, are **attendees**: they must agree, and they are invited. People in Cc, and people added later in the thread, are **copied**: they get Thyme's replies, but their agreement is not needed and they are not invited unless the host says so.
- **Negotiation in the thread.** Attendees answer by replying. Thyme reads replies only from the host and the people of the meeting, and only when they pass the same authentication. Only those accepted messages change who Thyme writes to. It records an attendee's agreement only from that attendee's own message. When a time does not work, Thyme offers others, including times an attendee suggests that fit the host's calendar. The host's own replies in the thread are the host's instructions: changing the length, ruling out a day, adding an attendee, or naming the time.
- **Booking without a second approval.** When every attendee has agreed to the same offered time, or the host names a time in the thread, Thyme rechecks the host's calendars and books the event in the host's booking destination with the attendees as guests. Google sends the invitations. Thyme replies once in the thread with the booked time. The host's linked messenger gets one notice. If the host's first email asks Thyme to check before booking, the agreed time waits for the host to name it, in the thread, the messenger or `/app`. The event is kept on the email meeting, as a group meeting keeps its own, not as a request's booking.
- **Stopping.** The host can stop or cancel in the thread, in their messenger or in `/app`. Any participant who writes "stop" ends Thyme's part in the thread, and the host is told. Thyme never starts a new thread with an attendee, and never writes to anyone who is not on the thread.
- **What does not start delegation.** An email to the inbox alone, a host address that is not their Google sign-in address, a host who has not finished setup, and Bcc each get one fixed reply to the host only, saying what to do. Bcc gets this reply because a reply to everyone would reveal the copy. An email from someone who is not a host follows today's guest rules.
- **Host view.** `/app` lists email meetings with the tag **Email**, their state, **Name this time** when one waits for the host, and **Cancel**. In the messenger, the host names a meeting by its attendees, and Thyme asks which one when several are open.
- **A switch.** `EMAIL_DELEGATION` is `off` (the default) or `on`. Off keeps today's behavior: the product inbox serves guests only.
- **Privacy.** The privacy policy names what an email meeting stores (the participants' addresses, sealed, and the thread's messages for the model's turns) and how long it is kept.

## Decisions

Proposed on 2026-12-11 unless marked otherwise. No teammate has reviewed them.

| # | Decision | Choice |
|---|---|---|
| D1 | Host identity ([design 2](design.md#2-recognizing-a-delegation)) | The From address equals the Google sign-in address of an active, set-up host, and passes the existing sender-authentication rule. Rejected: any address the host types in settings, which needs its own verification flow (Q2) |
| D2 | Attendees ([design 3](design.md#3-attendees-and-copied-people)) | To recipients are attendees; Cc recipients and later additions are copied. The host can promote or drop people in words. Rejected: everyone on the thread must agree, which stalls on a manager or assistant who is copied for information |
| D3 | Times ([design 4](design.md#4-offering-times)) | Three times from the host's calendars, spread as the feasibility evaluation already spreads them, in the host's timezone with the zone named. An attendee who names another zone gets times in both. Rejected: sending the group link `/g/<token>`, which adds a click and a sign-in to the common one-attendee case |
| D4 | Records ([design 6](design.md#6-records)) | New `email_meetings`, `email_meeting_people`, `email_meeting_offers` and `email_meeting_agreements` tables. The meeting holds its thread and its own event, as `group_meetings` does. Rejected: a request per attendee, which forces the guest booking-link flow on people who never asked for one; an `email_threads` row and an `app.bookings` row, which both require a request |
| D5 | Approval ([design 5](design.md#5-agreement-and-booking)) | **Owner, 2026-12-11:** the host's delegation email is the instruction to book. Agreement from every attendee on one offered time, or the host naming a time, books without a further approval. A first email that asks to check first makes full agreement wait for the host to name the time |
| D6 | Replies ([design 7](design.md#7-replies)) | Each reply names its recipients explicitly: the host and present attendees in To, present copied people in Cc, as the latest accepted message left them. Uncertain sends are never repeated, as on the guest channel. Rejected: `reply-all`, which lets whoever wrote last, including a spoofed message, choose who receives the host's free times |
| D7 | Limits ([design 8](design.md#8-limits-and-stopping)) | At most 10 attendees and 20 people a meeting, and 20 new delegations per host a day. A thread stops after 14 days without a booking, and the host is told |
| D8 | Model input ([design 7](design.md#7-replies)) | The model gets each message's sender as a role and display name (host, attendee n, copied n), never an address. Its tools act only on the email meeting that its input belongs to |

## Open questions

| # | Question | Current knowledge |
|---|---|---|
| Q1 | Is mail that names the inbox only in Cc delivered to the webhook, and does a reply with explicit `to` and `cc` keep Gmail's and Outlook's threading? | Not documented by AgentMail. Task 1.3 checks it on the real inbox |
| Q2 | Should a host be able to delegate from a work address other than their Google sign-in address? | Needs an address-verification flow. Left out of this change and recorded in the design |
| Q3 | Which AgentMail plan covers the expected volume? | The free plan sends 100 emails a day and adds a "Sent via AgentMail" footer. Task 1.2 records the account's plan |

## Capabilities

### New Capabilities

- `host-email-delegation`: a host copies the product inbox on an email, and Thyme schedules the meeting with the people on the thread and books it in the host's calendar.

### Modified Capabilities

- `meeting-requests`: a new thread from a host's Google sign-in address that names other recipients no longer starts a guest request.
- `calendar-booking`: an email meeting's event invites that meeting's attendees, beside the requester and group participants.

## Impact

- Receiver routing in `lib/server/email-receipts.ts`, and a new `lib/server/email-meetings.ts` for the delegated thread, its people, offers, agreements and booking. The AgentMail adapter in `lib/server/agentmail.ts` gains `to` and `cc` on received messages and a reply with explicit recipients; `lib/server/email-replies.ts` sends meeting replies. Booking follows `lib/server/group-close.ts`'s fixed event identity.
- A new eve tool set for an email meeting in `agent/tools/`, its instructions in `agent/instructions/`, and email meeting tools in the host's own conversation.
- Schema: the four `email_meeting*` tables, a keyed address hash on `google_identities`, `email_replies.email_meeting_id` with its kinds, and retention in `app.cleanup_email_records`. `app.bookings`, `app.approvals` and `app.email_threads` are unchanged.
- `/app` Requests list. Host messenger notices in `lib/server/channel-texts.ts`. `EMAIL_DELEGATION` in `.env.example`.
- Documents: product requirements, interfaces, guest booking flow, backend architecture, provider setup, decision log, privacy policy, and their `ko/` mirrors.
