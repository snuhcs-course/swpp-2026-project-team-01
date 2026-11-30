## MODIFIED Requirements

### Requirement: Approval in the host's own words
In the host account conversation, the assistant SHALL be able to approve the current agreed proposal when the host clearly approves it in their own words in the linked iMessage, WhatsApp, Telegram or KakaoTalk conversation, through the same application command as the web button and with the exact current version. It SHALL NOT approve for a message typed on the web, for a version that is no longer current, for a closed request, or when the reply asks for a change, adds a condition or asks a question. The awaiting-approval summary SHALL say that a plain "approve" or "decline" decides the request and that its ref is added when another request is waiting, without selecting a request or replacing the assistant's pending question. A reply that names neither the request's ref nor the other person's exact name, such as "네", "그래" or "go ahead" after any channel marker, SHALL use only that question's target ref and still-current version; absent an unambiguous target it SHALL ask one clarification and approve nothing.

A message that is only "approve", "decline", "승인" or "거절" (with Telegram's leading slash for the English words) SHALL be an exact command that decides the one request awaiting the host's approval at its current proposal version, read when the message arrives. With no request waiting it SHALL say so; with two or more it SHALL list them by ref and decide nothing. The same word beside a request ref without a version, such as "approve 6DVB2C" or "6DVB2C 승인", SHALL decide that request's current proposal. A proposal of several times SHALL still ask which time to book.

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
- **THEN** nothing is approved and the reply lists both by ref

#### Scenario: Request ref without a version
- **WHEN** the host replies "approve 6DVB2C" for a request awaiting approval
- **THEN** that request's current proposal is approved once
