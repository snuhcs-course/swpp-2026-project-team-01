# Spec Delta

## Purpose

Let a guest start a booking request from a host's shared page in a KakaoTalk 1:1 chat with Thyme.

## ADDED Requirements

### Requirement: Start in KakaoTalk
Where KakaoTalk is configured, a ready host's public page SHALL offer **Start in KakaoTalk**. It SHALL create the private draft, show Thyme's KakaoTalk ID, how to add Thyme as a friend, and a one-time code. Only that code arriving from a 1:1 KakaoTalk chat SHALL bind the chat to the draft. A request past its draft SHALL not accept a KakaoTalk code.

#### Scenario: Linked chat
- **WHEN** a guest adds Thyme and sends the displayed code in a 1:1 chat
- **THEN** the draft is linked to that chat, the page names the chat by its profile name, and Thyme asks for their name there

#### Scenario: Direct code screen
- **WHEN** a guest chooses **Start in KakaoTalk** and the private draft is ready
- **THEN** the page creates the KakaoTalk code and shows Thyme's ID, friend guide and code without a second button press
- **AND** if code creation fails or the guest cancels a pending code, the page offers a way to try again

#### Scenario: Group chat
- **WHEN** the code arrives in a group chat
- **THEN** no guest binding starts

### Requirement: Intake and conversation in KakaoTalk
The linked chat SHALL run the same name, email, Calendar and later steps as the iMessage start, and its later messages SHALL reach the requester discussion marked `[KakaoTalk]`. Replies SHALL go only to that chat.

#### Scenario: Purpose after Calendar
- **WHEN** the guest gives a name and email, skips Calendar and sends the meeting purpose
- **THEN** the request is identified with the Calendar step settled, and the purpose reaches the requester discussion

#### Scenario: Stop
- **WHEN** the guest sends `stop` in the chat
- **THEN** the binding ends, nothing more about the request goes to that chat, and updates continue by email
