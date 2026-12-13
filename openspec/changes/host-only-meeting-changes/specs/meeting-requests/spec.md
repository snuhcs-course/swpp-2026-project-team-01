## ADDED Requirements

### Requirement: Only the receiving host initiates meeting changes
After guest agreement or booking, only the receiving host SHALL initiate changes to that request. A guest SHALL withdraw the request or cancel the booked meeting, with explicit confirmation, and create a new request when they want different details. Guest web and agent interfaces SHALL NOT offer reopening. Guests SHALL still be able to give initial scheduling details and respond to a host-initiated change. Existing open changes SHALL remain usable.

#### Scenario: Guest attempts to reopen
- **WHEN** a guest invokes an agreement or booking change command, including through a stale client
- **THEN** the command refuses without changing the request or calendar event

#### Scenario: Host initiates a change
- **WHEN** the receiving host reopens a future booked meeting
- **THEN** the existing meeting stands while the guest responds and the host approves the replacement proposal

#### Scenario: Guest wants another time
- **WHEN** a guest asks to move an agreed or booked meeting
- **THEN** the assistant explains withdrawal or cancellation and a fresh request, and obtains explicit confirmation before cancelling
