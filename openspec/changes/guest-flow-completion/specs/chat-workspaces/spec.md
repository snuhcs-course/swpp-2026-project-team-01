## MODIFIED Requirements

### Requirement: Contextual artifacts and actions
The website SHALL present draft changes, calendar choices, candidate times, current proposals, and decision status as reviewable artifacts in the relevant conversation. For guests, every card SHALL appear inside the conversation thread at the point it is needed and remain in its history; an answered card SHALL become the guest's own reply with its **Change** where changing is allowed. The guest's current request summary and creation email line SHALL be in a panel opened by **View request details** that stays closed until the guest opens it. The panel SHALL show only the latest selected or agreed time, SHALL NOT list earlier time versions, and SHALL NOT include a timezone-changing control or privacy footer. Time displays SHALL retain their date-specific timezone offsets. Available actions SHALL be labeled, keyboard-operable buttons adjacent to the artifact and SHALL invoke the authorized commands with current revisions. A guest MAY also make their own decisions in words, which the assistant records only through the same commands.

The guest thread SHALL keep answered cards in chronological history. An open action card SHALL stay at the conversation position where it first appears while it remains open; later messages SHALL appear after it rather than moving it to the end. When timestamps from request records and discussion events differ, placement SHALL keep an entry from splitting a guest message from the assistant response to that message. Reopening an action SHALL place it at the point it is reopened.

The fixed meeting question SHALL follow the settled Calendar step and any host-settings choice that precedes it. Its position SHALL use the time the Calendar step was settled, not the earlier request-identification time.

#### Scenario: Review a candidate
- **WHEN** a requester receives feasible candidate times
- **THEN** the times appear in a conversation artifact with a select action and enough date, time, timezone, and duration detail to identify the choice

#### Scenario: Confirm a proposal
- **WHEN** the exact current proposal awaits requester agreement or host approval
- **THEN** the appropriate audience sees its own explicit decision button beside that proposal, and the host's decision is never recorded from message text

#### Scenario: Stale artifact
- **WHEN** a decision artifact refers to a superseded revision
- **THEN** the action is unavailable or rejected, the current artifact is shown, and no stale decision is saved

#### Scenario: Guest identity in the thread
- **WHEN** a guest opens the web start
- **THEN** the identity card appears in the thread under the two fixed messages, and no identity form is shown elsewhere on the page

#### Scenario: Answered step in the thread
- **WHEN** a guest answers the Calendar step
- **THEN** the thread shows their answer as their own reply with **Change**, and **Request details** lists it

#### Scenario: Open action stays in its original position
- **WHEN** a guest leaves an action card open and sends another message
- **THEN** the card stays where it first appeared and the new message follows it
- **AND** the card does not split a guest message from the assistant reply to that message

#### Scenario: Meeting question follows Calendar
- **WHEN** the guest has completed Calendar and any offered host-settings choice
- **THEN** the meeting question appears after those completed steps in the thread

#### Scenario: Current time in request details
- **WHEN** the guest opens **View request details** after selecting or agreeing to multiple versions of a time
- **THEN** the panel shows only the latest time summary, with previous versions remaining in the conversation history
- **AND** the panel has no timezone-changing control or privacy footer
