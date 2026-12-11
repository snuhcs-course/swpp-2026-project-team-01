## Purpose

Let an iMessage group that the product's Photon line is in call Thyme, talk with it and start and settle a group meeting in the room, with the same rules a KakaoTalk group follows.

## ADDED Requirements

### Requirement: iMessage groups switched on per deployment
The deployment SHALL set iMessage groups to one of three modes, off by default. Off, an iMessage group SHALL receive nothing, as before this capability. In chat mode, an iMessage group SHALL get the group conversation ("Group conversation as on KakaoTalk") and no room meeting. In meetings mode, it SHALL also get room meetings ("Room meetings in an iMessage group"). The mode SHALL NOT change how KakaoTalk groups behave, and KakaoTalk's own room-meeting switch SHALL NOT change iMessage groups.

#### Scenario: Switch off
- **WHEN** iMessage groups are off and a member of a group with the line calls Thyme
- **THEN** no group, context or reply is recorded, nothing is answered and nothing is sent

#### Scenario: Chat mode
- **WHEN** iMessage groups are in chat mode and a member writes "Thyme, 다음 주 금요일 2시간 잡아줘" in a group with no meeting
- **THEN** no meeting is started, and the group conversation answers with no tools

### Requirement: Group messages from Photon
While iMessage groups are on, each iMessage text message that Photon delivers from a member other than the line, in a group the line is in, SHALL be stored once, in the order Photon delivered it, as a message of that group, keyed by the keyed hash of the Photon space. Messages from other platforms on the same Photon project, the line's own messages, reactions and non-text messages SHALL be stored as no group message and SHALL get no reply. A message that carries a pending link code SHALL only void that attempt, as `host-imessage-channel` specifies, and SHALL NOT be kept as context or reach the model.

#### Scenario: Member writes in a group
- **WHEN** Photon delivers a member's text message in a group the line is in
- **THEN** one message of that group is stored with the member as sender

#### Scenario: Code posted in a group
- **WHEN** a member posts a pending link code in a group
- **THEN** the attempt is void, no text is kept, and nothing is sent to the group

#### Scenario: WhatsApp group on the same project
- **WHEN** a WhatsApp Business group message reaches the same webhook
- **THEN** it is acknowledged and nothing is stored or sent

### Requirement: Group conversation as on KakaoTalk
An iMessage group SHALL get the group conversation that `kakaotalk-group-conversations` specifies for a KakaoTalk group: its own conversation owned by no host and no request, with no tools in chat mode and only the room tools of `group-chat-scheduling` in meetings mode; uncalled messages kept sealed as context for at most 24 hours and at most 30 per group, with no model run; a call answered in the same group with the kept context before it, and calls close together answered in one turn with one reply; the conversation deleted 30 days after the group's last call; and nothing recorded or answered after the line has left the group. The per-group daily limit SHALL count the group alone, and the daily limit across groups and the groups' model allowance SHALL count iMessage and KakaoTalk groups together.

#### Scenario: Conversation then a call
- **WHEN** two members discuss dinner and a third writes "Thyme, 화요일 저녁 괜찮을까?"
- **THEN** one input lists the two messages and then the call, no model runs for the first two, and the reply goes to the same group

#### Scenario: Limit across channels
- **WHEN** KakaoTalk and iMessage groups together have had the daily number of answered calls across groups, and a member calls Thyme in an iMessage group
- **THEN** no model runs, and the call is kept as context

### Requirement: Calls on iMessage
An iMessage group message SHALL call Thyme when it names the deployment's account names by the rule `kakaotalk-group-conversations` gives, or when it carries an iMessage mention whose address is the line's own address in that group. A mention of anyone else SHALL NOT call Thyme. Where `group-chat-scheduling` counts a call by its name at the front of the message or by an `@` mention, a mention of the line at the front SHALL count.

#### Scenario: Mention of the line
- **WHEN** a member mentions the line's contact and writes "다음 주 시간 돼?"
- **THEN** the message calls Thyme

#### Scenario: Mention of another member
- **WHEN** a member mentions another member and writes "Thyme 말고 너"
- **THEN** only the name rule applies, and the mention does not call Thyme

### Requirement: Members are never named
No sender label, mention, room post written by the service or model input SHALL name a member by the number or Apple ID that Photon reports or by a mention's text: every mention of a member other than the line SHALL be replaced by a neutral label before the message is kept or sent to a model. A call's input SHALL label each sender by order of first appearance in that input, as `멤버 1`, `멤버 2` and onward, the same sender getting the same label throughout one input. A fixed line that names the caller or the organizer on KakaoTalk SHALL name no one on iMessage. A meeting with a host SHALL still name the host's display name where `group-chat-scheduling` allows it.

#### Scenario: Input labels
- **WHEN** a member writes, a second member writes, the first writes again and then the second calls Thyme
- **THEN** the input labels the messages `멤버 1`, `멤버 2`, `멤버 1` and `멤버 2`, and holds no number or Apple ID

#### Scenario: Mention that shows a number
- **WHEN** a member mentions another member whose phone shows them as "+82 10-1234-5678", and then calls Thyme
- **THEN** the call's input and context hold a neutral label in place of that mention, and no number

#### Scenario: Introduction without a caller name
- **WHEN** a member with no account starts a meeting in an iMessage group
- **THEN** the introduction names no member, and otherwise reads as on KakaoTalk

### Requirement: Sender and host on iMessage
A group message's sender SHALL be the keyed hash of Photon's sender identifier, normalized as `host-imessage-channel` normalizes it, in the iMessage sender namespace. The sender SHALL be treated as a host only when that hash is the sender of an active iMessage binding, and then as that binding's host. No claim link, claimed identity or `<account name> 맞아` command SHALL exist for an iMessage group. Every command that `group-chat-scheduling` limits to the organizer SHALL compare this hash with the meeting's organizer. A meeting started in an iMessage group SHALL count toward its organizer's limits by that hash, apart from any KakaoTalk user ID.

#### Scenario: Linked host starts from the group
- **WHEN** iMessage groups are in meetings mode and a host who can take requests, with an active iMessage binding, writes "Thyme, 다음 주 금요일 저녁 2시간 잡아줘" in a group with seven members besides the line
- **THEN** a meeting for six people is created for that host and bound to the room, the room gets the introduction, and the host is told in their linked iMessage conversation

#### Scenario: Another member confirms
- **WHEN** a member who is not the organizer writes "2번으로 확정"
- **THEN** nothing is booked

#### Scenario: No claim command
- **WHEN** iMessage groups are in meetings mode and a member writes "Thyme 맞아" in an iMessage group with no meeting
- **THEN** no identity is recorded, and the message is handled as a call that names Thyme at the front, so a meeting is started

### Requirement: Room meetings in an iMessage group
In meetings mode, an iMessage group SHALL get every requirement of `group-chat-scheduling` that applies to a KakaoTalk group that is not an open chat, with the differences this capability states. These KakaoTalk requirements SHALL NOT apply to an iMessage group: host recognition by KakaoTalk user ID, claim links posted before meetings with no host, open chats excluded, confirming the room before posting or leaving, and the KakaoTalk room-meeting switch. Where a requirement takes the sender from the relay event, it SHALL take it from the Photon event. What applies: a call in a room with no live meeting starts one before the model; the defaults for missing terms; the organizer's change of terms; meetings with no host; the two-tap participant flow and painting; the done count; what the room sees; the options; the organizer's confirmation; the fixed commands; the introduction, stop and cancel; and leaving. Meetings SHALL start from an iMessage group only while the Photon line is configured. Group meetings created from a host's linked iMessage conversation under `group-scheduling` SHALL stay as they are.

#### Scenario: Caller with no account
- **WHEN** a member with no account calls Thyme in a group with no meeting
- **THEN** a meeting with no host is created and bound to the room, and the room gets its introduction with the shared link in one reply, with no model turn

#### Scenario: Stop in the room
- **WHEN** a member sends "Thyme 그만" in a bound room
- **THEN** the room gets nothing more about the meeting, and the meeting stays open on its link

### Requirement: Group posts on iMessage
Every reply and post to an iMessage group SHALL be sent through the Photon line to that group's space, never to a member's 1:1 conversation, and SHALL be reported as sent only when Photon accepts it; an uncertain send SHALL NOT be repeated. A group with no name of its own SHALL be answered as a named one is. A post whose group the line has left SHALL NOT be sent.

#### Scenario: Untitled group
- **WHEN** a member calls Thyme in a group with no name
- **THEN** the reply goes to that group and no other

#### Scenario: Uncertain send
- **WHEN** Photon's answer to a group reply is lost
- **THEN** the reply is marked uncertain and not sent again

### Requirement: Leaving an iMessage group
A whole message `/kickout` from any member SHALL make the line post one fixed goodbye and then leave the group through Photon, with the effects `group-chat-scheduling` gives a leave. When iMessage refuses the leave, the group SHALL get one fixed line saying that a member can remove the line from the group's details, the host, if there is one, SHALL be told in their linked conversation, and the group SHALL be treated as left only once a membership change shows the line is no longer in it. Once the line has left or been removed, nothing still waiting for the group SHALL be sent, until a member's message shows the line was added back.

#### Scenario: Leave refused
- **WHEN** a member types `/kickout` and iMessage refuses the leave
- **THEN** the group gets one line saying a member can remove the line, and later calls are still answered until the line is removed

#### Scenario: Removed by a member
- **WHEN** a member removes the line from the group
- **THEN** nothing more is sent there, and a bound meeting is detached as by `stop`

### Requirement: Member count from the group's members
The member count that `group-chat-scheduling` uses SHALL be read from the iMessage group's member list when the group's first message arrives and after each membership change, counting the line once and every other member, SMS members included, whether or not the list names the line, and SHALL be stored with the time it was read. Member addresses read for the count SHALL NOT be kept.

#### Scenario: Count for the default
- **WHEN** a member with no account calls Thyme in a group of the line and five members, and gives no number of people
- **THEN** the meeting is for five people

### Requirement: iMessage group privacy notice
The privacy policy SHALL state that, in an iMessage group with the product's line, every member's text messages reach the service with a keyed hash of the sender's number or Apple ID and a sealed copy of it kept only until the message is processed, that a keyed hash of each kept message's sender is kept sealed with it for the same 24 hours, that an organizer's keyed hash is kept with their meeting until it is deleted, that messages calling Thyme reach the model with the group's recent messages and no number or Apple ID, that no member's number or Apple ID is shown in the group, and how long each is kept, as it states for KakaoTalk groups.

#### Scenario: Privacy page
- **WHEN** someone reads the privacy policy
- **THEN** it names the iMessage group messages the service receives and their retention
