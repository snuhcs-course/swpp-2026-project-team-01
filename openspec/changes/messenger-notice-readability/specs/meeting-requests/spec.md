## ADDED Requirements

### Requirement: Readable guest messenger notices
Fixed guest notices sent to a linked messenger SHALL mark updates that require a reply and separate the meeting details from the requested action. Information-only booking outcomes SHALL have a status marker. The notice SHALL retain the same facts and guest reply choices.

#### Scenario: Guest receives changed details
- **WHEN** the host proposes changed meeting details
- **THEN** the guest notice begins with an action marker and clearly asks for agreement or another request
