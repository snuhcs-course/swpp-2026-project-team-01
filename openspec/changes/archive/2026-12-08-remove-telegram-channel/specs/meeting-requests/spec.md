## MODIFIED Requirements

### Requirement: Optional sample request after host onboarding

The service SHALL offer a newly onboarded host one optional request-review tutorial after the first successful setup save. The offer SHALL say in one line, before asking, that a pretend guest sends a sample request for the host to approve or change and that no real person is messaged, with the same meaning in English and Korean. The host SHALL be able to accept or skip it on the web or in their linked iMessage or WhatsApp chat.

#### Scenario: The offer explains the tutorial
- **WHEN** the first setup save offers the tutorial
- **THEN** the offer says that a pretend guest sends a sample request, that the host tries approving or changing it, and that nobody real gets a message, then asks whether to try it

#### Scenario: Practice reviewing a request

- **WHEN** the host accepts the tutorial
- **THEN** a marked sample request appears with the usual approval, decline and details experience
- **AND** the host can ask Thyme about its requester, details or example times

#### Scenario: Finish practice

- **WHEN** the host approves, declines, asks to change the sample, or asks to end the tutorial
- **THEN** the tutorial ends and the sample disappears from the inbox
- **AND** it creates no booking, sends no guest notification, and uses no request creation or meeting quota

### Requirement: Agreement notice in the guest's linked chat
When a guest with an active iMessage or WhatsApp binding agrees to a proposal, and when a guest links such a chat while their agreement waits for the host's approval, the service SHALL send that chat one English message of what the guest sent: the people, the purpose, the date and time with the guest's timezone named, the duration, and online or the place. It SHALL say the request waits for the host's approval and is not booked, or, for a change to a booked meeting, that the booked meeting stands until then, and SHALL NOT contain the booking link. Each agreed version SHALL send at most one such message per binding, and a version the guest reopened or the host decided before it was sent SHALL send none. WhatsApp's 24-hour window rule SHALL apply as for every guest notice.

#### Scenario: Linked guest agrees
- **WHEN** a guest with a linked iMessage agrees to the current proposal
- **THEN** one message there lists the people, purpose, time with the zone, length and place or online, says it waits for the host's approval and is not booked, and has no booking link

#### Scenario: Guest links after agreeing
- **WHEN** a guest agrees and then links their WhatsApp from the waiting card
- **THEN** that chat receives the same message once

#### Scenario: Retried agreement notice
- **WHEN** the notice job runs again for the same version and binding
- **THEN** no second message is sent
