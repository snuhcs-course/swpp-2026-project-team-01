# Spec Delta

## Purpose

Let a guest connect iMessage from a host's shared page and complete the ordered guest intake and scheduling conversation in that linked chat.

## ADDED Requirements

### Requirement: Link before identity
A ready host's public page SHALL let a guest start a private draft and send a request-owned one-time code from iMessage without first entering a name or email. Only a valid code arriving from a direct iMessage conversation SHALL bind its sender to that draft. A retry SHALL not create a second draft or binding.

#### Scenario: Connected start
- **WHEN** a guest opens a ready host's shared page and sends the displayed code from Messages
- **THEN** one private draft is linked to that sender and Thyme asks for their name in that conversation

#### Scenario: Invalid code
- **WHEN** the code expired, came from another channel, or arrived in a group
- **THEN** no guest binding or identity step starts

### Requirement: Preserve guest message order
The linked conversation SHALL ask for the guest's name, then email, then offer the Calendar step, then ask for meeting purpose and preferred times. The private booking link SHALL be emailed only after the email is supplied. Calendar consent SHALL use the browser; a guest SHALL be able to skip it in iMessage. The later details, time selection, proposal agreement and outcome SHALL use the same request rules as the web conversation.

#### Scenario: Identity and Calendar
- **WHEN** a linked guest replies with a name and then a valid email
- **THEN** the draft becomes an identified request, the private booking link is emailed to that address, and the next message offers Calendar connection or skip

#### Scenario: Skip Calendar
- **WHEN** the guest explicitly skips Calendar in iMessage
- **THEN** the Calendar step is settled for that request and Thyme asks what the meeting is for

#### Scenario: Connect Calendar
- **WHEN** the guest opens the emailed private link and connects Calendar
- **THEN** the grant applies only to that request and the next iMessage turn continues at the meeting-purpose step

#### Scenario: Later scheduling
- **WHEN** the guest supplies details, chooses a current time and explicitly agrees in iMessage
- **THEN** the same validation, revision and host-approval rules as web intake apply

### Requirement: Start by text
While SMS is configured and its gateway is healthy, the ready host's Messages handoff SHALL offer an **Android · SMS** flag. It SHALL show the SMS consent before any code, then the code to text to the SMS number. An SMS code arriving for that draft SHALL bind the number and run the same name, email, Calendar and later steps by text. A draft SHALL accept no other messenger code.

#### Scenario: Text start
- **WHEN** a guest chooses Start in Messages then Android · SMS, ticks the consent and texts the displayed code
- **THEN** the draft is linked to that number and Thyme asks for their name by text, then their email, then offers Calendar or skip

#### Scenario: Gateway down
- **WHEN** the SMS gateway has not been seen within its stale window
- **THEN** the handoff offers no Android · SMS flag

#### Scenario: Purpose after Calendar
- **WHEN** a guest who skipped Calendar answers with the meeting purpose, in iMessage or by text
- **THEN** the answer reaches the requester discussion

### Requirement: Recover safely
The private booking page SHALL retain Calendar, status and web continuation for the same request. Unlinking iMessage SHALL stop later sender messages from reaching it. An incomplete draft SHALL remain private and expire under the existing draft lifetime.

#### Scenario: Unlinked sender
- **WHEN** a guest unlinks iMessage and writes again
- **THEN** the message does not enter that request's discussion

### Requirement: Compact public messenger entry
The public host page SHALL offer one **Start in Messages** action for iMessage and SMS and SHALL NOT offer web-onboarding buttons on the landing or messenger handoff. AI agent instructions SHALL be collapsed initially and visually secondary. The handoff SHALL show iMessage and Android · SMS flags when SMS is available; SMS SHALL retain its explicit consent. Existing private booking pages and Google returns SHALL remain usable.

#### Scenario: Change messaging app
- **WHEN** an unlinked guest switches between the iMessage and Android · SMS flags
- **THEN** the same private draft is retained, any previous pending code is cancelled before the new channel appears, and SMS requires consent before creating its code

#### Scenario: Connected or busy messenger
- **WHEN** a messenger is connected or a linking command is in progress
- **THEN** channel switching is unavailable and cannot unlink the connected messenger

#### Scenario: SMS unavailable
- **WHEN** SMS is not configured or the gateway is unhealthy
- **THEN** the Messages action opens iMessage without an Android · SMS flag

#### Scenario: Direct iMessage number entry
- **WHEN** an unlinked guest opens the Messages handoff or switches back to its iMessage flag
- **THEN** the mobile number form is shown without a separate Connect iMessage action, and Next appears at the right beneath the consent on phone and desktop widths, without Cancel
- **AND** a link code is created only after the guest submits a valid number

#### Scenario: Messenger handoff controls
- **WHEN** a guest views either the iMessage or Android · SMS flag on the Messages handoff
- **THEN** the card starts without a horizontal rule, Back has a left arrow and a visible primary-color outline, and neither flag shows Cancel during entry or while its code waits for a message
- **AND** the Android · SMS code action is right-aligned, like the iMessage Next action

### Requirement: Compact entry consent
The guest SMS start SHALL show a short, unticked consent checkbox, policy links, STOP opt-out and the encryption and carrier-rate notice before the code action. The complete, unchanged versioned consent text SHALL remain available in an initially closed **SMS consent details** disclosure. Creating a code SHALL still require the checkbox.

#### Scenario: Read full consent
- **WHEN** the guest expands SMS consent details
- **THEN** the complete versioned consent text is readable without leaving the same screen
