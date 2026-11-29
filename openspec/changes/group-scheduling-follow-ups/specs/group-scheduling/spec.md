## MODIFIED Requirements

### Requirement: A host joins another host's group from their own chat
A host with saved settings who sends another host's group link in their linked messenger SHALL be asked nothing their settings answer. The service SHALL send their open times within the group's date range, from their meeting hours and conflict calendars, as a picture with one question whether that is right, naming their usual place, travel mode, hours and calendars. The picture SHALL show only open times still ahead. A correction in words SHALL send a new picture. Only a yes to the picture last sent SHALL make them a done participant, with everything in the range outside those open times stored as times they cannot meet. The picture last sent SHALL stay the one a yes answers until their calendar, hours, stated commitments, usual place or travel mode change: the passing of time alone SHALL NOT make a yes stale. A participation the same address started on the web and has not finished SHALL NOT hold the address against this join: the yes SHALL end it as withdrawn and take its place. A participation the same address finished on the web SHALL stand: the link sent in the chat SHALL send no picture and SHALL say the address has already answered. Their own group link, a full or closed group, or a second answer SHALL change nothing. On a channel that cannot carry pictures (KakaoTalk), the open times and the question SHALL be sent as text in the same chat, with no link to the web.

#### Scenario: Link sent in the host's chat
- **WHEN** a host whose meeting hours are weekdays 13:00–19:00 sends a group link in their linked iMessage
- **THEN** nothing is asked first, and they get a picture of their open times in the group's dates with "… 님과의 그룹 미팅이군요. 원래 정해두신 대로 이렇게 전달하면 될까요? 캘린더에 없는 고정 일정이 있으면 알려 주세요."

#### Scenario: Link sent in KakaoTalk
- **WHEN** a host sends a group link in their linked KakaoTalk
- **THEN** they get the week's open times and the same question as text, and no link to /app

#### Scenario: Fixed commitment added
- **WHEN** they answer "목요일 5시부터는 과외 있어"
- **THEN** a new picture without Thursday from 17:00 is sent, and a yes to the earlier picture only sends the new one again

#### Scenario: Yes
- **WHEN** they say yes to the latest picture
- **THEN** they count as done for the group, the group's host can see their name in the progress, and the options leave out every time outside their open times

#### Scenario: Yes after the clock passed a slot
- **WHEN** the picture was sent at 14:07 on a day they are open 13:00–19:00, showing that day from 14:15, and they say yes at 14:47 with nothing else changed
- **THEN** they count as done and no new picture is sent

#### Scenario: Opened on the web first and left
- **WHEN** they opened the link in a browser, continued with Google and left, then send the link in their linked messenger and say yes to the picture
- **THEN** the web participation is withdrawn, they count as done once, and the group's host sees their name in the progress

#### Scenario: Already done on the web
- **WHEN** they finished the group on the web with the same Google account and then send the link in their linked messenger
- **THEN** no picture is sent, nothing changes, and they are told the address has already answered

## ADDED Requirements

### Requirement: A closed group nobody is left in ends
A closed group in which no participant counts any more, because every done participant withdrew or their request expired, SHALL end as cancelled. It SHALL offer and book nothing, SHALL no longer be among the groups the host's progress lists or a choice can name, and the service SHALL send the host's linked conversation one message that names the group by its purpose and reference and says it was closed without a booking. The message SHALL NOT name a participant. When everyone left before the options were found, that message SHALL be sent in place of the options message. A group that is still collecting, is being booked or is booked SHALL NOT end this way, and a closed group in which one participant still counts SHALL stay as it is.

#### Scenario: Last participant's request expires
- **WHEN** a group closed with two done participants, one withdrew, and the other's request then expires before the host chose
- **THEN** the group is cancelled, the host gets one message that it was closed without a booking, and a number named afterwards books nothing

#### Scenario: One participant still counts
- **WHEN** one of two done participants of a closed group withdraws
- **THEN** the group still waits for the host's choice and the host is sent nothing

#### Scenario: Everyone left before the options were found
- **WHEN** the host closes a group early and both done participants withdraw before its options are found
- **THEN** the host gets the one message that it was closed without a booking, and no options message
