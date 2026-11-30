# Design

## Context

Everything a guest holds is bound to one request: the booking link (`booking_links.request_id`), the request-bound Google grants (`requester_grants.request_id`, "Request-bound Google consent flow"), the guest's messenger binding (`requester_imessage_bindings.request_id`) and the guest thread. A request has one requester (`requests.requester_name`, `contact_email`). Bookings belong to a request's approved proposal and create an event with the requester as the only attendee (`calendar-booking`).

The host chat already starts things for the host in words: changing intake (`lib/server/host-intake-tools.ts`), and requesting another host ("Request another host from the host's messenger"). Host notices go through `enqueueHostNotice` (`lib/server/imessage-notices.ts`).

## 1. A participant is a request

A new `group_meetings` row holds the host, the meeting terms (purpose, length, date range, timezone), with mode and place left open, the number of people, the shared link and a state: `collecting`, `closed`, `booking`, `booked`, `cancelled`.

Each person who opens the shared link gets their own request with `group_meeting_id` set, and with the group's terms copied into `details`. The request then reuses its booking link, requester grants, guest thread and messenger binding without change. The group's terms are fixed: the guest tools refuse changes to purpose, length and windows on a group request.

Rejected: participants in a table of their own, which would duplicate the grant, link, binding and thread machinery for a second kind of guest.

## 2. The shared link

The shared link is a sealed token like the booking link (`lib/server/booking-links.ts`), stored by hash on `group_meetings`. Opening it creates a draft request in the group, as a ready host's public page does today, and moves the browser to that request's booking link, so a returning participant continues their own thread. A link that is full or closed shows that it is closed and creates nothing. The link has no expiry of its own (D14): it stays open until it is full or the host closes it. While the group is open, its participant requests are exempt from the request expiry sweep and their booking links from the 30-day expiry; both apply again from the close.

Participant requests are left out of every host projection, list, count and notice, as drafts are; the group is the host's only view of them (D18). A host chat tool reports the group's progress: the done count against the number and the done participants' names.

The number of people counts participants who reached **done**, not drafts, so someone who opens the link and leaves does not take a place. While the link is open, more people may be in progress than places remain; the first ones to finish fill them, and the others are told the meeting is full.

## 3. The participant's steps

1. **Google.** Identity and Calendar on one consent screen. A group request has no **Skip for now** and no manual availability; it waits on this step until a Calendar grant exists.
2. **One question.** Thyme asks, in one message, about fixed commitments the calendar does not show (classes, work shifts, regular appointments), where they usually are and how they usually travel. It does not ask which hours suit them: a time free on the calendar and outside every stated commitment is one they can meet. Stated commitments are stored as unavailable intervals; hours the participant names as suiting them without being asked are stored as soft preferences that order times without excluding them; the usual place and travel mode are stored for the travel check.
3. **Review.** Thyme shows the times they cannot meet within the group's date range: their calendar busy times and what they said. The guest confirms or corrects them. Confirming is the participant's agreement.
4. **Messenger.** The existing link card, with a skip.
5. **Done.** The request records that it is done, and the guest is told they will get an invitation by email. A done participant cannot change their answers (D13).

### A host who already uses the service

A host who gets another host's group link can send it in their own linked messenger instead of opening it (`lib/server/group-account-join.ts`, tool `join_group_meeting`). Nothing their settings already answer is asked: their usual place (the first of their venue and areas), travel mode, meeting hours and conflict calendars stand in for the question, and Calendar is already connected. The service sends their open times in the group's date range as the slot image, one per week, with one line under it ("This is your group meeting with …. Shall I send it like this, as you've set things up? Tell me any fixed commitment that isn't on your calendar."); everything in the range outside those open times is what they cannot meet. A correction in words (a fixed commitment missing from the calendar, other hours, another place or travel mode) sends a new picture; a yes confirms exactly the picture last sent, by its fingerprint. Only on that yes is a participant request created for the account, already identified and done, with the unavailable times stored as the web review stores them, so the close and the booking treat it like any other participant. `start_request` refuses a group link and points to this tool.

## 4. Confirmed unavailable times

What the participant confirms in step 3 is what the host gets (D11). Confirming stores each listed interval on the participant request with its start, end, whether it lasts all day and, for a calendar event, its place (D17), together with the stated commitments, preferred hours, usual place and travel mode. A place may be kept at neighborhood level. This is a written exception to "Private read-only Calendar access" in `requester-calendar-access`; event titles, attendees and descriptions are not stored, and no participant's places or events are shown to the host or other participants. The participant's calendar is not read again at the close or at booking.

## 5. Closing and the common-time search

The group closes when the set number of participants are done, or when the host closes it in words. A close with no participant done does nothing and tells the host.

The search uses the feasibility rules of `lib/server/feasibility.ts` over the group's date range, for the host and every done participant, with each participant's confirmed intervals as their busy times.

- **In person.** Each option is a pair of a time and a place, as in "Time and place pairs", with every person's travel legs checked from and to their adjacent events, or their usual place when an event has no place. Place candidates come in order (D16): the host's venue and areas, then the participants' usual places, then points between the participants' places, found by geocoding their places and naming a station or neighborhood near the middle with a place lookup. A later tier is searched only when the earlier tiers give fewer than three options.
- **Online.** A time that fits everyone with no travel is an online option. Online options are offered when in-person options are fewer than three.

Soft preferences order the options, and the spreading rule ("Offered times spread across the range") picks up to three. When no option fits everyone, the options are ranked by how many participants fit, and each comes with the names of those who do not.

## 6. The host's choice and booking

The host names an option from the notice, a time with a place or online, or asks for more. The host may name an option that not everyone can make when it is the best there is (D12); contacting those people is the host's own choice. Booking reads the host's conflict calendars again for that time; a time that no longer fits the host books nothing and the host is told. A time that fits becomes one booking of the group: one event in the host's booking destination at the chosen place, or with a Google Meet link when online, with each participant's confirmed email as an attendee and Google's invitations sent. Each participant request then closes as booked, which ends its grant and binding as today.

## 7. Review fixes (2026-11-29)

Two reviews of the pull request found the following, fixed on top of the account assistant session (#499).

- **Migration.** The hand-dated migration sorted before migrations already on the shared project. It is regenerated with pg-delta after #499's (`20261129074423_group_meetings.sql`); apart from the new index below it is the same SQL.
- **Account session.** #499 replaced per-request host conversations with one account session. The group tools are registered there as deferred tools (called through `eve__tool`), the account messenger fragment carries their rules in short form, and the host setup fragment lists their names and inputs under Deferred tools. A group participation is never an ordinary request: the account's state snapshot, sent-request list, sent-request access check, the start-request "continue the open one" lookup and the linked-sender match all leave it out.
- **One participation per address.** `requests_group_email_idx` allows one open participant request per lower-cased contact address in a group, and the identify step refuses a second one (`group_already_joined`) under the group's row lock. A group is joined only with Google or from a host's own chat, so the address is a verified one. A Google return that hits it goes back to the shared link with a notice. A participant who withdrew can join again.
- **Withdrawn participants.** A done participant counts only while their request is open or booked (`ACTIVE_PARTICIPANT`). One who withdrew, or whose request expired or was cancelled, takes no place, is named in no progress answer, is in no option and gets no invitation. After a group closes, done participants' requests expire in seven days like any request, so a host who chooses later than that books without them.
- **Retried choice.** `CreatedEvent` now carries the event's start. A choice is reserved as `booking` in one transaction, the event is written with no transaction open, and the result is recorded in another. A rejected write returns the group to `closed`. An unknown result leaves it `booking`: naming the same option resumes it, and naming another reads the event by its ID first. If it exists, the option at the event's time is recorded as booked and the host is told it was already booked; if it is absent, the group returns to `closed` and the new option is booked.
- **No lock while Google is called.** The close job finds the options before it locks the group row and locks it only to store them. A participant's confirmation reads their calendar while holding only their own request row, and locks the group afterwards. Its transaction stays open during that read, because the command framework runs a command in one transaction.
- **KakaoTalk.** A group join's picture rows are sent on KakaoTalk as the week's open times and the question in text, not the setup review's link to /app, because the answer is given in the chat.
- **Not done.** Revoking a finished participant's Calendar grant, which the review raised, is left out by the product owner's decision (2026-11-27).

## 8. Second review fixes (2026-11-29)

An independent review of section 7's fixes found the following.

- **A number names no group.** The host tools took the host's newest group when none was named, so "2번" answered to group A's options could book group B. Each group now has a ref, made like a request's (`groupRef`), shown in brackets in the options message and returned by `group_meeting_progress`. `close_group_meeting`, `more_group_options` and `choose_group_option` take it as `group`. Without it, the host's only group in the fitting state is used; with several, the tool answers `several_groups` with each group's ref and purpose and changes nothing. A booked group is reached only by its ref.
- **A reservation has an owner.** `group_meetings.choice_attempt` names the reservation being booked and `choice_started_at` when it began. A rejected write undoes only its own reservation. Another caller that finds the event absent undoes the reservation only once it is older than `CHOICE_IN_FLIGHT_MS` (six Google request timeouts), since absent proves nothing while the earlier insert may still land; until then it answers `booking_in_progress`. An event that exists is recorded as booked whoever wrote it and whatever state the reservation is in, including a group that had returned to `closed`. The group's own event is left out of the host's busy time, so such a group is not refused as `host_busy`.
- **A deleted event.** An event found with status cancelled is not a booked meeting. Google never accepts that event ID again, so `event_attempt` rises and the next event ID is the group's 32 hex digits with the attempt appended in base 32 (`groupEventId`); the choice is then booked again once.
- **Lock order.** A participant's step holds its own request and then waited for the group, while the last confirmation holds the group and closes the others' requests: a deadlock. Every participant step now locks the group first (`lockAnswering`), and the confirmation reads the calendar before taking any lock, then checks that the stated commitments are still the ones the list was built from. Identifying a draft still holds the draft before the group, so the close skips a draft that is locked; that draft's identify is refused when it sees the closed group, and the draft expires as any draft does. This supersedes section 7's note that the confirmation holds its own request row during the read.
- **No revised request from a group.** A reply by email or messenger to a closed participation (expired at the close, or withdrawn) no longer creates an ordinary one-to-one request with the group's terms; the sender gets the closed notice.
- **KakaoTalk open times.** The join's text lists every open range, one line for each run of days, and never shortens them to a total of hours, because the host confirms those times in words.
- **Left for later.** An unfinished web participation still holds its address against an account join; the account-join fingerprint can change as the clock passes a slot; a group whose done participants all expired stays `closed`. Two choices at once, which no test ran then, now run in `group-meetings-concurrency.test.ts` with the other races these fixes guard.

## 9. Found while closing the tasks (2026-11-29)

The suites written to tick tasks 2.1 to 4.4 ran two callers at once and found one mismatch with the specification. A person at Google's consent screen when the group filled or closed came back to the generic sign-in failure page, which offers a start without Google; a group has none, and the specification says a participant still in progress is told the meeting is closed. A group draft that cannot be identified now returns to the shared link (`?google=failed`), which shows the closed screen, or a try-again notice if the group is still open. `group-meetings-concurrency.test.ts` pins the redirect.

Task 6.1 stays open: #504 merged on the repository owner's word with no approval and the `Check` workflow disabled.

## Open questions

None. D11–D18 settled the questions of the earlier drafts.
