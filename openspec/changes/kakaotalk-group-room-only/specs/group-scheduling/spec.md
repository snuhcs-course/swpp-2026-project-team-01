## MODIFIED Requirements

### Requirement: Group link created in the host's chat
A set-up host SHALL be able to create a group meeting in words, only from their linked messenger conversation, by giving the purpose, length, date range and the number of people. Whether the meeting is online or in person, and where, SHALL NOT be asked at creation. Thyme SHALL ask once for any of these terms that is missing, and SHALL then send one shared link. A turn from any other interface SHALL create nothing and say that group meetings start in the linked messenger. While KakaoTalk room meetings are on, a turn from the host's linked KakaoTalk chat SHALL create nothing and send no link; Thyme SHALL tell the host to invite it into a KakaoTalk group chat with those people and call it there, and SHALL NOT say that inviting it into a group chat does nothing. The group's terms SHALL NOT change after the link is sent.

#### Scenario: Host creates a group link
- **WHEN** a linked host writes "다음 주에 4명이랑 1시간 킥오프 잡아줘"
- **THEN** a group meeting for four people with those terms and no mode or place is created, and Thyme sends its shared link

#### Scenario: Missing date range
- **WHEN** the host gives purpose, length and number but no dates
- **THEN** Thyme asks for the date range and creates nothing until it is given

#### Scenario: Web turn
- **WHEN** a host asks for a group meeting in `/app`
- **THEN** nothing is created and the reply says group meetings start in the linked messenger

#### Scenario: KakaoTalk host with room meetings on
- **WHEN** a host linked by KakaoTalk writes "다음주와 다다음주 중에 1시간, 5명으로 테스트용팀플 만들어줘" in their own KakaoTalk chat
- **THEN** no group meeting is created, no link is sent, and Thyme tells the host to invite it into a KakaoTalk group chat with those people and call it there

#### Scenario: KakaoTalk host asks what inviting Thyme does
- **WHEN** a host linked by KakaoTalk asks what inviting Thyme into a group chat does, with room meetings on
- **THEN** Thyme explains that calling it in the group chat sets up the meeting for that room, and does not say it does nothing

#### Scenario: KakaoTalk host with room meetings off
- **WHEN** room meetings are off and a host linked by KakaoTalk asks for a group meeting
- **THEN** the group link is created as for any other linked messenger
