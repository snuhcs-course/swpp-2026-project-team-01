## ADDED Requirements

### Requirement: Guest decides a host's exact booked-meeting change
A verified host's shared change to a confirmed future meeting SHALL authorize exactly its checked proposal. Guest acceptance SHALL record agreement and reserve the replacement booking without a second host approval. Guest decline SHALL drop the change and retain the original event. Unverified or superseded proposals SHALL NOT inherit this authorization. Initial requests SHALL retain their normal host approval requirement.

#### Scenario: Accept a host change
- **WHEN** the guest accepts the current proposal written by the host's verified share
- **THEN** replacement booking begins once, the original event remains until replacement succeeds, and no second host approval is requested

#### Scenario: Decline a host change
- **WHEN** the guest declines that pending change
- **THEN** the request returns to booked with the original meeting and no provider cancellation

#### Scenario: Prevent repeated negotiation
- **WHEN** a host change is checking or waiting for the guest
- **THEN** neither side can rewrite scheduling terms or send a replacement proposal before a response; status reads and whole-meeting cancellation remain available

#### Scenario: Explain pending approval
- **WHEN** the host views a sent change awaiting the guest
- **THEN** its state says Waiting for guest approval of changes, one explanation says acceptance updates the meeting and decline keeps it, and no disabled approval or additional-change controls appear

#### Scenario: Use account authority
- **WHEN** the matched requester account accepts or declines the exact current change with a fresh revision and retry identity
- **THEN** that decision works independently of private-link expiry while other accounts cannot inspect or decide it

#### Scenario: Changed feasibility
- **WHEN** the shared time is no longer feasible when the guest accepts
- **THEN** no replacement is booked, the original meeting remains and the guest is told that the change could not be applied
