## ADDED Requirements

### Requirement: Group messages from the Mac relay
The Mac relay SHALL send each text message that another member writes in a group or open chat the account is in, with the room's ID and title and the sender's user ID and name. It SHALL NOT send the account's own messages or non-text messages, and SHALL send a message that carries a link code only as the code's keyed hash. The service SHALL store each such message once, as a receipt of that group, in the order the group received them.

#### Scenario: Member writes in a group
- **WHEN** a member writes a text message in a group the account is in
- **THEN** one receipt is stored for that group, with the member as the sender

#### Scenario: Code in a group
- **WHEN** a member posts a pending link code in a group
- **THEN** no text reaches the service, and the attempt is void

### Requirement: Group conversation owned by no host
Each KakaoTalk group SHALL have its own conversation, owned by no host and no request, whose sessions have no tools. A group's conversation SHALL NOT reach any host's calendar, requests, settings or conversations. Once the account has left the group, the service SHALL record and answer nothing more there.

#### Scenario: Group session
- **WHEN** a group's first call starts its session
- **THEN** the session belongs to the group, gets the group instructions, and has no tools

#### Scenario: Account left the group
- **WHEN** the account has left a group and a member's message from before arrives
- **THEN** nothing is recorded as context and nothing is answered

### Requirement: Calls and context
A group message SHALL call the assistant when it names the account or the assistant: a Latin name as a whole word, a Korean name not preceded by a Hangul syllable and followed by nothing or a particle. An `@` before another member's name SHALL NOT call it. A message that does not call SHALL run no model and SHALL be kept, sealed, as context for at most 24 hours and at most 30 messages per group. A call SHALL become one input that lists the kept context, oldest first, then the calling message, each with its sender's name, and SHALL consume the context it lists only when the input is recorded. A call that is deferred SHALL keep the context for its retry.

#### Scenario: Conversation then a call
- **WHEN** two members discuss a dinner and a third writes "타임래빗, 화요일 저녁 괜찮을까?"
- **THEN** one input lists the two messages and then the call, and no model runs for the first two

#### Scenario: Word that contains a name
- **WHEN** a member writes "TimeRabbits are cute" or "새타임래빗"
- **THEN** it is kept as context and the assistant does not answer

#### Scenario: Call deferred by admission
- **WHEN** a call is deferred by the group's admission limit
- **THEN** no input is recorded and the kept context stays for the retry

### Requirement: Group replies
The reply to a call SHALL be sent to the same group, only by the Mac relay, and only to a titled group whose title no other room's name contains, with the Mac relay's chat-list and landing checks. A group's reply SHALL never be handed to the Android relay.

#### Scenario: Reply in the group
- **WHEN** the assistant's turn for a call ends
- **THEN** the Mac relay sends the reply to that group and reports it `accepted` once it appears there

#### Scenario: Phone active
- **WHEN** the Android relay is the active relay and a group reply is queued
- **THEN** the reply is suppressed and nothing is sent

### Requirement: Group limits
The service SHALL answer at most 30 calls per group and 300 across groups in 24 hours, both configurable, and SHALL keep a call past either limit as context. Group inputs SHALL pass their own admission windows, and their model calls SHALL be charged to the group under the groups' own allowances, apart from the anonymous allowance unconfirmed guests use. When a group's latest session has failed, the next call SHALL start its next session.

#### Scenario: Failed session
- **WHEN** a group's session has failed and a member calls again
- **THEN** the group's next session starts and the call is answered

#### Scenario: Daily limit reached
- **WHEN** a group has had its daily number of answered calls and a member calls again
- **THEN** no model runs, and the call is kept as context

### Requirement: Calls answered together
The service SHALL answer the calls of one group as a queue, in order. A call that arrives while the group's last input is still waiting for its turn SHALL join that input instead of starting its own, and an input with several calls SHALL list them in order, each marked as a call with its sender's name, with the members' messages written between them marked apart, so that no member's name or text can pass for a call. Two calls processed at once SHALL end in one input. A new input SHALL wait a configurable window after its first call (by default 5 seconds) before its turn starts, and a call that arrives while a turn is running SHALL join the next input. An input SHALL get one reply, which SHALL count once toward the daily limits, and a call that joins an input SHALL record no reply of its own. A call that arrives after the group's turn ended SHALL start a new input. The room's fixed commands SHALL stay immediate, and a call that starts a room meeting before the model SHALL keep its own start.

#### Scenario: Three rapid calls
- **WHEN** three members call the assistant within a few seconds, and another member writes between the second and third call
- **THEN** one input lists the three calls in order with the other message between them, one turn runs for it, and one reply is recorded

#### Scenario: Two calls at once
- **WHEN** two members' calls in one group are processed at the same moment and no input is waiting
- **THEN** one input holds both calls and one reply is recorded

#### Scenario: Calls while a turn runs
- **WHEN** two members call the assistant while its turn for an earlier call is running
- **THEN** both calls join one input that is delivered when the running turn ends, with one reply

#### Scenario: Call after the turn
- **WHEN** a member calls the assistant after the turn for the group's last input ended
- **THEN** a new input and a new reply are recorded for that call

#### Scenario: Command during a batch
- **WHEN** a member sends a fixed command while the group's input waits for its turn
- **THEN** the command's line is posted at once and the command does not join the input

#### Scenario: Daily limit with a batch
- **WHEN** a group with one daily reply gets three calls in a burst, and a fourth call after their turn
- **THEN** the three calls are answered in one reply, and the fourth is kept as context

### Requirement: Group privacy notice
The privacy policy SHALL state that in a KakaoTalk group with the product's account, every member's messages reach the service, that messages calling the assistant reach the model with the group's recent messages, and how long they are kept. Uncalled messages SHALL be deleted within 24 hours, and a group's conversation 30 days after its last call.

#### Scenario: Privacy page
- **WHEN** someone reads the privacy policy
- **THEN** it names the group messages the service receives and their retention
