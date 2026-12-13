# Spec Delta

## ADDED Requirements

### Requirement: Dashboard entry to KakaoTalk group scheduling
When KakaoTalk room meetings are enabled on the active Mac relay and the account is configured, the host Dashboard SHALL show a **Plan with a group** row directly below the booking link. The row SHALL match the booking link's width and offer **How to invite**. It SHALL be absent when that room flow is unavailable.

#### Scenario: Group flow available
- **WHEN** a host opens the Dashboard with the KakaoTalk account configured, the Mac relay active, and room meetings enabled
- **THEN** the labeled row and its invitation action appear below the booking link

#### Scenario: Group flow unavailable
- **WHEN** the KakaoTalk account is unconfigured, the phone relay is active, or room meetings are switched off
- **THEN** the Dashboard does not offer the group invitation action

### Requirement: KakaoTalk group invitation guide
The Dashboard's **How to invite** action SHALL open a dialog showing Thyme's cat, its configured KakaoTalk ID with a copy action and accessible result feedback, and steps to add and invite Thyme to a KakaoTalk group and mention it with the meeting's purpose and preferred date range. The dialog SHALL be dismissible without changing meeting state.

#### Scenario: Open and copy the ID
- **WHEN** a host opens the guide and selects **Copy ID**
- **THEN** the configured KakaoTalk ID is copied, or a copy failure is announced, and no meeting is created

#### Scenario: Dismiss the guide
- **WHEN** a host closes the guide by its close control or Escape
- **THEN** the Dashboard remains in place and focus returns to **How to invite**
