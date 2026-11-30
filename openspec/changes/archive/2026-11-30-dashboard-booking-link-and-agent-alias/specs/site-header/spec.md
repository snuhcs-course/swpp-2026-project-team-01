# Spec Delta

## MODIFIED Requirements

### Requirement: Settings sections

The host Dashboard SHALL show the host's current booking URL beneath its title in one labeled row. The URL control SHALL copy the full URL when clicked or tapped and show accessible success or failure feedback without adding a second line of visible status text. The adjacent edit control SHALL allow the host to change the handle. The host settings modal SHALL provide Availability, Preferences, and Connected apps as separate sections without repeating the booking URL. Connected apps SHALL group messaging, Google Calendar, and agents in distinct white cards. A host SHALL be able to switch sections without closing the modal, and existing account-settings deep links SHALL open the relevant Preferences section.

#### Scenario: Manage connected apps from settings

- **WHEN** a host opens the settings modal and selects Connected apps
- **THEN** Google Calendar, messaging connections, and connected agents appear inside the same settings modal

#### Scenario: Copy the host's booking link

- **WHEN** a ready host clicks or taps the URL in the single-row Dashboard control
- **THEN** the full current `/{handle}` URL is copied and the control confirms the result without a separate visible status line

#### Scenario: Open settings

- **WHEN** a host opens the settings modal
- **THEN** the modal starts with its section navigation and does not repeat the booking URL
