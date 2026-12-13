## MODIFIED Requirements

### Requirement: KakaoTalk group invitation guide

The Dashboard's **How to invite** action SHALL open a dialog showing Thyme's cat, its configured KakaoTalk ID with a copy action and accessible result feedback, and steps to add and invite Thyme to a KakaoTalk group and mention it with the meeting's purpose and preferred date range. The dialog SHALL be dismissible without changing meeting state. When the group flow is available, a fixed link in the host's first-save messenger reply SHALL open the same dialog directly, preserving that destination through Google sign-in if needed.

#### Scenario: Open and copy the ID
- **WHEN** a host opens the guide and selects **Copy ID**
- **THEN** the configured KakaoTalk ID is copied, or a copy failure is announced, and no meeting is created

#### Scenario: Dismiss the guide
- **WHEN** a host closes the guide by its close control or Escape
- **THEN** the Dashboard remains in place and focus returns to **How to invite**

#### Scenario: Follow the group guide link from the messenger

- **WHEN** a host follows the first-save group guide link while signed in or signs in after following it
- **THEN** the Dashboard opens its existing group invitation guide automatically
