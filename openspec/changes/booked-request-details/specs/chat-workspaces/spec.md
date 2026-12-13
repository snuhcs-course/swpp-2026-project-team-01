## ADDED Requirements

### Requirement: Booked sent requests show meeting details
A signed-in account that sent a booked request SHALL see its confirmed meeting details when expanding that request in Requests. A standing confirmed meeting SHALL remain visible while the host changes it. Requests SHALL NOT show the archived requester webchat or an Open the request page link for these meetings. The guest SHALL only be offered cancellation before the meeting starts, with explicit confirmation. The receiving host SHALL retain its authorized change and cancel controls.

#### Scenario: Expand a booked sent request
- **WHEN** the verified requester account expands a booked sent request
- **THEN** it sees the confirmed title, time, duration, participants, place or meeting link, and no old chat, change action, host-only calendar URL or request-page link

#### Scenario: Cancel through account authority
- **WHEN** the matched requester account confirms cancellation with the current revision and a retry identity
- **THEN** the meeting is cancelled with requester cancellation notices and normal provider cleanup, even if its private booking link expired

#### Scenario: Reject another account
- **WHEN** an unrelated account reads or cancels a sent meeting
- **THEN** no receipt is disclosed and no state changes

#### Scenario: Preserve the standing meeting
- **WHEN** a host-initiated change is open on a sent request with a confirmed booking
- **THEN** expanding it shows the standing meeting details rather than a webchat or a separate request page

### Requirement: Confirmed accordion headings name the meeting
Both receiving-host and guest meeting accordions SHALL use the confirmed meeting title as the detail heading instead of Booked. The confirmed detail card SHALL omit the Meeting/Booking eyebrow label and the duplicate What row. The existing confirmation badge and audience-authorized actions SHALL remain available. A missing title SHALL use Meeting details. Receipts outside these accordions SHALL retain their existing title information.

#### Scenario: Read a confirmed meeting in either role
- **WHEN** a host or guest expands a confirmed meeting titled Eat pizza
- **THEN** Eat pizza is the detail heading, no Meeting/Booking eyebrow or What row is shown, and time, people, place and authorized actions remain
