## MODIFIED Requirements

### Requirement: Approval in the host's own words
In the host account conversation, the assistant SHALL be able to approve the current agreed proposal when the host clearly approves it in their own words in the linked iMessage, WhatsApp, Telegram or KakaoTalk conversation, through the same application command as the web button and with the exact current version. It SHALL NOT approve for a message typed on the web, for a version that is no longer current, for a closed request, or when the reply asks for a change, adds a condition or asks a question. The awaiting-approval summary SHALL say in words that saying "approve" or "decline" decides the request, and that its ref or the requester's name is added when another request is waiting, without selecting a request or replacing the assistant's pending question. A reply that names neither the request's ref nor the other person's exact name, such as "네", "그래" or "go ahead" after any channel marker, SHALL use only that question's target ref and still-current version; absent an unambiguous target it SHALL ask one clarification and approve nothing.

A decision in the host's words that names no request and is not a bare yes, such as "approve", "aprove", "승인" or "decline it", SHALL decide the one received request awaiting the host's approval at its current proposal version, with no pending question, when no other request (an open sample included) awaits approval. With two or more waiting it SHALL decide nothing and ask which one. No reply SHALL name a typed command for this.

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
