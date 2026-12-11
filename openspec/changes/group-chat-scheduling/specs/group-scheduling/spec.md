## MODIFIED Requirements

### Requirement: Group link created in the host's chat
A set-up host SHALL be able to create a group meeting in words, only from their linked messenger conversation, by giving the purpose, length, date range and the number of people. Whether the meeting is online or in person, and where, SHALL NOT be asked at creation. Thyme SHALL ask once for any of these terms that is missing, and SHALL then send one shared link. A turn from any other interface SHALL create nothing and say that group meetings start in the linked messenger. A group meeting SHALL also be created from a KakaoTalk group, as `group-chat-scheduling` specifies, with the terms given in the room or their defaults: for the caller's recognized host who can take requests, for the account that claimed a room's start posted before meetings with no host once that host can take requests, or otherwise with no host. The group's terms SHALL NOT change after the link is sent; a room's organizer changes them before anyone answers only by replacing the meeting with a new one and a new link.

#### Scenario: Host creates a group link
- **WHEN** a linked host writes "다음 주에 4명이랑 1시간 킥오프 잡아줘"
- **THEN** a group meeting for four people with those terms and no mode or place is created, and Thyme sends its shared link

#### Scenario: Missing date range
- **WHEN** the host gives purpose, length and number but no dates
- **THEN** Thyme asks for the date range and creates nothing until it is given

#### Scenario: Web turn
- **WHEN** a host asks for a group meeting in `/app`
- **THEN** nothing is created and the reply says group meetings start in the linked messenger

#### Scenario: Meeting started from a KakaoTalk group
- **WHEN** a member of a KakaoTalk group who is not a recognized host calls the account for a meeting
- **THEN** a group meeting with no host and the room's terms is created, and its shared link is posted in the room in that one reply

#### Scenario: Recognized host starts from a KakaoTalk group
- **WHEN** a member whose KakaoTalk user ID is a ready host's linked identity calls the account for a meeting in a group
- **THEN** a group meeting with the room's terms is created for that host, its shared link is posted in the room, and the host is told in their linked conversation

### Requirement: Shared link admits participants until full
Opening an open group link SHALL start that person's own participant request in the group, holding the group's terms, and SHALL continue a returning person's own request. The group SHALL count only participants who are done and whose request is still open or booked: one who withdraws, or whose request expires or is cancelled, SHALL give up their place, SHALL be in no option and SHALL get no invitation. An address SHALL hold at most one open participation in a group: the same Google account joining again SHALL be returned to the shared link and told it has already joined, and SHALL take no second place. When the count reaches the set number, or the host closes the group, the link SHALL show that the meeting is closed and SHALL start nothing; a participant still in progress SHALL be told the meeting is full and SHALL NOT be counted. The link SHALL have no expiry of its own and SHALL stay open until it is full or the host closes it, and its participant requests SHALL NOT expire while it is open. For a meeting started from a KakaoTalk group (`group-chat-scheduling`), a participant who paints their times without Google SHALL be a participant request with no grant and no email, one per device instead of one per address; SHALL count as done and be in the options; and SHALL take no place, so it never keeps a participant who signs in with Google out; the group SHALL close once its done count, painted answers included, reaches the set number. When the organizer cancels such a meeting from its room, or replaces it with new terms, the link SHALL show that the meeting is closed and SHALL start nothing, its participant requests SHALL close, and no options SHALL be found. A meeting with no host SHALL admit participants while it collects and is not full, with no host standing to check, and its participant requests SHALL belong to no host account.

#### Scenario: Last place filled
- **WHEN** the fourth of four participants finishes
- **THEN** the group closes and the next person to open the link sees that it is closed

#### Scenario: Someone opens and leaves
- **WHEN** a person opens the link and never finishes
- **THEN** they take no place and the group can still fill

#### Scenario: Same account in another tab
- **WHEN** a done participant opens the link in another tab and continues with the same Google account
- **THEN** no second participation is made, and the link says the account has already joined

#### Scenario: Done participant withdraws
- **WHEN** one of two done participants withdraws before the host closes the group
- **THEN** the host's progress shows one done, the options are found without them and the booked event does not invite them

#### Scenario: Group still open after weeks
- **WHEN** two of four participants are done, ten days pass and the host has not closed the group
- **THEN** the link is still open and the two done participants' requests have not expired

#### Scenario: Painted answers count toward filling the group
- **WHEN** a meeting started from a KakaoTalk group for four people has two signed-in and two painted done participants
- **THEN** the group closes at the fourth, the link starts nothing more, and all four are in the options

#### Scenario: Painted answers never keep a signed-in participant out
- **WHEN** a meeting started from a KakaoTalk group for four people has one signed-in and two painted done participants, and a fourth person continues with Google
- **THEN** that person is admitted, and their send closes the group

#### Scenario: Room meeting cancelled
- **WHEN** the organizer cancels a collecting meeting from its room
- **THEN** the next person to open the link sees that it is closed, and no options are sent

### Requirement: Host follows the group's progress
A group's participant requests SHALL NOT appear as requests of their own in the host's request lists, counts, dashboard or notices. Until the group closes, the service SHALL send the host nothing about it, except that a host whose meeting is created from a KakaoTalk group SHALL be told once, at its creation, in their linked conversation, with the shared link. The host SHALL be able to ask in the linked conversation how the group is going, and SHALL be told the number of done participants against the set number and the names of the done participants, a participant who painted their times by the name they typed.

#### Scenario: Host asks for progress
- **WHEN** two of four participants are done and the host writes "몇 명 했어?"
- **THEN** the reply says two of four are done and names them

#### Scenario: Participant not listed as a request
- **WHEN** a participant is done
- **THEN** the host's request list and dashboard do not show their request, and the host gets no notice for it

#### Scenario: Meeting created from a room
- **WHEN** a host's start in a KakaoTalk group becomes a group meeting
- **THEN** the host's linked conversation gets one message with the shared link, and nothing more about the group until it closes

### Requirement: Participant flow without picking a date
A participant request SHALL proceed in this order: Google identity and Calendar; one question about fixed commitments missing from the calendar, where they usually are and how they usually travel; a review of the times the participant cannot meet; an optional messenger link; and done. Calendar connection SHALL be required: a participant request SHALL offer no **Skip for now** and no manual availability, and SHALL NOT go past the first step without a Calendar grant. The participant SHALL NOT be offered times to pick, and the group's terms SHALL NOT be changeable by the participant. For a meeting started from a KakaoTalk group, the flow SHALL instead be `group-chat-scheduling`'s: Google identity and Calendar, then one send on a grid of the range with the participant's busy times filled in, which is their review, with no question and no messenger step; and painting the times they can meet without Google SHALL be offered beside the Google path.

#### Scenario: Calendar unchecked
- **WHEN** a participant unchecks the Calendar scopes on the consent screen
- **THEN** their name and email are filled in, they are asked to connect Calendar again, and no **Skip for now** is offered

#### Scenario: Participant asks for another length
- **WHEN** a participant writes "30분으로 줄여줘"
- **THEN** nothing changes and Thyme says the host set the meeting terms

#### Scenario: Usual place and travel
- **WHEN** a participant answers "보통 신촌에 있고 지하철 타요"
- **THEN** 신촌 is stored as their usual place and public transit as their travel mode

#### Scenario: Room meeting
- **WHEN** a member opens the link of a meeting started from a KakaoTalk group and continues with Google
- **THEN** they see a grid of the range with their busy times filled in, and one send makes them done, with no question and no messenger step

### Requirement: Participant confirms the times they cannot meet
The review SHALL list, within the group's date range, the participant's calendar busy times and the commitments they stated, and SHALL ask them to confirm or correct the list. A correction in words SHALL update the stated commitments and show the list again. Confirming SHALL store each listed interval with its start, end, all-day flag and, for a calendar event, its place, at neighborhood level or finer, together with the usual place, travel mode and any preferred hours the participant volunteered, and SHALL mark the participant done. A done participant SHALL NOT be able to change their answers, except that a participant of a meeting started from a KakaoTalk group SHALL be able to change their stored times on the link until the group closes, without their calendar being read again. A participant's places and events SHALL NOT be shown to the host or other participants.

#### Scenario: Participant adds a commitment
- **WHEN** the review is shown and the participant writes "수요일 오후엔 수업 있어"
- **THEN** Wednesday afternoon is added as a stated commitment and the list is shown again

#### Scenario: Participant confirms
- **WHEN** the participant confirms the list
- **THEN** the confirmed intervals and their places are stored, they are offered a messenger link with a skip, and after it they are told an invitation will come by email

#### Scenario: Change after done
- **WHEN** a done participant writes "목요일도 안 돼"
- **THEN** nothing changes and Thyme says their answers were already sent to the host

#### Scenario: Change before the close in a room meeting
- **WHEN** a done participant of a meeting started from a KakaoTalk group opens the link again before it closes and paints Thursday out
- **THEN** their stored times no longer include Thursday, and their calendar is not read again

### Requirement: Host told when the group closes
When the group closes, the service SHALL read the host's conflict calendars and SHALL find options in the date range for the host and every done participant under the feasibility rules, using each participant's confirmed intervals, places, usual place and travel mode as stored. Participant calendars SHALL NOT be read again. An in-person option SHALL be a time and a place where every person's travel legs fit; place candidates SHALL be tried in order: the host's venue and areas, then the participants' usual places, then points between the participants' places, a later tier only when the earlier ones give fewer than three options. An online option SHALL be a time that fits everyone without travel, offered when in-person options are fewer than three. The service SHALL send the host's linked conversation one message with up to three options, ordered by preferred hours and spread across the range, and SHALL answer the host's request for more in words. When no option fits everyone, the message SHALL list the options that fit the most participants and name who cannot make each. The message SHALL NOT reveal any participant's events or places. For a meeting started from a KakaoTalk group, a participant with no usual place SHALL have their travel checked only between their events that have a place, the bound room SHALL also get the options with the same numbers and without the names of who cannot make each, as `group-chat-scheduling` specifies, and a host with no linked conversation SHALL get them only there. A meeting with no host SHALL have no host calendars, rules, places or Meet link: its options SHALL be found from the done participants' confirmed intervals alone, within 08:00 to midnight of every day in its time zone and starting on the half hour, as times with no place, and SHALL go only to its room.

#### Scenario: Host's area works for everyone
- **WHEN** four participants are done and three times at the host's area 강남역 fit everyone's travel
- **THEN** the host gets one message with those three time-and-place options and can ask for more

#### Scenario: Only a point between the participants works
- **WHEN** no time at the host's places or the participants' usual places fits everyone's travel, and a station between the participants' places does
- **THEN** the message offers times at that station

#### Scenario: Only online works
- **WHEN** no place fits everyone's travel at any time but some times fit everyone online
- **THEN** the message offers those times as online options

#### Scenario: No option for everyone
- **WHEN** no option fits the host and all four participants
- **THEN** the message lists the options that fit three of them and names the one who cannot make each

#### Scenario: Participant calendar changed after confirming
- **WHEN** a participant adds an event to their calendar after confirming their review
- **THEN** the close uses what they confirmed and does not read their calendar

#### Scenario: Room meeting closes
- **WHEN** a meeting started from a KakaoTalk group and bound to its room closes
- **THEN** the host gets the message as for any group, and the room gets the same numbered options with counts and no names

#### Scenario: Meeting with no host closes
- **WHEN** a meeting with no host closes with three done participants
- **THEN** no calendar is read, the options are the times all three left free within the grid's hours, with no place, and they are posted only to the room

### Requirement: Host closes the group early
The host SHALL be able to close an open group in words from the linked conversation. For a meeting started from a KakaoTalk group, the organizer's fixed close command in the room (`group-chat-scheduling`) SHALL close it the same way. The close SHALL proceed with the participants who are done. A close with no participant done SHALL change nothing and say so.

#### Scenario: Early close
- **WHEN** two of four participants are done and the host writes "지금 있는 사람들로 정하자"
- **THEN** the group closes and the host gets the options for themselves and those two

#### Scenario: Organizer closes in the room
- **WHEN** two of four participants of a room meeting are done and its organizer sends "Thyme 마감" in the room
- **THEN** the group closes, and the host and the room get the options for the host and those two

### Requirement: Host's choice books one group event
The host SHALL choose by naming one of the options offered, including one that does not fit every participant. For a meeting started from a KakaoTalk group, the organizer's fixed confirmation in the room (`group-chat-scheduling`) SHALL count as the host's choice. For a meeting with no host it SHALL record the option as booked with no calendar event and no attendee, SHALL close the counted participant requests as booked, and SHALL send each distinct address among the done participants one invitation by the service's own email (`group-chat-scheduling` "Group meeting with no host"); the rest of this requirement applies to meetings with a host. The service SHALL read the host's conflict calendars again for that option; an option that no longer fits the host SHALL book nothing and the host SHALL be told. Participant calendars SHALL NOT be read again. An option that fits SHALL be booked once as one event in the host's booking destination, at the chosen place or with a Google Meet link when online, with every done participant's email as an attendee, and Google's invitation SHALL be sent to them; a participant who painted their times without Google SHALL NOT be an attendee, and one who typed an email address for the invitation SHALL get the service's own invitation email instead (`group-chat-scheduling` "Organizer confirms in the room"). Every counted participant request of the group SHALL then close as booked. No database lock SHALL be held while Google is called. When a write's result is unknown, the choice SHALL stay as being booked and naming the same option SHALL resume it; naming another option SHALL first ask the calendar whether the earlier event exists, and what is recorded as booked SHALL be the option whose time the event holds. An earlier choice SHALL NOT be undone while its write may still be in flight; until then another option SHALL book nothing and the host SHALL be told the earlier choice is still being booked. An event the host deleted SHALL NOT count as booked. When more than one of the host's groups awaits a choice, a number without the group's reference SHALL book nothing and the host SHALL be asked which group.

#### Scenario: Host picks the second option
- **WHEN** the host writes "두 번째로 해줘" and it still fits the host
- **THEN** one event at that option's place is created with all participants as attendees, each gets Google's invitation by email, and their requests are booked

#### Scenario: Host picks an online option
- **WHEN** the host picks an online option
- **THEN** the event is created with a Google Meet link and all participants as attendees

#### Scenario: Host picks an option one participant cannot make
- **WHEN** no option fits everyone and the host picks one that fits three of four participants
- **THEN** the event is booked with all four as attendees

#### Scenario: Earlier write landed after all
- **WHEN** the write for option 1 got no answer, its event exists, and the host then names option 2
- **THEN** option 1 is recorded and reported as booked, no second event is made, and the host is told option 1 was already booked

#### Scenario: Earlier write never happened
- **WHEN** the write for option 1 got no answer, no event exists, and the host then names option 2
- **THEN** option 2 is booked as one event

#### Scenario: Another option named while the first is still being written
- **WHEN** the write for option 1 got no answer moments ago and the host names option 2
- **THEN** nothing changes and the host is told the earlier choice is still being booked

#### Scenario: Number alone with two groups waiting
- **WHEN** two of the host's groups have sent their options and the host writes "2번으로 해줘"
- **THEN** nothing is booked and the host is asked which group, each named by its purpose

#### Scenario: Host deleted the event before it was recorded
- **WHEN** the group's event exists in Google as deleted and the host names the option again
- **THEN** a new event is booked for that option and the deleted one is not reported as booked

#### Scenario: Time became busy for the host
- **WHEN** the host's calendar became busy at the chosen time
- **THEN** nothing is booked and the host is told the option no longer fits them

#### Scenario: Organizer confirms in the room
- **WHEN** the organizer of a closed room meeting sends "2번으로 확정" in the room and option 2 still fits the host
- **THEN** one event is booked in the host's booking destination as if the host had named option 2

#### Scenario: Meeting with no host confirmed
- **WHEN** the organizer of a closed meeting with no host sends "1번으로 확정" in the room
- **THEN** option 1 is recorded as booked, no event is created anywhere, every counted participant request is booked, and each done participant with an address gets one invitation email from the service

#### Scenario: Painted participant not invited
- **WHEN** a room meeting with three signed-in and one painted done participant who left no email is booked
- **THEN** the event has the three signed-in participants' emails as attendees, and the painted participant gets no invitation

#### Scenario: Painted participant with an email
- **WHEN** a room meeting with a host is booked with two signed-in participants, one painted participant who typed an address and one who typed a signed-in participant's address
- **THEN** the event has the two signed-in addresses as attendees and no other, the typed address gets one invitation email from the service, and the address typed twice gets nothing more
