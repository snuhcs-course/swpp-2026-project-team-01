# Spec Delta

## MODIFIED Requirements

### Requirement: Agreement notice in the guest's linked chat
When a guest with an active iMessage or WhatsApp binding agrees to a proposal, and when a guest links such a chat while their agreement waits for the host's approval, the service SHALL send that chat one message in the language of the guest's latest conversation message, English or Korean, falling back to the request language when no message identifies one. The notice SHALL describe what the guest sent: the people, the purpose, the date and time with the guest's timezone named, the duration, and online or the place. The labels and date presentation SHALL use that language. It SHALL say the request waits for the host's approval and is not booked, or, for a change to a booked meeting, that the booked meeting stands until then, and SHALL NOT contain the booking link. Each agreed version SHALL send at most one such message per binding, and a version the guest reopened or the host decided before it was sent SHALL send none. WhatsApp's 24-hour window rule SHALL apply as for every guest notice.

#### Scenario: Linked guest agrees
- **WHEN** a guest with a linked iMessage agrees to the current proposal in an English-language request
- **THEN** one English message there lists the people, purpose, time with the zone, length and place or online, says it waits for the host's approval and is not booked, and has no booking link

#### Scenario: Korean guest agrees in a linked chat
- **WHEN** a guest whose request began in English agrees to the current proposal after writing in Korean in their linked iMessage conversation
- **THEN** one Korean message there lists the same facts, with Korean labels and date presentation, and says host approval and booking are still pending

#### Scenario: Guest links after agreeing
- **WHEN** a guest agrees and then links their WhatsApp from the waiting card
- **THEN** that chat receives the same message in the guest conversation's language, or the request language when no guest message identifies one, once

#### Scenario: Change to a booked meeting
- **WHEN** a Korean-language guest agrees to change a booked meeting
- **THEN** the Korean notice says the existing booking remains until the change is approved

#### Scenario: Retried agreement notice
- **WHEN** the notice job runs again for the same version and binding
- **THEN** no second message is sent

## ADDED Requirements

### Requirement: Korean acknowledgment after an initial agreement
When Thyme records a Korean-speaking guest's agreement to an initial proposal in conversation, it SHALL reply “호스트에게 일정 제안을 보냈어요. 호스트가 승인하면 예약을 완료할게요.” It SHALL use the distinct change-to-an-existing-booking response when that is the recorded outcome.

#### Scenario: Guest agrees in Korean conversation
- **WHEN** a Korean-speaking guest agrees to an initial proposal in the linked conversation and the agreement is recorded
- **THEN** Thyme replies with the Korean acknowledgment and does not say the meeting is already booked
