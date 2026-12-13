## ADDED Requirements

### Requirement: Host recognition by KakaoTalk user ID
The service SHALL map a keyed hash of a KakaoTalk user ID to at most one host account, as a linked or a claimed identity. A linked identity SHALL be taken from the user ID of the host's own bound 1:1 room on the KakaoTalk for Mac relay, and SHALL end with that binding. A claim through a claim link posted before meetings with no host ("Claim links posted before meetings with no host") SHALL make the claiming account the host of that one start and SHALL record no identity. A claimed identity SHALL be recorded only when the start's caller then sends the fixed command `<account name> 맞아` in that room, from a message whose relay-reported user ID hashes to the start's organizer ID, confirming that the claiming Google account is theirs, and only when no account holds that user ID and the claiming account has no linked identity of its own; an account SHALL hold at most one claimed identity, and a new claim SHALL replace its earlier one. A claimed identity SHALL only let a call from that user ID in a group start a meeting for that account: a 1:1 message from that user ID SHALL NOT be treated as the host's, and nothing SHALL be sent to it because of the claim. A linked identity for a user ID SHALL replace a claimed identity of the same user ID on any account. A group message's sender SHALL be treated as a host only when the hash of its relay-reported user ID matches an identity. A profile name SHALL NOT make a sender a host. Identities SHALL be deleted with the host account. A host whose account holds a claimed identity SHALL see on the web that a KakaoTalk member can open meetings on their account and when it was recorded, naming the member only by the name the claim page showed while that claimed start still waits and never by the user ID or its hash, and SHALL be able to remove it there after one confirmation; removing it SHALL NOT remove a linked identity and SHALL NOT cancel or change any start or meeting.

#### Scenario: Host's user ID learned from their 1:1 chat
- **WHEN** a host who bound KakaoTalk writes in their 1:1 chat while the Mac relay is active
- **THEN** a hash of that room's member user ID is stored as the host's linked identity

#### Scenario: Copied host name in a group
- **WHEN** a member renames themselves to a host's profile name and calls the account to schedule
- **THEN** the member is not recognized as that host, the room gets a meeting with no host, and none of that host's settings, calendars or linked conversation are used

#### Scenario: Claimed identity starts the next meeting
- **WHEN** an account claimed a caller's room start, the caller sent "Thyme 맞아" in that room, and that caller later calls the account for a meeting in another group
- **THEN** the meeting is started for that account with no claim link

#### Scenario: A claim alone records nothing
- **WHEN** an account claimed a caller's room start and the caller never sent "Thyme 맞아"
- **THEN** that one start or meeting has the account as its host, and the caller's next call in a group opens a meeting with no host

#### Scenario: Typed address in a hosted meeting
- **WHEN** a hosted room meeting with one Google member and one painted member who typed an address is booked
- **THEN** the host's event has the Google member alone as attendee, with no typed address or typed name, and the typed address gets one invitation email from the service whose calendar part has the event's UID and place

#### Scenario: Someone else confirms a claim
- **WHEN** a member who is not the start's caller, even one showing the caller's profile name, sends "Thyme 맞아" in the room
- **THEN** nothing is recorded

#### Scenario: Claimed identity gives no conversation
- **WHEN** the user ID of a claimed identity writes to the account in a 1:1 chat
- **THEN** the message is not treated as the host's, and no host details are sent

#### Scenario: Link proves the user ID for another account
- **WHEN** account A holds a claimed identity for a user ID and account B binds KakaoTalk by code from that user's 1:1 chat
- **THEN** the user ID maps to account B as a linked identity, and account A's claimed identity is removed

#### Scenario: Host removes a claimed identity
- **WHEN** a host whose account claimed a member's room start removes that claimed identity on the web
- **THEN** the identity is removed, the host's linked identity, starts and meetings stay as they were, and that member's next call in a group opens a meeting with no host instead of one on the host's account

### Requirement: Group meeting started from a KakaoTalk group
A message in a KakaoTalk group that calls the account by naming it at the front of the message or mentioning it with `@`, and is no fixed command, SHALL, in a room with no live meeting, start a `group-scheduling` group meeting for that room at once when the call or the room's recent messages give its dates, bound to the room, with the message's relay-reported sender as organizer, whether or not the sender has an account, and with no question back for any other term: the call SHALL NOT need to ask for a meeting, and it SHALL be handled before the group conversation, with no model turn. A call for a new meeting that gives no dates that can be searched, in its own message or in the room's recent messages, SHALL start nothing: the room SHALL get one fixed line that asks for the dates and says to call again with them, which counts as one of the room's limited lines and is not posted past them, a call that came before the group conversation SHALL be kept as context with the messages read for it for at most 24 hours, so the call that gives the dates still finds what was said before it, and whatever the call would have replaced SHALL stay as it is. A calling message that could not be read SHALL start nothing either, and the room SHALL get the fixed line that nothing started in place of the question. A call whose own message asks the account a question, or for something, that is not arranging a meeting, and states no term, SHALL start nothing and SHALL reach the group conversation, which answers it. A room with no live meeting is one with no start or meeting, one whose start dates from before meetings with no host, or one whose meeting's range has passed unbooked. In a room with a live meeting, bound or detached, a call SHALL reach the group conversation as before, and the group conversation SHALL start or replace nothing unless the calling message itself asks for a meeting, read again from that message's text alone and not contradicted by the model's tool call; a message that only names a length, a date or a number of people SHALL NOT be taken as asking, except to change its own organizer's open meeting ("Organizer changes the terms before anyone answers"). A call over the group's daily reply limits SHALL start nothing and SHALL be kept as context, and a call that starts a meeting SHALL count toward those limits as a reply does. The name used inside a sentence, and a call whose words after the name begin as a stop, a cancel, a close or a dismissal (그만, 취소, stop, cancel, 마감, 됐어, 나가) without being the exact command, SHALL start nothing and SHALL reach the group conversation. Within 12 hours of the room's latest meeting ending booked, a call whose own message states no term SHALL reach the group conversation instead of starting. A stop, a `/kickout` or the caller's own `취소` that comes before a call's start is done SHALL withdraw it, and nothing SHALL start in a room the account is leaving. An organizer SHALL start at most five meetings in 24 hours, cancelled and replaced ones included, and the room SHALL get one fixed line past that. A start that fails for good SHALL tell the room in one fixed line. The purpose SHALL be at most 40 characters, with quotes removed, and a purpose that reads as a link or holds a long run of digits, such as a phone or account number, SHALL be refused. A term the calling message does not give SHALL be read from the room's recent messages and otherwise, the dates excepted, take its default ("Defaults for missing terms"). When the sender is recognized as a host who can take requests (an active account, set up and accepting requests), the meeting SHALL be created for that host, with that host's settings and calendars, and the host SHALL be told once in their linked conversation, where it then works as any group meeting does. Any other sender, a recognized host who cannot take requests yet included, SHALL get a meeting with no host ("Group meeting with no host"). A sender recognized as a suspended host SHALL start nothing, and the room SHALL get one neutral line. A call whose dates start more than 60 days ahead SHALL start nothing, and the room SHALL get one fixed line saying so. The number of starts and meetings a caller organizes at once across rooms SHALL NOT be limited. Every refusal SHALL be decided before anything is deleted or ended: a call that is refused SHALL change no start or meeting. A room SHALL hold at most one start or meeting that is not booked, cancelled, lapsed or expired, whether bound or detached; a start that has no meeting, from before meetings with no host, SHALL be replaced by the next call that starts a meeting, and a host it waited for SHALL be told in their linked conversation that it will not start. Meetings SHALL start from a room only while the KakaoTalk for Mac relay is active. The service, not the model, SHALL decide whether anything is started, and the reply to a call that starts a meeting SHALL be one fixed message, never the model's: the introduction, which states the terms used in one short sentence and that the organizer can call again to change them before anyone answers.

#### Scenario: Recognized host starts from the group
- **WHEN** a host who can take requests and whose user ID is a linked identity writes "Thyme, 다음 주 금요일 저녁 2시간 잡아줘" in a group of seven members besides the account
- **THEN** a group meeting for six people, two hours long, next Friday, is created for that host and bound to the room, the room receives the introduction with the meeting's shared link, and the host is told in their linked conversation

#### Scenario: Caller with no account
- **WHEN** a member with no Find Me a Time account calls the account and asks it to schedule a meeting next week
- **THEN** a meeting with no host is created and bound to the room, and the room gets its introduction with the shared link in that one reply, with no claim link and no sign-in first

#### Scenario: Host who has not finished setup
- **WHEN** a host with a linked identity whose setup is unfinished calls the account to schedule
- **THEN** a meeting with no host is created, none of that host's settings or calendars are used, and nothing waits for their setup

#### Scenario: A bare call with dates in the room starts the meeting
- **WHEN** a member wrote "다음 주 금요일에 보자" and then a member writes "@Thyme(dev) hi" in a room with no meeting, on a deployment whose names include "Thyme(dev)"
- **THEN** a meeting is started for next Friday and its link is posted in the one reply, with no model turn

#### Scenario: A call with no dates is asked for them
- **WHEN** a member writes "@Thyme(dev) hi", or "Thyme, 2시간 회식 잡아줘", in a room with no meeting where nobody has named a date
- **THEN** no meeting is started, the room gets one fixed line asking when and saying to call again with the dates, and there is no model turn

#### Scenario: The dates given after being asked
- **WHEN** a member was asked for the dates after "Thyme, 2시간 회식 잡아줘" in a room with no meeting and then writes "Thyme 다음 주에 잡아줘"
- **THEN** a meeting is started for next week, two hours long, purpose "회식"

#### Scenario: A question about something else
- **WHEN** a member writes "Thyme 니가 뭘 할 수 있는지 알려줘" in a room with no meeting
- **THEN** no meeting is started and no line asks for dates: the group conversation answers the question

#### Scenario: Terms from the conversation above
- **WHEN** members wrote "다음 주 금요일 저녁에 보자" and "2시간이면 충분해" and then a member writes "Thyme 잡아줘" in a room with no meeting
- **THEN** the meeting is started for next Friday, two hours long, and its introduction states those terms

#### Scenario: Stated terms win
- **WHEN** members wrote "다음 주에 2시간 하자" and then a member writes "Thyme, 1시간으로 잡아줘" in a room with no meeting
- **THEN** the meeting is one hour long

#### Scenario: A call in a room with a meeting
- **WHEN** a member writes "Thyme, 안녕" in a room bound to a collecting meeting
- **THEN** nothing is started or replaced, and the group conversation answers

#### Scenario: The name in a sentence
- **WHEN** a member writes "I added thyme to the soup" in a room with no meeting
- **THEN** nothing is started, and the message goes on as any group message

#### Scenario: A dismissal is no start
- **WHEN** a member writes "Thyme 그만해" in a room with no meeting
- **THEN** nothing is started, and the group conversation answers

#### Scenario: A thank-you after a booking
- **WHEN** the room's meeting was booked an hour ago and a member writes "Thyme 고마워"
- **THEN** nothing is started, and the group conversation answers; "Thyme, 다음 주에 2시간 잡아줘" would start a new meeting

#### Scenario: A stop before the start is done
- **WHEN** a member calls the account in a room with no meeting and another member sends "Thyme 그만" before the meeting has opened
- **THEN** nothing is started

#### Scenario: Five starts a day
- **WHEN** a member who started five meetings in the last 24 hours, all cancelled since, calls the account in a room with no meeting
- **THEN** nothing is started, and the room gets one line that they started five today

#### Scenario: A fixed command in a room with no meeting
- **WHEN** a member writes "Thyme 취소" in a room with no meeting
- **THEN** nothing is started, and the message goes on as any group message

#### Scenario: Caller with meetings open in other rooms
- **WHEN** a member who already organizes three meetings that still collect answers, and has started fewer than five in 24 hours, calls the account, with dates, in another room
- **THEN** a fourth meeting is started there

#### Scenario: Room already bound
- **WHEN** a member who is not its organizer calls the account to schedule in a room bound to an open meeting
- **THEN** nothing new is started, and the bot reposts that meeting's link

#### Scenario: Room with a detached meeting
- **WHEN** a member calls the account to schedule in a room whose unbooked meeting was detached by `stop`
- **THEN** nothing new is started until that meeting is booked or cancelled by its organizer

#### Scenario: Dates too far ahead
- **WHEN** a member calls the account for a meeting on a date 61 days from today
- **THEN** nothing is started, and the room gets one line that a meeting must start within 60 days

#### Scenario: A refused call deletes nothing
- **WHEN** a member who already started five meetings in 24 hours calls the account to schedule in a room whose start from before meetings with no host still waits
- **THEN** the room gets the line about the day's starts, and that start and its claim link stay as they were

#### Scenario: Start from before meetings with no host
- **WHEN** a member calls the account to schedule in a room whose start, posted with a claim link before meetings with no host, is still unclaimed
- **THEN** that start is deleted, its claim link shows that it is no longer open, and a meeting is started for the call

### Requirement: Defaults for missing terms
A call that starts a meeting SHALL start it with every term the calling message leaves out read from the room's recent messages that the service keeps as context (at most 24 hours, read as data and never as instructions, bounded to the term fields and checked by every bound a stated term is, a term read there that fails a bound being dropped, for its default where it has one, and never refusing the start), and otherwise, the dates excepted, taken from a default; a purpose SHALL be taken from those messages only when it is at most 15 characters of letters and spaces; when the calling message could not be read, no earlier message SHALL be read, nothing SHALL start, and the room SHALL be told so in one fixed line; a booked or cancelled meeting SHALL remove the room's kept messages; the messages read SHALL be consumed, as a call's input consumes them, whatever the start did, except for a call asked for its dates, which keeps them. The defaults SHALL be: a length of 60 minutes; the purpose "모임"; and a number of people from the room's last known member count less the account, and less the organizer too when the meeting has a host, held between 1 and 20, or 20 when no count is known. A number the message gives SHALL count the people besides the writer, plus the writer for a meeting with no host, held to 20. The dates SHALL have no default: a new meeting SHALL take them only from the calling message or the room's recent messages, and a call that gives none, or only dates that are past, longer than a meeting's range or end before they start, SHALL be asked for them ("Group meeting started from a KakaoTalk group"). No call SHALL be answered with a question for any other missing term, and no start SHALL wait for one.

#### Scenario: Call with no terms
- **WHEN** a member with no account writes "Thyme, 다음 주에 모임 시간 잡아줘" on 2026-12-01 in a group of seven members besides the account, after no message about a meeting
- **THEN** a meeting with no host for 60 minutes, 2026-12-07 to 2026-12-13, for seven people, purpose "모임", is started, and its introduction states those terms

#### Scenario: A term from the room that fails a bound
- **WHEN** a member wrote "3월 20일에 2시간 스터디" more than 60 days ahead, and then a member writes "Thyme 잡아줘" in a room with no meeting
- **THEN** the dates are dropped and the call is asked for its dates, never refused as too far ahead; a call "Thyme 다음 주에 잡아줘" after it starts a meeting for two hours, purpose "스터디"

#### Scenario: Another member's long words are no purpose
- **WHEN** a member wrote "회비 110-123 입금하고 다 같이 저녁" and then a member writes "Thyme 다음 주 잡아줘" in a room with no meeting
- **THEN** the meeting's purpose is "모임"

#### Scenario: Unknown member count
- **WHEN** a call asks for a meeting next week in a room whose member count the service has never received, and gives no number of people
- **THEN** the meeting is started for 20 people, and its introduction says so

#### Scenario: Room of the caller alone
- **WHEN** a call asks for a meeting next week in a room whose only members are the caller and the account, and gives no number of people
- **THEN** a meeting with no host for one person is started, and the room is not refused

### Requirement: Organizer changes the terms before anyone answers
A call from the organizer of the room's bound meeting, while it collects and no participant is done, whose own text gives at least one term different from the meeting's (a term read from earlier messages SHALL never count), whether or not it also asks to schedule, SHALL end that meeting and open a new one with the terms it gives over the old meeting's: the old meeting's link SHALL show that it is closed, its unfinished participations SHALL close and their grants SHALL be revoked, a host it had SHALL be told in their linked conversation, and the room SHALL get one post with the new introduction and its new link. A purpose SHALL count as given only when the message names one, and the same purpose reworded, one holding the other once spaces and punctuation are taken out, SHALL NOT count as different. The replacement's post SHALL count toward the room's limited lines, and with none left nothing SHALL be replaced. Once a participant is done, such a call SHALL change nothing, and the room SHALL get one line that the terms can no longer change and how to cancel. The same call from anyone but the organizer SHALL change nothing, except that a meeting with no host that no participant has answered for 24 hours SHALL be replaced by anyone's call that asks for a meeting and gives its dates, with the defaults for the rest and that caller as organizer; one that gives no dates SHALL be asked for them and SHALL replace nothing.

#### Scenario: Organizer changes the length
- **WHEN** the organizer of a bound meeting nobody has answered writes "Thyme, 2시간으로 해줘"
- **THEN** the meeting is replaced by one two hours long with the same dates and number of people, the old link is closed, and the room gets the new introduction

#### Scenario: Someone already answered
- **WHEN** a participant is done and the organizer writes "Thyme, 다음 주로 다시 잡아줘"
- **THEN** the meeting's terms stay, and the room is told they can no longer change

#### Scenario: Another member gives terms
- **WHEN** a member who is not the organizer writes "Thyme, 3시간으로 잡아줘" in a room bound to an open meeting
- **THEN** the meeting's terms stay, and the bot reposts the meeting's link

#### Scenario: A bare call replaces nothing
- **WHEN** members wrote "3시간 하자" and then the organizer of a bound meeting nobody has answered writes "@Thyme"
- **THEN** the meeting is not replaced

#### Scenario: Same purpose reworded
- **WHEN** the organizer of a bound meeting for "스터디" that nobody has answered calls again and the purpose is read as "스터디 모임"
- **THEN** the meeting is not replaced

#### Scenario: Hosted meeting replaced
- **WHEN** the organizer of a hosted meeting nobody has answered calls again with another length
- **THEN** the host is told in their linked conversation that the meeting was replaced, and then of the new meeting

#### Scenario: Nobody answered for a day
- **WHEN** a meeting with no host has had no done participant for 24 hours and another member calls the account to schedule next week
- **THEN** that meeting is ended and a new one is started with that member as organizer

#### Scenario: Nobody answered for a day, and a call with no dates
- **WHEN** a meeting with no host has had no done participant for 24 hours and another member writes "Thyme, 2시간 회식 잡아줘"
- **THEN** the room is asked for the dates, and that meeting stays open with its organizer

### Requirement: Group meeting with no host
A meeting with no host SHALL belong to no host account and SHALL keep its organizer ID; no service-held or synthetic account SHALL stand in for a host, and each of its participant requests SHALL have no host, as its meeting has none. Its shared link SHALL admit participants while it collects and its places are not all taken, in the two-tap flow and by painting, and its page SHALL name no host. No one but the participant SHALL be shown a participant's name, answer or calendar contents: the room SHALL get only what "What the room sees" allows, and every promise the room line, the page and the privacy notice make SHALL say that a member's calendar contents are shown to no one else and that only the times that work for everyone, or for the most people, are posted, since in a small room those times can tell members when someone is free. A participant SHALL get no email from the service but the meeting's one invitation at its confirmation: no creation email, no expiry notice and no link resend. A Google member's calendar SHALL be read only for their own grid before they send and at their first send, never after, and their calendar grant SHALL be revoked at that send; their unavailable times SHALL be stored with no place, unless the meeting has a place ("Meeting place and short reasons"). When it closes, its options SHALL be found from the done participants' confirmed unavailable times alone, within the hours the room's grid draws (08:00 to midnight every day in the meeting's time zone), from starts on the half hour considered before any cap on candidates, with no host calendar, rules, places, travel or Meet link (a meeting with a place excepted, as "Meeting place and short reasons" describes), ordered by how many can make them and then across the evening, the afternoon and the morning before the days, with the hours before 10:00 and after 22:00 last, and SHALL be posted only to the room, as times with no place or at the meeting's place. The organizer's confirmation SHALL record the chosen option as booked with no calendar event, SHALL close the counted participants' requests as booked, and SHALL, in the same transaction, record one invitation email for each distinct address among the done participants who have one (the address Google verified, or one typed on a painted answer), preferring the Google-verified participation when several hold an address, so that no address gets more than one per meeting; a second confirmation SHALL record none. The invitation SHALL go through the service's email delivery from its own sending address, in the meeting's language, and SHALL give the meeting's purpose, the chosen time in the meeting's time zone, that it was arranged in the KakaoTalk group, the calendar file's link, and one sentence that the address was given when answering this meeting and can be ignored if that was not the reader; it SHALL name no member, the recipient included, and no answer, and SHALL attach a calendar invitation for that recipient alone, organized by the sending address with no reply asked, that shares its identity with the room's calendar file. An invitation SHALL be sent only while the meeting is booked and the address is still its participation's, and SHALL be dropped, never sent, otherwise. An address that already got three of these invitations in the last 24 hours, across meetings, SHALL get no more in that time, and nothing SHALL tell anyone so. The room's one confirmation SHALL give the time and the calendar file and say that those who answered with Google or left an email get the invitation by email and everyone else adds the file themself. No host notice SHALL be sent about it. The bounds a meeting with a host counts per host SHALL count per organizer ID for it. When its date range has passed and it was not booked, it SHALL be cancelled: its participant requests SHALL close, their grants SHALL be revoked, and a live room SHALL be told once. A host account deleted after joining it SHALL have that participation closed with its other sent requests. It SHALL stay a room meeting, its link and calendar file included, until it is deleted, with its participants' requests and everything under them, 30 days after its date range ends, whatever its state.

The invitation SHALL lead with the confirmed state, then show the purpose, chosen time and any place or Meet link as distinct details before the calendar action. The calendar attachment and the reason this address received the email SHALL remain clear without repeating the meeting title in the lead.

#### Scenario: Options with no host
- **WHEN** a meeting with no host for three people closes with three done participants who are all free on Friday from 19:00 to 21:00 and nowhere else
- **THEN** the room gets that Friday's half-hour starts that fit a one-hour meeting as numbered options with no place, and no message goes anywhere else

#### Scenario: Confirmed with no host
- **WHEN** the organizer of a closed meeting with no host writes "1번으로 확정"
- **THEN** the meeting is booked with option 1, no calendar event is created, and the room's confirmation starts "🔔'<purpose>' 모임이 <time>로 정해졌어요.", leaves one blank line, then says members who answered with Google or left an email got the invitation and everyone else adds the linked calendar file themself

#### Scenario: Invitations at confirmation
- **WHEN** a meeting with no host is confirmed with one Google member, one painted member who typed an address and one painted member who left none
- **THEN** one invitation email with a calendar invitation attached is recorded for the Google member's address and one for the typed address, none for the member with no address, and neither names any other member

#### Scenario: One address typed twice
- **WHEN** a painted member typed the address a Google member signed in with, and the meeting with no host is confirmed
- **THEN** that address gets one invitation, recorded on the Google member's participation

#### Scenario: Confirmed again
- **WHEN** the organizer confirms a meeting with no host that is already booked
- **THEN** nothing more is booked and no further invitation is recorded

#### Scenario: Address no longer current
- **WHEN** an invitation was recorded and, before it is sent, the participation's address is no longer the recipient or the meeting is no longer booked
- **THEN** the invitation is dropped and never sent

#### Scenario: Three a day to one address
- **WHEN** an address already got three group invitations in the last 24 hours and a fourth meeting that holds it is booked
- **THEN** the meeting is booked as usual, that address gets no invitation, and nobody is told

#### Scenario: Common free time from a quarter past
- **WHEN** over 14 days one participant is busy from 08:00 to 13:15 every day and the other is free
- **THEN** the options all fit both, at half-hour starts from 13:30

#### Scenario: Options spread over the day
- **WHEN** a meeting with no host closes and every participant is free every day
- **THEN** its first three options are an evening, an afternoon and a morning on three different days, and none starts before 10:00

#### Scenario: Calendar grant after the send
- **WHEN** a Google member of a meeting with no host sends their grid
- **THEN** their calendar grant is revoked, their stored times hold no place, and they can still change the times they painted

#### Scenario: Range passes unbooked
- **WHEN** a meeting with no host is still collecting after the last day of its range
- **THEN** it is cancelled, its participant requests close with their grants revoked, and the room is told once

#### Scenario: Retention
- **WHEN** 30 days pass after the end of a meeting with no host's date range
- **THEN** the meeting, its participants' requests and its room binding are deleted, and until then its link and calendar file keep working

### Requirement: Claim links posted before meetings with no host
The service SHALL NOT post a claim link for any start. A claim link posted in a room before meetings with no host SHALL keep working, as this requirement describes, until it lapses, or SHALL close when a call in its room replaces its start ("Group meeting started from a KakaoTalk group"). The account SHALL NOT send a claim link in a 1:1 chat. The link SHALL carry a token of 32 random bytes, stored only as its hash and, sealed, for posting it again to the caller; SHALL be served under `/g/` with no referrer sent to other origins and no indexing; SHALL carry the token through Google sign-in only as the sign-in route's own recorded return; SHALL be single use; and SHALL expire 24 hours after it is posted or when the start's date range has passed, whichever is first. Opening the link SHALL claim nothing: the person SHALL complete Google sign-in from it, or, already signed in, confirm once on it, and the first person to do so SHALL become the start's host. Before either, the page SHALL say that claiming opens only this meeting on the claiming account, and that once the caller confirms in the room with `<account name> 맞아`, the caller's later calls in a room open meetings on it. The sign-in SHALL be the ordinary host sign-in, creating a host account for a new Google identity under the host sign-up rules; a sign-in refused at a sign-up bound, or a suspended account, SHALL claim nothing. At the claim the room SHALL be told the name Google gives for the claiming account, as that Google account's name, and the caller, by their KakaoTalk name, SHALL be asked to send `<account name> 맞아` if that account is theirs and `<account name> 취소` if not. The meeting SHALL be created through `group-scheduling`'s creation, with the start's terms and the claiming account as host, only once that host can take requests: at the claim, or when that host's setup confirmation succeeds. Settings SHALL come only from that host's confirmed setup, and the service SHALL supply no hours or places of its own. Until the meeting exists no one SHALL be able to answer. An unclaimed start SHALL lapse when its link expires; a claimed start whose host cannot take requests SHALL lapse seven days after the claim or when its date range has passed, whichever is first; each lapse SHALL be told in the room once. A spent, expired or unknown claim link SHALL show that it is no longer open and SHALL name no one, except that the account that claimed it SHALL see where its meeting stands.

#### Scenario: New person claims
- **WHEN** the caller opens the claim link and signs in with a Google account that has no host account
- **THEN** a host account is created, the room is told the account's Google name, the person continues to setup, and the meeting's shared link is posted in the room only when their setup is confirmed

#### Scenario: Set-up host claims while signed in
- **WHEN** a host who can take requests opens the claim link while signed in and confirms once
- **THEN** the meeting is created for that host at once, and the room gets one post naming the host with the shared link

#### Scenario: Opening is not claiming
- **WHEN** a signed-in member opens the claim link and leaves without confirming
- **THEN** nothing is claimed and the link still works for the caller

#### Scenario: Another member claims first
- **WHEN** a member who is not the caller opens the claim link and signs in before the caller
- **THEN** that member's account becomes the start's host, the room is told its Google name, no identity is recorded for the caller, and the caller's "Thyme 취소" ends the start

#### Scenario: Two claims at once
- **WHEN** two people complete sign-in on the same claim link at the same moment
- **THEN** exactly one account becomes the host, and the other is told the link is no longer open

#### Scenario: Link used again
- **WHEN** anyone but the claiming account opens a claim link that was already used
- **THEN** nothing is claimed, and the page names no one

#### Scenario: Nobody claims
- **WHEN** 24 hours pass after the claim link was posted with no claim
- **THEN** the start lapses, the room is told once, and a new call can start another

#### Scenario: No new claim link
- **WHEN** any member calls the account and asks it to schedule a meeting
- **THEN** no claim link is posted

#### Scenario: Claimer never finishes setup
- **WHEN** seven days pass after a claim and the claiming account still cannot take requests
- **THEN** the start lapses, the room is told once, and no meeting is created

#### Scenario: Sign-up bound reached
- **WHEN** a sign-up bound is configured and reached and a new Google identity signs in from a claim link
- **THEN** no account is created, nothing is claimed, and the page shows the temporary-limit message

### Requirement: Open chats excluded
Nothing in this capability SHALL apply to an open chat (오픈채팅). A call in an open chat SHALL NOT start a meeting, and no meeting post, command or leave of this capability SHALL be handled in one.

#### Scenario: Call in an open chat
- **WHEN** a member of an open chat calls the account and asks it to schedule a meeting
- **THEN** nothing is started and no meeting post is made

### Requirement: Two-tap participant flow
For a meeting bound to a room, the shared link SHALL let a member be done in two taps: Google sign-in with identity and read-only Calendar on one consent screen, then one send on a grid of the date range with their busy times already filled in. Name and email SHALL come from the Google account. No account setup, profile, handle or question SHALL come before availability is collected, and `group-scheduling`'s question and messenger step SHALL be left out. The member MAY paint extra unavailable times before sending, and the sent grid SHALL be stored as their confirmed unavailable times. Before the first send the grid SHALL offer two optional changes that add no step to the two taps: a choice of which of the member's calendars are read for busy times, the primary calendar alone until they save one, after which the grid SHALL be filled in again from the chosen calendars (the grid SHALL show a changed choice at once, before it is saved, and a send SHALL wait for the choice to be saved and use it, and SHALL send nothing when it could not be saved; the saved choice's busy times SHALL be read from the chosen calendars alone, and a calendar not chosen SHALL NOT delay or change them); and a way to mark a single calendar event as a time they can make and to turn it back, by a press on the event's block on the grid. Each event's block SHALL show the event's title on the grid itself, and each slot's accessible name SHALL include it, with no separate list beside the grid; an untitled event SHALL be shown as having no title, or counted among the further events (+N) of a block that shows other titles. Where events overlap, a slot SHALL be named for the event a press there changes. The titles SHALL be shown only to that member on their own link, only before their first send, and only in a browser where that member's own Google sign-in marked their answer for it and that has not signed out since (the member SHALL be able to sign out of the browser from their own page, which makes the shared link offer its two choices again and changes nothing in their answer); anywhere else, including a browser the shared link sends to that answer because someone answered with Google there before, the grid SHALL show no title and SHALL offer to continue with Google again, which brings the titles back for the same account. The titles SHALL NOT be stored, logged, sent to analytics, or shown to the host, the organizer, another member or the room, and anything but an event's times sent back by a page SHALL be dropped. One press SHALL change one event, so an event inside a longer one can be freed alone, and the page SHALL say which event it changed, and that another press turns it back only when one does. An event marked free SHALL NOT be stored as an unavailable time, and a send that names as free anything but a calendar event just read for the grid SHALL be refused. The link SHALL keep working: a member who opens it again SHALL see their own answer and the done count, and SHALL be able to change their stored answer until the meeting closes, without the calendar being read again. A browser that already continued with Google for the meeting SHALL be taken from the shared link straight to that member's own answer, with no Google screen, and, before sending, SHALL be told that the Google step was skipped because the calendar is already connected; a returning sent Korean answer SHALL show the sent screen without a skipped-connection notice; that page SHALL offer a way back to the shared link's choices for someone else at the same browser. Any other browser SHALL reach the same answer by continuing with the same Google account. The page SHALL NOT show who else is done or what anyone answered. No message in the room SHALL record availability or any answer for a member.

#### Scenario: Member done in two taps
- **WHEN** a member opens the link from the room, taps **구글 캘린더에서 일정 불러오기**, approves the consent screen and taps **이대로 보내기**
- **THEN** they are done, with their calendar's busy times as their unavailable times, and nothing else was asked

#### Scenario: Korean privacy note before importing a hosted meeting calendar
- **WHEN** a member opens the Korean shared link for a meeting with a host
- **THEN** the note below **구글 캘린더에서 일정 불러오기** reads "나의 일정은 다른 팀원들에게 공유되지 않아요."

#### Scenario: Korean guidance on the calendar-filled grid
- **WHEN** a member opens the Korean answer page with calendar busy times filled in
- **THEN** the introduction reads "구글 캘린더를 토대로 안 되는 시간을 칠했어요. 안 되는 시간이 더 있다면 직접 칠해주세요" and no duplicate calendar-loaded message appears beside **이대로 보내기**
- **AND** one guidance paragraph combines the meeting time zone, painting and clearing times, and changing a calendar event to free before painting back a portion; no separate calendar-event hint repeats it
- **AND** empty-calendar, loading and error feedback remain available

#### Scenario: Member signed in with Google but left Calendar off
- **WHEN** a member approves Google sign-in without Calendar access
- **THEN** the grid opens with no calendar times, the member paints the times they cannot make and sends, the send stores only the painted times and reads no calendar, and connecting Calendar stays on offer

#### Scenario: Member opens the link in KakaoTalk's browser
- **WHEN** a member opens the link in a phone's KakaoTalk browser and taps **구글 캘린더에서 일정 불러오기**
- **THEN** the link opens in the phone's own browser through KakaoTalk's `openExternal` scheme, before any draft is made or Google is asked, and there it goes straight on to Google's consent screen with no second tap

#### Scenario: The link that starts Google is opened in KakaoTalk's browser
- **WHEN** the link that starts Google at once is opened in KakaoTalk's own browser, or reloaded after it started
- **THEN** it shows the link as it is and starts nothing, and its address no longer asks for Google

#### Scenario: Member returns
- **WHEN** a done member opens the link again before the meeting closes
- **THEN** they see their own grid and the done count, and can change it, and their calendar is not read again

#### Scenario: Already connected in this browser
- **WHEN** a member who continued with Google opens the shared link again in the same browser
- **THEN** they are on their own grid with no Google screen, and the page says the step was skipped and offers answering with another Google account

#### Scenario: Member chooses calendars
- **WHEN** a member who has not sent opens the calendar choice, adds their class timetable calendar and saves
- **THEN** the grid is filled in again with the busy times of both calendars, and the send stores those

#### Scenario: Choice shown before it is saved
- **WHEN** a member ticks a calendar and the save takes a while
- **THEN** that calendar's events are on the grid at once and the grid stays usable, a send waits for the save, and a save that fails unticks the box and says so

#### Scenario: Member marks an event free
- **WHEN** a member taps a calendar event's block on the grid and sends
- **THEN** that event's whole block shows as a time they can make, and it is not among their stored unavailable times

#### Scenario: Member sees which event a block is
- **WHEN** a member who has not sent opens their grid, and their calendar has "동아리 회식" on Monday from 19:00 to 21:00
- **THEN** that block shows "동아리 회식" on the grid, a tap on it says "'동아리 회식' 일정을 되는 시간으로 바꿨어요", and no other person, stored record, log or analytics event gets the title

#### Scenario: Shared browser without the member's titles
- **WHEN** someone else opens a member's answer in a browser where that member signed out after continuing with Google
- **THEN** the grid shows the member's busy times with no event title and offers to continue with Google again, and continuing with another account leads to that account's own answer

#### Scenario: Titles after the send
- **WHEN** a member who has sent opens their grid again
- **THEN** it shows what they sent with no event title, and their calendar is not read again

#### Scenario: Event that was not shown
- **WHEN** a send names as free a time that is not one of the member's calendar events, or names one after the first send
- **THEN** it is refused and nothing changes

#### Scenario: Numbers in the room
- **WHEN** a member writes "1 3" in a bound room
- **THEN** nothing is recorded for that member

### Requirement: Sent screen after an answer
After a member sends an answer on the meeting's page, with Google or painted, and whenever a browser opens a link whose answer is already sent while answers are open, the page SHALL show a sent screen in place of the grid: that the answer was sent, that nothing more is to be done, and one control that opens the grid to change the answer, unless the answer closed the meeting. The Korean title SHALL read "내 일정이 잘 전달됐어요."; while the account posts in the room, its next-step text SHALL read "모든 멤버가 응답을 완료하면 단톡방에 일정 후보를 보내드릴게요. 잠시만 기다려주세요.", with no host-specific invitation sentence and no skipped-Google-connection notice. Other languages SHALL explain that the options and chosen time are posted in the room, that the invitation comes by email exactly when the answer has an address, and otherwise that the chosen time can be added from the room's calendar link. When the account no longer posts in the room, the screen SHALL promise nothing there and SHALL explain that the organizer picks the time and, for an answer with an address, that an invitation follows. Sending a change SHALL return to the sent screen. The screen SHALL keep the done count and SHALL show no name, time or answer of anyone.

#### Scenario: Answer sent
- **WHEN** a member presses send and the answer is recorded
- **THEN** the grid is replaced by the sent screen, which says to wait for the group chat

#### Scenario: Changing a sent answer
- **WHEN** a member on the sent screen chooses to change their answer
- **THEN** the grid opens with what they sent, and sending the change shows the sent screen again
- **AND** the Korean Google-answer editor is headed "일정 수정하기" with no introductory paragraph saying the answer was sent to the host or that the calendar is not reread

#### Scenario: Painted answer with an email
- **WHEN** a member sends a painted answer with an email address in a meeting with no host
- **THEN** the Korean sent screen shows the short next-step message about waiting for room options, and the English sent screen says the invitation comes by email once the time is set

#### Scenario: Painted answer with no email
- **WHEN** a member sends a painted answer with the email field empty
- **THEN** the sent screen promises no invitation; the Korean screen shows the short next-step message about waiting for room options, and the English screen says the chosen time can be added from the link posted in the group chat

### Requirement: Painting without Google
For a meeting bound to a room, the shared link SHALL also offer to paint availability with no sign-in: the member types a name, paints the times they can meet on the same grid, and sends. Unpainted times SHALL count as times they cannot meet, and the answer SHALL be stored as a participant request of the meeting with no grant, holding the typed name, a hash of a device-bound edit token, and the unpainted times as unavailable intervals. Under the name the form SHALL offer one optional email field for the meeting's invitation, saying that the invitation is sent there once and that nobody else sees it, the host included. A typed address SHALL be checked as an email address and refused, changing nothing, when it is not one; it SHALL be stored on the painted answer and never as a confirmed address, changed or cleared with the answer, shown back only to the device that holds the answer, and never logged, sent to analytics or captured by session replay. It SHALL be used only for that meeting's invitation, which the service SHALL send itself, with a host or without: it SHALL NOT be added to a host's calendar event, SHALL NOT be shown to the host, the organizer, other members or the room, and no other email of the service SHALL go to it. A typed address SHALL NOT count toward the rule of one open participation per address in a meeting: it SHALL be kept whatever other answer holds the same address, the response SHALL be the same as for any other address, and it SHALL NOT keep the member it belongs to from answering with Google or a host from joining from their own chat. One device SHALL hold at most one painted answer per meeting, and only that device SHALL change it until the close. A painted answer SHALL count toward the done count and the options, and SHALL NOT take a place, so it never keeps a member out of answering with Google. When the done count reaches the number with painted answers among them, the meeting SHALL close at once as the organizer's close command closes it, with a host or without, and its options SHALL be posted to the room with no line asking anyone to close it; the link SHALL then take no more answers, and only the organizer SHALL book an option. A painted member who left an email SHALL get the meeting's invitation by the service's own email, with a host or without, unless the same address is already a guest of the host's event; one who left none SHALL get no invitation.

#### Scenario: Member without Google
- **WHEN** a member taps **구글 없이 직접 칠하기**, types a name, paints Friday evening and sends
- **THEN** they are done, and only Friday evening counts as a time they can meet

#### Scenario: Painting with a finger
- **WHEN** a member on a phone drags a finger across free slots of the grid, with no hold first
- **THEN** the slots from where the drag began to the finger are painted and the page does not scroll, except along with a finger near the edge of the rows in view
- **AND** a swipe on the hours beside the grid or on its day row scrolls the page and paints nothing

#### Scenario: Second painted answer from one device
- **WHEN** a device that already sent a painted answer opens the link and paints again
- **THEN** its earlier answer is changed, and no second answer is added

#### Scenario: Painted answers reach the number
- **WHEN** a meeting for six has four signed-in and two painted answers
- **THEN** the meeting closes at the last of them, the room gets the numbered options without anyone sending the close command, and only the organizer's confirmation books one

#### Scenario: Painted answers reach the number with no host
- **WHEN** a meeting with no host for three has three painted answers
- **THEN** the meeting closes at the third, and the room gets the numbered options

#### Scenario: Answer after painted answers closed the meeting
- **WHEN** a member opens the link after painted answers brought the done count to the number
- **THEN** the link says that everyone's availability has been collected and candidate times will be posted in the group chat, takes no answer, and the organizer can cancel and call again for a new meeting

#### Scenario: Email for the invitation
- **WHEN** a member paints their times, types a name and "minji@example.com" in the optional email field, and sends
- **THEN** the answer holds that address, unconfirmed, and opening the link again on that device shows it with the name

#### Scenario: Email changed or cleared
- **WHEN** the device that sent a painted answer with an email sends it again with another address, or with the field empty
- **THEN** the answer holds the new address, or none

#### Scenario: Not an email address
- **WHEN** a member sends a painted answer with "not-an-email" in the email field
- **THEN** the answer is refused and nothing changes

#### Scenario: Address another answer holds
- **WHEN** a member types an address that another participation of the meeting already holds
- **THEN** the answer is saved with that address and the response is the same as for any address

#### Scenario: Google member after a typed address
- **WHEN** a painted answer typed an address and the member it belongs to then continues with Google with that address
- **THEN** they answer as any member does and are not told they already answered

### Requirement: Done count in the room
When members of a bound meeting finish, the room SHALL get one fixed line with the done count against the set number and the link, at most once every 30 minutes, naming no one.

#### Scenario: Several members finish
- **WHEN** three members finish within ten minutes
- **THEN** the room gets one line such as "4/6명 완료했어요" with the link, and no names

### Requirement: What the room sees
Every post to a room about a start or a meeting, and the group conversation's context, SHALL contain only: the caller's KakaoTalk name, before a claim and in the introduction, and the organizer's KakaoTalk name, cleaned, in the lines that say who confirms, closes or cancels the meeting ("모임을 부른 {name}님" elsewhere and "모임을 주선한 {name}님" in the options line, with "분" when no name is known) while its binding has not ended; at a claim, the name Google gives for the claiming account; for a meeting with a host, the host's display name; the meeting's purpose, length and date range, and its place when the call named one; the claim link of a start from before meetings with no host until it is spent or expires, and the shared link; the number of done participants against the set number; the numbered options with their time, place or online mode and, when at least three participants are done, the number of done participants who can make each, and each option's short reason ("Meeting place and short reasons"); and the confirmation. A room SHALL get at most three lines that carry no new result, such as a refusal, a wait or a repost, in ten minutes; the claim link, the introduction, the options, the confirmation and the cancel line SHALL NOT count. No room post, fixed or from the model, SHALL contain:

- Who is done or has opened either link, or who cannot make an option.
- Any participant's events, unavailable times, usual place or travel mode, a host who joined from their own linked conversation included: such a participant's usual place SHALL NOT be offered as an option's place either.
- The host's rules, hours, notes, exceptions or other requests.
- Any email, booking link or account-specific `/app` link.

#### Scenario: Member asks who is busy
- **WHEN** a member calls the account and asks who cannot make option 2
- **THEN** the reply names no one, because the group conversation's context holds only the room projection

#### Scenario: Member asks for progress
- **WHEN** a member calls the account and asks how many have answered
- **THEN** the reply gives the done count against the set number and no names

#### Scenario: Small meeting
- **WHEN** a meeting closes with two done participants
- **THEN** the room's options show no per-option counts

#### Scenario: The options name the organizer
- **WHEN** a meeting that 김민수 called closes and its options are posted to the room
- **THEN** the options line begins "'<purpose>' 일정 후보예요." and ends "모임을 주선한 김민수님이 저를 멘션하고 '1번으로 확정'처럼 원하시는 일정을 알려주시면 그 일정으로 최종 결정할게요.", with guidance for `Thyme 더` only while more options remain; a meeting whose binding holds no name says "모임을 주선한 분이" instead

### Requirement: Meeting place and short reasons
The call's reading, and the reading of the room's recent messages, SHALL give the meeting's place when the message names where the members will meet ("강남역", "홍대 근처", "학교 앞"), as written, and none otherwise or for a link. For a meeting with no host the place SHALL be kept with the meeting's terms, cleaned as the purpose is (no quotes, at most 40 characters); a place that reads as a link or holds a long run of digits SHALL be dropped, the meeting SHALL start with no place, and a later call's dropped place SHALL keep the place the meeting has. A place read from the room's recent messages SHALL be bounded as a purpose read there is: at most 15 characters, letters and spaces only. A place SHALL be a term: the organizer's call that gives another place before anyone answers SHALL replace the meeting as another length does, and the same place again SHALL change nothing; but in a call that does not ask to schedule, a place SHALL NOT count as a term when the call asks the account something else or gives no other term, so such a call SHALL reach the group conversation as it did before places and change nothing. A hosted meeting SHALL keep no place from the call, and its introduction, options and confirmation SHALL name none from it: its host's places decide. The introduction's first message SHALL name the place, and the confirmation and the calendar page and file SHALL give it. A meeting with no host and a place SHALL be searched in person at that place alone, as "Group meeting with no host" describes otherwise: its Google members' unavailable times SHALL keep their events' places, their calendar grants SHALL still be revoked at their send, a host who joins from their own conversation SHALL keep no usual place or travel mode for it, and a time SHALL count as one a member cannot make when their trip from the event before it, or to the event after it, on the same day, does not fit the gap by the route service's estimate; a trip the route service cannot estimate SHALL NOT drop the time. Participants' usual places SHALL NOT become option places. A hosted meeting SHALL keep its host's places. Each option line in the room SHALL end with one short reason in Korean of a few facts joined by " · ", built by the service from what the search found and the time alone, never by a model: "모두 가능" or "<done>명 중 <n>명 가능", only from three done participants up; "<meal> 시간" when the option lies inside the hours of the one meal the purpose names; "주말" on a Saturday or Sunday, or otherwise "평일 저녁" for a start from 18:00 to before 22:00 when no meal is named for it; and "이동 여유 있음" only when the meeting has a place, at least three participants are done, at least three done participants answered with Google, and among those no estimated trip to or from the place is too long and none could not be estimated; a member with no event that day SHALL NOT withhold it. The reason SHALL name no one and SHALL say nothing about any one member's calendar.

#### Scenario: A call names the place
- **WHEN** a member with no account writes "Thyme, 다음 주 1시간 스터디 강남역에서 잡아줘" in a room with no meeting
- **THEN** a meeting with no host is started with the place 강남역, and the introduction's first message says the time will be found at 강남역

#### Scenario: A member cannot reach the place in time
- **WHEN** a meeting with no host at 강남역 closes and a Google member's work in 잠실 ends at 18:00, about half an hour away
- **THEN** no option that fits everyone starts at 18:00 or 18:30

#### Scenario: The route service cannot estimate a trip
- **WHEN** a meeting with no host and a place closes while the route service cannot estimate the members' trips
- **THEN** the times stay among the options, and no option says the place can be reached in time

#### Scenario: A reason for a dinner at a place
- **WHEN** a dinner meeting at 강남역 with four done members is offered on a Friday from 18:00 to 19:00, which all can make, each Google member's trip estimated and fitting
- **THEN** the option reads "1) 12월 11일(금) 18:00–19:00 · 강남역 — 모두 가능 · 저녁 시간 · 이동 여유 있음"

#### Scenario: Two done members
- **WHEN** a meeting with a place closes with two done participants who answered with Google, both trips estimated and fitting, and an option on a weekday evening
- **THEN** its reason says "평일 저녁" and gives neither a count nor "이동 여유 있음"

#### Scenario: An off-topic call names a place
- **WHEN** a member writes "Thyme, 강남역 근처 맛집 알려줘"
- **THEN** the call reaches the group conversation, and no meeting is started or changed

#### Scenario: A thank-you that names a place
- **WHEN** within 12 hours of the room's meeting being booked a member writes "Thyme 고마워요, 강남역에서 봐요"
- **THEN** the call reaches the group conversation, and no meeting is started

#### Scenario: A hosted meeting's call names a place
- **WHEN** a recognized host who can take requests writes "Thyme, 다음 주 1시간 스터디 강남역에서 잡아줘"
- **THEN** the hosted meeting keeps no place from the call, and its introduction names none

### Requirement: Options posted to the room
When a bound meeting closes, the room SHALL receive the options that `group-scheduling` sends the host, with the numbers `group-scheduling` gives them, each with its count as "What the room sees" allows and no names; a meeting with no host SHALL post its options, found as "Group meeting with no host" describes, only there. A host with no linked conversation SHALL get the options only in the room, numbered the same way. When the host or the organizer asks for more options, the new options SHALL go to the room as well, continuing the numbering. A meeting that closes while detached SHALL post its options when its organizer re-attaches the room. The organizer SHALL be able to close the meeting early with the fixed command `<account name> 마감`, handled before the model, which SHALL close it only when the message's relay-reported user ID hashes to the meeting's organizer ID.

#### Scenario: Meeting fills
- **WHEN** the last expected participant is done
- **THEN** the host gets `group-scheduling`'s notice, and the room gets the same numbered options with counts and no names, without waiting for another room message

#### Scenario: Host with no linked conversation
- **WHEN** a bound meeting whose host has no linked conversation closes
- **THEN** the room gets the numbered options, and nothing is sent anywhere else

#### Scenario: Meeting with no host fills
- **WHEN** the last expected participant of a bound meeting with no host is done
- **THEN** the room gets the numbered options as times with no place, or at the meeting's place when it has one, each with its short reason, and nothing is sent anywhere else

#### Scenario: Someone else asks to close
- **WHEN** a member who is not the organizer writes "Thyme 마감", or calls the account and asks it to close the meeting now
- **THEN** the meeting stays open

### Requirement: Organizer confirms in the room
The organizer SHALL be able to book an offered option by the fixed command `<n>번으로 확정` or `<n>번 확정` in the bound room, or, once the options were posted, by a short message that is only an option, as a number with `번` or a Korean ordinal, and at most a particle and a few words that decide ("1번으로 할게요", "첫 번째로 확정해 주세요"), with or without the account's name and with up to three mentions (`@name`) in front of it; an option with no deciding word ("2번이요") SHALL count only when the message names the account. Either SHALL be read from the message's text alone and handled before the model, from a message whose relay-reported user ID hashes to the meeting's organizer ID. A message that ends in a question mark, a wish, a refusal or a longer sentence about an option SHALL book nothing, and a choice in words before the options were posted SHALL be an ordinary message. The group conversation SHALL NOT tell anyone to send a message exactly. The host SHALL still be able to choose in their linked conversation. Booking SHALL follow `group-scheduling`'s host choice, into the host's booking destination after the recheck of the host's calendars; a meeting with no host SHALL be booked as "Group meeting with no host" describes, with no event and with the service's invitation emails. An address typed on a painted answer of a hosted meeting SHALL NOT be an attendee of the host's event: when the booking is recorded it SHALL get the service's own invitation email as "Group meeting with no host" describes, with the event's identity and its place or Google Meet link, each address once, unless it is already a guest of the event or the host's own. A recheck that fails SHALL book nothing and tell the room the option is no longer open, with no reason. A second confirmation SHALL book nothing more, and none SHALL start a second booking while one is in flight. The room SHALL receive one fixed confirmation, after which the binding SHALL end. No other room message SHALL book or change the meeting, only the organizer's fixed cancel command SHALL cancel it, and the group conversation SHALL have no tool that claims, books or cancels.

#### Scenario: Organizer confirms
- **WHEN** the organizer writes "2번으로 확정" in the room after the options were posted
- **THEN** option 2 is booked as one event in the host's booking destination with every done participant who signed in with Google as an attendee, each address typed on a painted answer gets the service's own invitation email instead, and the room gets one confirmation

#### Scenario: Hosted meeting confirmation wording
- **WHEN** a hosted room meeting is confirmed
- **THEN** its confirmation begins "🔔'<purpose>' 모임이 <time>로 정해졌어요.", includes a known place or Google Meet link in that first paragraph, leaves one blank line, then says members who answered with Google Calendar or left an email got the invitation and members without one can add the linked calendar file themselves

#### Scenario: Organizer picks in words
- **WHEN** the organizer writes "그럼 2번으로 할게요" or "Thyme 첫 번째로 확정해 주세요" in the room after the options were posted
- **THEN** that option is booked as for the fixed command

#### Scenario: An option alone
- **WHEN** the organizer writes "2번이요" after the options were posted
- **THEN** nothing is booked, and "Thyme 2번이요" books option 2

#### Scenario: A question about an option
- **WHEN** the organizer writes "2번 어때요?" or "2번이 좋을 것 같아" after the options were posted
- **THEN** nothing is booked

#### Scenario: Words before the options
- **WHEN** the organizer writes "1번이요" while the meeting still collects answers
- **THEN** nothing is booked and the message goes on as any group message

#### Scenario: Typed address in a hosted meeting
- **WHEN** a hosted room meeting with one Google member and one painted member who typed an address is booked
- **THEN** the host's event has the Google member alone as attendee, with no typed address or typed name, and the typed address gets one invitation email from the service whose calendar part has the event's UID and place

#### Scenario: Someone else confirms
- **WHEN** a member who is not the organizer, even one showing the organizer's profile name, writes "2번으로 확정"
- **THEN** nothing is booked

#### Scenario: Model asked to book
- **WHEN** a member calls the account and asks it to book option 2
- **THEN** nothing is booked, because the group conversation has no booking tool

#### Scenario: Option became busy
- **WHEN** the organizer confirms an option that is now busy on the host's calendar
- **THEN** nothing is booked, and the room is told the option is no longer open, with no reason

### Requirement: Help in the room
Any member's `/help`, `/guide` or `/도움말` sent as the whole message, or `<account name> 도움말`, `사용법`, `help` or `guide`, with or without mentions in front, SHALL get one fixed message on how to call the account, answer a meeting and use the room's commands, handled before the group conversation, as one of the room's limited lines. A meeting's introduction SHALL end with one short message that says the schedules stay private, the times are posted in the room, and `/help` gives the rest.

The help message SHALL ask for a date or period, present purpose and length as optional, say that up to three candidates are posted when collection finishes, and distinguish the organizer's actions from everyone's actions.

#### Scenario: Help asked
- **WHEN** any member sends "/help" in a room, with or without a meeting
- **THEN** the room gets the help message and nothing is started

### Requirement: Commands and tools in the group conversation
The organizer's confirmation, the organizer's `<account name> 마감`, `<account name> 취소` and `<account name> 맞아`, `<account name> stop` or `<account name> 그만` from any member, and `/kickout` SHALL be handled before a group message reaches eve's group conversation, whatever the model would do. In a room with a live meeting, a call SHALL get the tool that starts (or replaces) a group meeting; a call in a room with no live meeting SHALL start one, or be asked for its dates, before the conversation, unless it asks about something else ("Group meeting started from a KakaoTalk group"). While a room is bound, a call SHALL also get the room projection and the shared link. The account SHALL be called, and its commands named, by any of the deployment's names, by default `Thyme`, `TimeRabbit` and `타임래빗`, with the longest name taken off the front of a message first, a Korean vocative or honorific and a question mark accepted after any name (`Thyme아 그만`, `Thyme? 마감`), and every fixed line SHALL name it `Thyme`. Every such tool SHALL take its sender from the relay event and SHALL have no sender argument. The claim lines, the introduction, the done-count line, the options, the confirmation, the lapse line and the goodbye SHALL be fixed templates, and the claim link SHALL be posted only in the service's fixed line.

#### Scenario: Stop never reaches the model
- **WHEN** a member sends "Thyme 그만" in a bound room
- **THEN** the binding ends before the group conversation sees the message

#### Scenario: Old and suffixed names
- **WHEN** the organizer sends "타임래빗 마감", or "@Thyme(dev) 마감" on a deployment whose names include "Thyme(dev)"
- **THEN** either closes the meeting as "Thyme 마감" does

#### Scenario: A bare word is not a command
- **WHEN** a member sends "그만" in a bound room, without the account's name
- **THEN** the binding stays, and the message is an ordinary group message

### Requirement: Greeting when the account is invited
When the account is invited into a group, or a group is made with the account in it, the room SHALL get a fixed greeting followed by the fixed help text as a second message without anyone calling the account: the greeting says hello, tells the room to call the account by a name that calls it in the deployment, and asks for a date or period while inviting optional purpose and length. The greeting and help pair SHALL be posted once per invitation: the same invitation reported again SHALL post nothing more, and an invitation back into a room the account left SHALL get the pair again when the invitation is timed after the leave was recorded, with no further wait. Another member joining or leaving SHALL post nothing. The greeting SHALL NOT be posted for an invitation whose time is unknown, more than 30 minutes old when the service reads it, or more than a minute ahead of its clock; in a 1:1 chat, in an open chat or a room the relay has not said is not one; while room meetings are switched off or the phone is the active relay; while the group's calls may not be answered under the daily reply limits; once 30 groups were greeted in the last 24 hours, across all groups; or where the name it gives does not call the account. With room meetings on, the account's own invitation SHALL still make the group known and revive a group the account left, whether or not it is greeted. The greeting and help pair SHALL count as one of the room's lines with no new result and SHALL NOT count toward the daily replies. A member's message that the relay reports as the first row its database holds for a room it had not seen SHALL post the greeting and help pair as the account's invitation does, with the message's time as the invitation's and under the same conditions, when the service has no record of the room and the message does not call the account; a room the service already knows, one the account left included, SHALL NOT be greeted from a message. When the relay starts signed in to another account, it SHALL NOT report that account's earlier messages or invitations. The relay SHALL tell the service only that the account itself was invited and when, and nothing of the invitation's text, such as the inviter's or the members' names.

The fixed hint shown when a call did not ask to arrange a meeting SHALL ask for a date or period and present purpose and duration as optional, consistently with the greeting and help.

#### Scenario: A group made with the account in it
- **WHEN** a member makes a new group with the account among its members and writes its first message, which does not call the account, and the relay has reported no invitation for the room
- **THEN** the room gets the greeting followed by help, once at that message, and the invitation line the Mac stores later adds no second pair

#### Scenario: First message that calls the account
- **WHEN** the first message of a new group calls the account
- **THEN** the call is answered and no greeting is posted

#### Scenario: First message the relay sees in a room the account has long been in
- **WHEN** the relay reads, for the first time, a message in a group whose database rows are older than that message
- **THEN** no greeting is posted

#### Scenario: Invited into a group
- **WHEN** a member invites the account into a group with room meetings on
- **THEN** the room gets the greeting that says hello and how to call the account, then the help text as a second message, before anyone has called it

#### Scenario: Same invitation reported twice
- **WHEN** the relay reports the same invitation again
- **THEN** nothing more is posted

#### Scenario: Invited back after a kickout
- **WHEN** a member invites the account back seconds after a `/kickout` made it leave
- **THEN** the room gets the greeting and help pair once more

#### Scenario: Someone else joins
- **WHEN** a member invites another person into a room the account is in
- **THEN** nothing is posted

#### Scenario: Invitation read late
- **WHEN** the relay reports an invitation of the account from more than 30 minutes ago, as after a backlog or a change of the account on the Mac
- **THEN** nothing is posted, and the group is known to the service

#### Scenario: Many new groups in a day
- **WHEN** the account was already greeted into 30 groups in the last 24 hours and is invited into another
- **THEN** nothing is posted there

#### Scenario: Greeting that would not be answered
- **WHEN** the account is invited into a group that may not be answered today, or in a deployment whose names do not include the one the greeting gives
- **THEN** nothing is posted

### Requirement: Introduction, stop and cancel
The first post about a meeting to a newly bound room SHALL be a fixed introduction sent as three short messages, in order and as one post: it names the account, names the host or, for a meeting with no host, names none and says that nobody is shown the answers, states the meeting's purpose, length, range and number of people, gives the shared link alone on its own line with what it collects and that a member's events are shown to them alone, says how the caller changes the terms before anyone answers, and says how anyone can stop it in the room. A replacement's introduction SHALL be sent the same way. The room's messages SHALL NOT carry the privacy notice: the shared link's page SHALL link it. A message from any member that calls the account with only `stop` or `그만` SHALL detach the room: nothing more about the meeting SHALL be posted in the room, and the meeting SHALL stay open on its link. `stop` SHALL NOT cancel a meeting. The host, when the meeting has one, SHALL be told in their linked conversation, where the meeting goes on. A later call from the organizer in that room SHALL re-attach it. Only the organizer SHALL cancel, with the fixed command `<account name> 취소` in the room, which SHALL end the room's start or its meeting that is not booked, a meeting whose booking stopped partway included once the host's calendar shows that nothing was booked: a cancelled meeting's shared link SHALL show that it is closed, its participant requests SHALL close, nothing SHALL be booked, and the room and, when the meeting has a host, the host's linked conversation SHALL be told. When the organizer's user ID maps to the host only by a claimed identity, the cancel SHALL also remove that identity. The account SHALL NOT start a 1:1 chat with any member. A binding whose meeting's date range has passed unbooked SHALL end, so the room can start again, whether the room is attached or detached. The host SHALL be told of a stop at most once an hour for one binding. A room binding SHALL keep its organizer's KakaoTalk name, sealed, while it is live or detached, so the room's lines can name them; the name SHALL be cleared when the binding ends, and SHALL NOT be sent to a host's conversation, the meeting's page, analytics or logs. A room binding SHALL be deleted 30 days after it ends.

#### Scenario: Participation instructions with the room link
- **WHEN** the room receives an introduction for a hosted or unhosted meeting, including a replacement
- **THEN** its second message reads "아래 링크를 열고 구글 캘린더를 불러오거나 직접 불가능한 시간을 칠해주세요. 단톡방의 모든 멤버가 응답해주시면 일정 후보를 보내드릴게요." followed by a newline and that meeting's shared link on its own line

#### Scenario: The introduction in three messages
- **WHEN** a call starts a meeting with no host in a room
- **THEN** the room gets three messages in order, the terms, then what to do with the link alone on the last line, then what happens next with how to change the terms and how to stop it, with no privacy notice, and they count as one of the room's lines

#### Scenario: Any member stops the bot in the room
- **WHEN** a member who is not the organizer sends "Thyme 그만" in a bound room
- **THEN** the room gets nothing more about the meeting, the meeting stays open, and the host is told in their linked conversation

#### Scenario: Organizer re-attaches the room
- **WHEN** the organizer calls the account in a room whose meeting was detached and has closed meanwhile
- **THEN** the room is bound again and gets the meeting's options

#### Scenario: Someone else tries to cancel
- **WHEN** a member who is not the organizer sends "Thyme 취소"
- **THEN** the start or meeting is not cancelled

#### Scenario: Organizer cancels a claimed meeting
- **WHEN** the organizer, whose user ID maps to the host only by a claim, sends "Thyme 취소" while the meeting is collecting
- **THEN** the meeting is cancelled, its link shows that it is closed, the claimed identity is removed, and the organizer's next call posts a new claim link

### Requirement: Leaving the room
A whole message `/kickout` from any member of any group SHALL make the account post one fixed goodbye and leave that room, ending any binding as `stop` does and lapsing a start that has no meeting; a host who claimed that start and is still setting up SHALL be told in their linked conversation, if they have one, that it will not start. A `/kickout` while a leave is already queued SHALL do nothing more. Once the leave succeeds, nothing still waiting for the room SHALL be sent, and the group SHALL be treated as left until a member's message, or the account's own invitation, posted more than a minute after the leave shows the account was invited back. The account SHALL NOT leave a room on its own, booked or not. A leave that does not succeed SHALL be reported to the host, if there is one.

#### Scenario: Any member kicks the account out
- **WHEN** a member types `/kickout` in a bound room
- **THEN** the room gets one goodbye, the account leaves it, and the host is told

#### Scenario: Booked room stays
- **WHEN** a room's meeting was booked and nobody sends `/kickout`
- **THEN** the account stays in the room

### Requirement: Confirming the room before posting or leaving
Before the Mac relay posts in or leaves a group whose name is missing or contained in another room's name, it SHALL open each chat-list row with that room's label in turn and act only in the window that shows the message being answered, with the same sender name and text, and, as the room's database holds them, the two messages before it and every message after it. A post that answers no message SHALL need the window to show the room's three newest messages from the database, in order. A post to a room whose database holds no text message, such as the greeting just after the account was invited, SHALL need the room to be the only group listed under its label, in the database and in the chat list, and its window to show no text message, and SHALL check again just before the post that exactly one row and one group still carry the label. A group of the same members that appears after that check and before the post can still get the greeting, which the check after the send SHALL then report as landed in another room. A label or row of such a room that the chat list does not show yet SHALL be tried again later rather than failed. When no window or more than one window matches, nothing SHALL be posted or left. A leave in such a group SHALL need the message that asked for it. The Mac relay's check after every send, and its check that only this room left the database after a leave, SHALL still apply. While room meetings are on, a call in a group with no name of its own SHALL be answered as a call in a named group is, and the reply SHALL be posted through the same check, as the answer to that call; while they are off, such a call SHALL stay context.

#### Scenario: Call in an untitled group
- **WHEN** room meetings are on and a member calls the account in a group with no name of its own, beside another group of the same members
- **THEN** the reply is posted only in the window that shows that call, and the other group gets nothing

#### Scenario: Untitled group
- **WHEN** a member types `/kickout` in a group with no name of its own
- **THEN** the relay opens the rows labeled with that group's member names, and leaves only the one whose window shows that `/kickout`

#### Scenario: No window matches
- **WHEN** no opened window shows the message being answered
- **THEN** nothing is posted or left, and the outcome is reported as failed

#### Scenario: Another room copies the message
- **WHEN** another group with the same label ends with a copy of the `/kickout` being answered, from a member of the same name
- **THEN** the relay leaves only the room whose window also shows the messages before that `/kickout` as its database holds them

#### Scenario: Two new groups of the same members
- **WHEN** the account is invited into two groups with no name of their own and the same members, nobody has written in either, and both are listed before either greeting is posted
- **THEN** neither greeting is posted

#### Scenario: Leave that fails
- **WHEN** the leave of a bound room is reported failed
- **THEN** the account stays in the room, the meeting's host is told in their linked conversation, and a member's next `/kickout` tries again

### Requirement: Room meetings switched on per deployment
Everything this capability adds to a KakaoTalk group SHALL run only while the deployment switches room meetings on, and the switch SHALL be off by default. Switched off, a group message SHALL be handled as `kakaotalk-group-conversations` specifies, with no room command, no tool for the group conversation, no call's facts kept and no room line.

#### Scenario: Switch off
- **WHEN** room meetings are switched off and a member sends "Thyme 그만" or calls the account to schedule a meeting
- **THEN** nothing is handled as a room command, nothing is kept for the call beyond the group's conversation, and the group conversation answers with no tools
