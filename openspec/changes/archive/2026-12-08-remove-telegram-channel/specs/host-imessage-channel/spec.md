## MODIFIED Requirements

### Requirement: Approval in the host's own words
In the host account conversation, the assistant SHALL be able to approve the current agreed proposal when the host clearly approves it in their own words in the linked iMessage, WhatsApp or KakaoTalk conversation, through the same application command as the web button and with the exact current version. It SHALL NOT approve for a message typed on the web, for a version that is no longer current, for a closed request, or when the reply asks for a change, adds a condition or asks a question. The awaiting-approval summary SHALL say in words that saying "approve" or "decline" decides the request, and that its ref or the requester's name is added when another request is waiting, without selecting a request or replacing the assistant's pending question. A bare answer is a reply made only of assent, a decision word and fillers, such as "네", "그래", "go ahead", "approve it" or "응 승인할게" after any channel marker. A bare yes, which holds assent and fillers with no decision word ("yes", "네 좋아요", "go ahead please"), SHALL use only the pending question's target ref and still-current version; absent an unambiguous target it SHALL ask one clarification and approve nothing.

A bare answer that holds a decision word, such as "approve", "aprove", "승인" or "decline it", SHALL decide the pending question's target, or else the one received request awaiting the host's approval at its current proposal version, with no pending question, when no other request of the host's own (an open sample included; a group meeting's requests aside) awaits approval. With two or more waiting and no matching question it SHALL decide nothing and ask which one. No reply SHALL name a typed command for this.

A reply that says anything more, such as a ref, the requester's name with or without a typo, or "둘 다 거절해줘", SHALL be resolved by the assistant among the host's own requests, and the service SHALL NOT require the request's ref or the other person's exact name in the message. Each decision SHALL still run through the same command with the request's current revision and proposal version, so a target that changed since the assistant read it is decided not at all. By SMS a decision SHALL still carry the request's exact reference. An open sample request books nothing and a host has one at a time, so any of these replies MAY finish it without a pending question.

#### Scenario: Clear approval from iMessage
- **WHEN** a linked host replies "Looks good, book it" to the assistant's pending question about one still-current proposal
- **THEN** the current version is approved once and the booking proceeds as from the web

#### Scenario: Same words on the web
- **WHEN** a caller submits "Looks good, book it" as a web-typed host input
- **THEN** nothing is approved and the host is pointed to **Approve this proposal**

#### Scenario: Outdated version
- **WHEN** the assistant tries to approve a version that a newer proposal superseded
- **THEN** nothing is approved and the assistant names the current version

#### Scenario: Plain approve with one request waiting
- **WHEN** one request awaits the host's approval and the host replies "approve"
- **THEN** its current proposal is approved once, as by the button

#### Scenario: Plain approve with two requests waiting
- **WHEN** two requests await the host's approval and the host replies "approve"
- **THEN** nothing is approved and the assistant asks which one

#### Scenario: Typo with one request waiting
- **WHEN** one request awaits the host's approval and the host replies "aprove"
- **THEN** its current proposal is approved once

#### Scenario: Bare yes with one request waiting
- **WHEN** one request awaits the host's approval, no question is pending and the host replies "yes"
- **THEN** nothing is decided until the assistant clarifies

#### Scenario: Requester's name with a typo
- **WHEN** two requests await the host's approval and the host replies "dohyon 거 승인해줘", meaning the requester Dohyeon
- **THEN** the assistant resolves the request, and its current proposal is approved once with no pending question

#### Scenario: Both at once
- **WHEN** two requests await the host's approval and the host replies "둘 다 거절해줘"
- **THEN** each is declined once at its current revision

#### Scenario: Target changed since it was read
- **WHEN** the assistant decides a request it resolved from the host's words with a revision or proposal version that is no longer current
- **THEN** nothing is decided

### Requirement: Shared discussions and replies
A linked host's free text SHALL become an accepted input of the one account assistant discussion, marked with its actual linked iMessage, WhatsApp or KakaoTalk input channel, under the existing redaction, admission, session index and model limits; a retried receipt SHALL resolve to the same input. When that input's turn ends, the assistant's final text SHALL be sent to the linked conversation without any leading channel marker such as `[iMessage]`, which the send path SHALL drop whatever the model wrote (#410), and a turn that fails or yields no text SHALL send a fixed fallback pointing to the web.

#### Scenario: Private question
- **WHEN** the linked host names a request and asks a question in text
- **THEN** the question continues the account discussion without creating or selecting a per-request host session, and the answer arrives on the input channel

#### Scenario: Reply copies the marker
- **WHEN** the assistant's final text for a linked host's message starts with `[iMessage] ` or `[KakaoTalk] `, once or more
- **THEN** the message sent to the linked conversation starts after the markers
