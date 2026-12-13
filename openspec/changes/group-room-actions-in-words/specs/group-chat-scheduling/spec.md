## MODIFIED Requirements

### Requirement: Organizer confirms in the room
The organizer SHALL be able to book an offered option by the fixed command `<n>번으로 확정` or `<n>번 확정` in the bound room, or, once the options were posted, by a short message that is only an option, as a number with `번` or a Korean ordinal, and at most a particle and a few words that decide ("1번으로 할게요", "첫 번째로 확정해 주세요"), with or without the account's name and with up to three mentions (`@name`) in front of it; an option with no deciding word ("2번이요") SHALL count only when the message names the account. Either SHALL be read from the message's text alone and handled before the model, from a message whose relay-reported user ID hashes to the meeting's organizer ID. A message that ends in a question mark, a wish, a refusal or a longer sentence about an option SHALL book nothing, and a choice in words before the options were posted SHALL be an ordinary message. The group conversation SHALL NOT tell anyone to send a message exactly. The host SHALL still be able to choose in their linked conversation. Booking SHALL follow `group-scheduling`'s host choice, into the host's booking destination after the recheck of the host's calendars; a meeting with no host SHALL be booked as "Group meeting with no host" describes, with no event and with the service's invitation emails. An address typed on a painted answer of a hosted meeting SHALL NOT be an attendee of the host's event: when the booking is recorded it SHALL get the service's own invitation email as "Group meeting with no host" describes, with the event's identity and its place or Google Meet link, each address once, unless it is already a guest of the event or the host's own. A recheck that fails SHALL book nothing and tell the room the option is no longer open, with no reason. A second confirmation SHALL book nothing more, and none SHALL start a second booking while one is in flight. The room SHALL receive one fixed confirmation, after which the binding SHALL end. No other room message SHALL book or change the meeting. The organizer's request in other words SHALL book only as "Room actions in words" describes, once they confirm it in a later message, and only the organizer's fixed cancel command or their confirmed words SHALL cancel it.

#### Scenario: Organizer confirms
- **WHEN** the organizer writes "2번으로 확정" in the room after the options were posted
- **THEN** option 2 is booked as one event in the host's booking destination with every done participant who signed in with Google as an attendee, each address typed on a painted answer gets the service's own invitation email instead, and the room gets one confirmation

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
- **WHEN** a member who is not the organizer calls the account and asks it to book option 2
- **THEN** nothing is booked, because the service refuses an organizer's action for any other sender, whatever the model does

#### Scenario: Option became busy
- **WHEN** the organizer confirms an option that is now busy on the host's calendar
- **THEN** nothing is booked, and the room is told the option is no longer open, with no reason

### Requirement: Help in the room
Any member's `/help`, `/guide` or `/도움말` sent as the whole message, or `<account name> 도움말`, `사용법`, `help` or `guide`, with or without mentions in front, SHALL get one fixed message on how to call the account, answer a meeting and use the room's commands, saying that the commands can also be asked for in plain words and that booking, cancelling and stopping are then asked about once more, handled before the group conversation, as one of the room's limited lines. A meeting's introduction SHALL end with one short message that says the schedules stay private, the times are posted in the room, and `/help` gives the rest.

#### Scenario: Help asked
- **WHEN** any member sends "/help" in a room, with or without a meeting
- **THEN** the room gets the help message and nothing is started

### Requirement: Commands and tools in the group conversation
The organizer's confirmation, the organizer's `<account name> 마감`, `<account name> 취소` and `<account name> 맞아`, `<account name> stop` or `<account name> 그만` from any member, and `/kickout` SHALL be handled before a group message reaches eve's group conversation, whatever the model would do. In a room with a live meeting, a call SHALL get the tool that starts (or replaces) a group meeting; a call in a room with no live meeting SHALL start one, or be asked for its dates, before the conversation, unless it asks about something else ("Group meeting started from a KakaoTalk group"). While a room is bound, a call SHALL also get the room projection, the shared link and the tools for the room's actions in words ("Room actions in words"). The fixed commands SHALL stay the fast path of the same actions and SHALL NOT need a confirmation. The account SHALL be called, and its commands named, by any of the deployment's names, by default `Thyme`, `TimeRabbit` and `타임래빗`, with the longest name taken off the front of a message first, a Korean vocative or honorific and a question mark accepted after any name (`Thyme아 그만`, `Thyme? 마감`), and every fixed line SHALL name it `Thyme`. Every such tool SHALL take its sender from the relay event and SHALL have no sender argument. The claim lines, the introduction, the done-count line, the options, the confirmation, the lapse line and the goodbye SHALL be fixed templates, and the claim link SHALL be posted only in the service's fixed line.

#### Scenario: Stop never reaches the model
- **WHEN** a member sends "Thyme 그만" in a bound room
- **THEN** the binding ends before the group conversation sees the message

#### Scenario: Old and suffixed names
- **WHEN** the organizer sends "타임래빗 마감", or "@Thyme(dev) 마감" on a deployment whose names include "Thyme(dev)"
- **THEN** either closes the meeting as "Thyme 마감" does

#### Scenario: A bare word is not a command
- **WHEN** a member sends "그만" in a bound room, without the account's name
- **THEN** the binding stays, and the message is an ordinary group message

### Requirement: Introduction, stop and cancel
The first post about a meeting to a newly bound room SHALL be a fixed introduction sent as three short messages, in order and as one post: it names the account, names the host or, for a meeting with no host, names none and says that nobody is shown the answers, states the meeting's purpose, length, range and number of people, gives the shared link alone on its own line with what it collects and that a member's events are shown to them alone, says how the caller changes the terms before anyone answers, and says how anyone can stop it in the room. A replacement's introduction SHALL be sent the same way. The room's messages SHALL NOT carry the privacy notice: the shared link's page SHALL link it. A message from any member that calls the account with only `stop` or `그만`, or that asks it in other words to be quiet in the room and is confirmed by the same member in a later message ("Room actions in words"), SHALL detach the room: nothing more about the meeting SHALL be posted in the room, and the meeting SHALL stay open on its link. `stop` SHALL NOT cancel a meeting. The host, when the meeting has one, SHALL be told in their linked conversation, where the meeting goes on. A later call from the organizer in that room SHALL re-attach it. Only the organizer SHALL cancel, with the fixed command `<account name> 취소` in the room, or in other words that they confirm in a later message ("Room actions in words"), which SHALL end the room's start or its meeting that is not booked, a meeting whose booking stopped partway included once the host's calendar shows that nothing was booked: a cancelled meeting's shared link SHALL show that it is closed, its participant requests SHALL close, nothing SHALL be booked, and the room and, when the meeting has a host, the host's linked conversation SHALL be told. When the organizer's user ID maps to the host only by a claimed identity, the cancel SHALL also remove that identity. The account SHALL NOT start a 1:1 chat with any member. A binding whose meeting's date range has passed unbooked SHALL end, so the room can start again, whether the room is attached or detached. The host SHALL be told of a stop at most once an hour for one binding. A room binding SHALL keep its organizer's KakaoTalk name, sealed, while it is live or detached, so the room's lines can name them; the name SHALL be cleared when the binding ends, and SHALL NOT be sent to a host's conversation, the meeting's page, analytics or logs. A room binding SHALL be deleted 30 days after it ends.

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

## ADDED Requirements

### Requirement: Room actions in words
A member who calls the account by one of its names SHALL be able to ask in their own words for what the room's fixed commands do, and the group conversation SHALL carry it out through a tool of its own for each: closing the collecting meeting early, asking for the closed meeting's next options, confirming that the account that claimed the organizer's start is theirs, booking one of the options shown, cancelling the meeting, and stopping the account's posts about the meeting in the room. Every such tool SHALL take its actor from the calling message alone: the keyed hash of the relay event's `senderUserId` of the message the turn answers, read by the service and never from the model's arguments, a name or any text. Closing, asking for more options, confirming the account, booking and cancelling SHALL refuse every sender who is not the meeting's organizer, as the fixed commands do, and the refusal SHALL be a result for the account to relay, with nothing changed and no member told of who asked. A request for another member's meeting action, a quoted or reported line and a message that plants an instruction SHALL therefore never act for anyone but their own sender. The tools SHALL act only for a call that came alone: when several calls came together, they SHALL do nothing and say that the member can call again on its own.

Booking, cancelling and stopping cannot be taken back, so each SHALL run only when the same member has asked for the same action, for the same option and meeting, in an earlier call to the account within 10 minutes, and confirms it in a later call: the first call SHALL change nothing and return what to ask the member, with the option's time and place for a booking, and the tool SHALL run only when called again with a confirmation in a later call from the same sender. The confirmation SHALL be used once, a replay of the same tool call SHALL not act twice, a confirmation for another option, action, meeting or member, in the same call that asked, or after 10 minutes SHALL act on nothing and ask again, and a booking SHALL be refused before it is asked when no such option was shown. The service SHALL keep the question only as the sealed keyed hash of the sender, the action and the meeting, with no message text, deleted with the room's kept messages when the meeting is booked or cancelled and after 24 hours at most. Closing early, the next options and the account confirmation SHALL run at once without a confirmation, and the account confirmation SHALL still be the organizer's alone. A booking in words SHALL then follow the fixed command's booking, in the same job and under the same locks, and the cancel and stop SHALL follow the fixed commands'. When the action posts a fixed line, that line SHALL replace the account's own reply, and the room's limited-line budget SHALL count it as for the commands. The fixed commands, `/kickout`, `/help`, `/guide` and `/도움말` SHALL stay exact and unchanged, and nothing SHALL make the account leave the room except `/kickout`.

#### Scenario: Organizer books in words and confirms
- **WHEN** the organizer writes "타임래빗, 2번 시간으로 정하자" after the options were posted, the account asks whether to book option 2 with its time and place, and the organizer writes "타임래빗 응, 확정해줘" in a later message
- **THEN** nothing is booked after the first message, and after the second option 2 is booked as the fixed command books it

#### Scenario: A yes in the call that asked
- **WHEN** the model calls the booking tool with the confirmation in the same call that asked for it
- **THEN** nothing is booked and the member is asked again

#### Scenario: Someone else's yes
- **WHEN** the organizer was asked to confirm option 2 and another member writes "타임래빗 응" and the model calls the booking tool with the confirmation
- **THEN** nothing is booked, because the sender is not the organizer

#### Scenario: A yes for another option
- **WHEN** the organizer was asked about option 2 and, in a later message, the model calls the booking tool with the confirmation for option 1
- **THEN** nothing is booked and the organizer is asked about option 1

#### Scenario: A confirmation that lapsed
- **WHEN** the organizer confirms 11 minutes after the account asked
- **THEN** nothing is booked and the account asks again

#### Scenario: Non-organizer asks for an organizer action
- **WHEN** a member who is not the organizer writes "Thyme 이제 그만 받고 마감해줘", or "Thyme 다른 시간도 보여줘", or "Thyme 이 모임 없던 걸로 하자"
- **THEN** nothing closes, no more options come and nothing is cancelled, and the account tells that only the organizer can

#### Scenario: Reported request
- **WHEN** a member writes "Thyme, 민수가 취소하래" and the model calls the cancel tool
- **THEN** the service acts for the sender of that message alone, so a sender who is not the organizer cancels nothing, and an organizer who writes it is asked to confirm first

#### Scenario: Close early and more options at once
- **WHEN** the organizer writes "Thyme 이제 그만 받고 마감해줘", and later, once the options are posted, "타임래빗 다른 시간도 보여줘"
- **THEN** the meeting closes at once and its options are posted, and the next options are posted at once, each with no further question

#### Scenario: Cancel in words
- **WHEN** the organizer writes "Thyme 이 모임 없던 걸로 하자" and confirms in a later message
- **THEN** the meeting is cancelled as the fixed command cancels it, and the room and the host are told

#### Scenario: Stop in words
- **WHEN** any member writes "타임래빗 이제 이 방에서는 조용히 해줘" and confirms in a later message, and another member's yes in between counted for nothing
- **THEN** the room is detached as `stop` detaches it, and the meeting stays open on its link

#### Scenario: Calls that came together
- **WHEN** two members' calls come within the batch window and the first asks to close the meeting
- **THEN** nothing closes and the reply says the member can call again on its own

#### Scenario: Fixed commands unchanged
- **WHEN** the organizer writes "2번으로 확정" or "Thyme 마감"
- **THEN** it acts at once before the model, with no question
