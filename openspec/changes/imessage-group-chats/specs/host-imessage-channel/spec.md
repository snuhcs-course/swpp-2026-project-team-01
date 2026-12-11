## MODIFIED Requirements

### Requirement: No session for unlinked or group senders
Only a direct message from the sender of an active binding whose host may host SHALL reach a discussion or a command. A direct message from any other sender SHALL receive at most one fixed reply per sender per day that points to the authenticated web workspace and reveals no host state. A group conversation's messages SHALL never reach a host's session, discussion or command, a linked host's own messages included: while the deployment's iMessage group switch is off they SHALL receive nothing, and while it is on they SHALL be handled only as `imessage-group-chats` specifies. Outbound echoes, reactions and messages from any platform other than iMessage SHALL receive nothing.

#### Scenario: Unlinked sender asks for details
- **WHEN** an unlinked sender asks for a host's requests
- **THEN** no session is created, no private data is returned and at most one fixed reply is sent that day

#### Scenario: Group conversation
- **WHEN** the iMessage group switch is off and a linked host's sender writes in a group conversation that includes the line
- **THEN** nothing is processed and nothing is sent

#### Scenario: Group conversation with the switch on
- **WHEN** the iMessage group switch is on and a linked host's sender asks in a group for their requests
- **THEN** the message reaches only the group's own conversation, which has no tool that reads a host's requests, and no host detail is sent

#### Scenario: Message from another platform
- **WHEN** a message arrives through another platform enabled on the same Photon project, such as WhatsApp Business, even from a linked host's number
- **THEN** it is acknowledged, nothing is stored or processed and nothing is sent
