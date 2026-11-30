## ADDED Requirements

### Requirement: Readable fixed request notices
Host notices sent to iMessage or Telegram SHALL start with `❓` when a reply or decision is needed, `ℹ️` for information-only progress, `✅` for confirmed bookings, and `⚠️` for a failure or warning that needs attention. Approval summaries SHALL separate the request, proposal, and next action onto readable lines while retaining the current proposal details and decision buttons. The internal proposal version SHALL NOT appear as an unexplained number in the message body. Other fixed booking notices SHALL separate the outcome from its details.

#### Scenario: Host approval is needed
- **WHEN** a current proposal is sent for host approval
- **THEN** its first line shows that action is needed and the message presents the proposal and reply guidance on separate lines

#### Scenario: Booking completes
- **WHEN** the booking confirmation notice is sent
- **THEN** its first line indicates an update and the time and calendar outcome are easy to scan
