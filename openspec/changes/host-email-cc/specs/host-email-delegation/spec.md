# Spec Delta

## Purpose

Let a host hand scheduling to Thyme by copying the product inbox on an email: Thyme agrees a time with the people on the thread, under the host's calendars and settings, and books it in the host's calendar.

## ADDED Requirements

### Requirement: Delegation recognized from the host's own address
While `EMAIL_DELEGATION` is `on`, a new thread SHALL start an email meeting only when its first message to reach the inbox passes the sender-authentication rule of `requester-email-threads`, its From address equals the Google sign-in address of an active host who has finished setup, and its To or Cc names at least one address other than the host's and the inbox's. While the switch is `off`, no email meeting SHALL start.

#### Scenario: Host copies the inbox
- **WHEN** a set-up host writes from their Google sign-in address to a colleague with the product inbox in Cc, and the message passes DMARC
- **THEN** one email meeting starts for that host and thread

#### Scenario: Spoofed host address
- **WHEN** a message claims a host's Google address as From but has no passing aligned DMARC or DKIM result
- **THEN** no email meeting starts and no reply is sent

#### Scenario: Switch off
- **WHEN** `EMAIL_DELEGATION` is `off` and a host copies the inbox
- **THEN** no email meeting starts and the message follows the guest rules

### Requirement: Delegations that cannot start answer the host alone
Instead of starting an email meeting, Thyme SHALL send one fixed reply to the sender only, and to no other recipient, in these cases: the inbox is in neither To nor Cc (Bcc, a list or an alias), the host has not finished setup, the message names no other recipient, or it names more attendees than the limit. The reply SHALL say what to change. Nothing else SHALL be stored for the thread.

#### Scenario: Inbox in Bcc
- **WHEN** a set-up host's authenticated email reaches the inbox without the inbox in To or Cc
- **THEN** only the host receives a fixed reply asking to put Thyme in Cc, and the other recipients receive nothing

#### Scenario: Host not set up
- **WHEN** an active host who has not finished setup copies the inbox
- **THEN** only the host receives a fixed reply saying to finish setup first

### Requirement: Attendees and copied people
At the start, every To address other than the host's and the inbox's SHALL be an attendee, and every Cc address other than those SHALL be copied. When the inbox is the only To address besides the host's, every Cc address other than the host's SHALL be an attendee instead. An address that first appears in a later accepted message (one that passed sender authentication and came from the host or a person of the meeting) SHALL be copied; other messages SHALL add no one. Only the host's own words SHALL make a copied person an attendee or remove an attendee. An email meeting SHALL have at most 10 attendees and 20 people.

#### Scenario: Assistant copied for information
- **WHEN** the host writes to Jane with Jane's assistant and the inbox in Cc
- **THEN** Jane is an attendee and her assistant is copied

#### Scenario: Inbox alone in To
- **WHEN** the host writes to the inbox with Jane and Min in Cc
- **THEN** Jane and Min are attendees

#### Scenario: Attendee adds someone
- **WHEN** an attendee replies to everyone and adds a new address
- **THEN** that address is copied, receives Thyme's later replies and is not an attendee

#### Scenario: Unverified message adds no one
- **WHEN** a message that fails sender authentication arrives in the thread with new addresses in Cc
- **THEN** no one is added, and Thyme's next reply does not go to those addresses

#### Scenario: Host promotes a copied person
- **WHEN** the host replies in the thread "Mina should join too", naming a copied person
- **THEN** that person becomes an attendee and her agreement is needed

### Requirement: First reply discloses and offers times
Thyme's first reply SHALL go to everyone on the thread, in the language of the host's message. It SHALL say that Thyme is an AI scheduling assistant acting for the host, and that replying "stop" removes it. It SHALL offer three times that fit the host's calendars and settings, and the length and date range in the host's message, or the host's defaults where the message names none. Each time SHALL be shown in the host's timezone, with the zone named.

#### Scenario: One attendee
- **WHEN** the host writes "Copying Thyme to find us 30 minutes next week" to one attendee
- **THEN** everyone on the thread receives one reply from Thyme that names it as the host's AI assistant and offers three 30-minute times next week, each in the host's timezone with the zone named

#### Scenario: Attendee in another timezone
- **WHEN** an attendee replies that she is in `America/New_York`
- **THEN** Thyme's next times are shown in both the host's timezone and `America/New_York`

### Requirement: Only verified participants are read
A reply in an email meeting's thread SHALL reach the model only when it passes the sender-authentication rule and its From address is the host or a person of that meeting. The model SHALL receive each message's sender as a role and display name (host, attendee, copied), never as an address. Other messages SHALL be ignored without a reply.

#### Scenario: Unknown sender
- **WHEN** someone whose address was never on the thread writes into it
- **THEN** nothing reaches the model and no reply is sent

#### Scenario: Unauthenticated attendee
- **WHEN** an attendee's reply carries no passing aligned DMARC or DKIM result
- **THEN** nothing reaches the model, nothing is recorded for that attendee and no reply is sent

### Requirement: Agreement only from the attendee's own message
An attendee's agreement to a time SHALL be recorded only while serving a message from that attendee. Another attendee, a copied person or the host SHALL NOT agree on the attendee's behalf. When an attendee accepts a time that Thyme did not offer, Thyme SHALL first check it against the host's calendars and settings. A time that does not fit SHALL get other times in reply.

#### Scenario: Copied person answers for an attendee
- **WHEN** a copied assistant replies "Jane can do Tuesday 3pm"
- **THEN** no agreement is recorded for Jane

#### Scenario: Attendee suggests a time
- **WHEN** an attendee replies "Thursday at 10 works better" and that time fits the host's calendars
- **THEN** Thyme replies to everyone offering Thursday at 10, with the attendee's agreement recorded

### Requirement: Booking from agreement or the host's word
When every attendee has agreed to the same time, or the host names a time in the thread, their linked messenger or `/app`, the service SHALL recheck the host's calendars and book one event in the host's booking destination with the attendees as guests, so Google emails the invitations. No host approval SHALL be needed, unless the host's first message asked to check first; then full agreement SHALL wait for the host to name the time. The thread SHALL get one reply naming the booked time.

#### Scenario: Everyone agrees
- **WHEN** both attendees agree to Tuesday 15:00 and the host's calendars are still free then
- **THEN** one event is booked with both attendees as guests, the thread gets one reply with the time, and the host's linked messenger gets one notice

#### Scenario: Host asked to check first
- **WHEN** the host's first message said "check with me before booking" and every attendee agreed to a time
- **THEN** nothing is booked, the host's linked messenger gets one notice with the time, and the event is booked when the host names that time

#### Scenario: Host names the time
- **WHEN** the host replies in the thread "Let's do Wednesday 10am" and that time fits
- **THEN** the event is booked at Wednesday 10:00 whether or not every attendee has agreed

### Requirement: Recheck before booking
A booking from an email meeting SHALL fix its provider event identity before dispatch and, under the host's booking lock, recheck the interval against the host's calendars, counting the host's other in-flight and confirmed bookings and group and email meeting events as busy. A repeated insert SHALL be reconciled to one event. A time that no longer fits SHALL book nothing, and the thread SHALL get new times in reply.

#### Scenario: Request competes for the same slot
- **WHEN** an approved request and an email meeting's agreed time overlap for the same host
- **THEN** at most one of them creates an event, and the other fails its recheck

#### Scenario: Calendar changed meanwhile
- **WHEN** the agreed time was taken in the host's calendar before booking
- **THEN** no event is created and Thyme replies to everyone with new times

### Requirement: Stopping and cancelling
The host SHALL be able to stop an email meeting in its thread, in their linked messenger or in `/app`, and to cancel its booked event in those same places. In the messenger, an email meeting SHALL be named by its attendees and subject; with more than one open, Thyme SHALL ask which, as one question. A participant whose message is only "stop" (or "unsubscribe", "중지" or "그만") SHALL end Thyme's part in the thread without a model turn, and the host's messenger SHALL be told. After stopping, Thyme SHALL send nothing more in that thread. An attendee asking to cancel a booked meeting SHALL be told that the host has been asked, and the host SHALL be told. Stopping SHALL NOT cancel a booked event.

#### Scenario: Attendee stops Thyme
- **WHEN** an attendee replies "stop"
- **THEN** Thyme sends nothing more in the thread and the host's linked messenger gets one notice

#### Scenario: Host with two open email meetings stops one in the messenger
- **WHEN** the host has two open email meetings and writes "stop the email with Jane" in their linked messenger
- **THEN** only the meeting whose attendees include Jane is stopped

#### Scenario: Host cancels from /app
- **WHEN** the host cancels a booked email meeting in `/app`
- **THEN** the event is cancelled through Google and Thyme replies once in the thread that the meeting is cancelled

### Requirement: No new threads and no outsiders
Thyme SHALL write in an email meeting only as replies in its thread, addressed to the host and the present attendees and copied people, as the latest accepted message named them. It SHALL never start a thread with a participant and never write to an address that no accepted message named. Replies SHALL carry no booking link, linking code, host-private note or calendar detail beyond the times offered.

#### Scenario: Participant removed from the thread
- **WHEN** an attendee's authenticated reply to everyone leaves out one copied person
- **THEN** Thyme's next reply does not go to that copied person

### Requirement: Email meeting limits
A host SHALL start at most 20 email meetings in a rolling day. Further delegations SHALL get the fixed reply to the host only. An email meeting with no booking 14 days after it started SHALL stop, with one reply in the thread and one notice to the host.

#### Scenario: Twenty-first delegation
- **WHEN** a host copies the inbox for the 21st time in 24 hours
- **THEN** only the host receives a fixed reply, and no email meeting starts

#### Scenario: Stalled thread
- **WHEN** 14 days pass after an email meeting started without a booking
- **THEN** Thyme replies once that it is stepping away, and the host is told

### Requirement: Host sees email meetings
`/app` SHALL list the host's email meetings in Requests with the tag **Email**, the attendees' display names, the state (offering, waiting for the host, booked, stopped, expired, cancelled) and the booked time when there is one, with **Name this time** for a meeting waiting for the host and **Cancel** for a meeting that is not stopped, expired or cancelled. Email meetings SHALL count under **All** and **Received**, and the list SHALL read them again while one is booking. The list SHALL show no participant address.

#### Scenario: Booked email meeting in /app
- **WHEN** the host opens Requests after an email meeting booked
- **THEN** a card tagged **Email** shows the attendees' names, **Booked** and the time, with **Cancel**

### Requirement: Email meeting retention
Participant addresses SHALL be stored only as keyed hashes for matching and sealed copies for sending. An email meeting, with its people, offers, agreements and sealed addresses, SHALL be deleted 30 days after it stopped, expired, was cancelled or its booked event ended. Its receipts and replies SHALL follow the existing 30-day email record retention, and an agreement SHALL keep the provider message ID it came from so it outlives its receipt.

#### Scenario: Retention sweep
- **WHEN** the cleanup runs 31 days after an email meeting's booked event ended
- **THEN** the meeting, its people, offers, agreements and sealed addresses are gone
