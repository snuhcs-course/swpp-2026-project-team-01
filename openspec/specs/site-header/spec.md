# site-header Specification

## Purpose
Define persistent site chrome, direct host navigation, the settings modal's sections, and the product icon across the web app.

## Requirements

### Requirement: Persistent site header

Every web page that displays the Find Me a Time site header SHALL keep that header visible at the top while its own content scrolls. The header SHALL use an opaque white surface and a subtle bottom boundary. Page titles SHALL have clear spacing below it, and sticky subnavigation SHALL remain readable below it on narrow and wide screens.

#### Scenario: Scroll a document page

- **WHEN** a visitor scrolls the landing, sign-in, legal, host dashboard, or a guest entry page
- **THEN** the site header remains visible and content passes beneath its opaque background

#### Scenario: Scroll an application frame

- **WHEN** a host or guest scrolls content inside a viewport-height workspace or chat frame
- **THEN** its site header remains visible above the scroll area

### Requirement: Product icon

The browser favicon, shortcut icon, and Apple touch icon SHALL use the blue Thyme cat used by the site's live wordmark.

#### Scenario: Open the page in a browser

- **WHEN** the browser requests the site's icon metadata
- **THEN** all three icon relations identify the blue Thyme cat image

### Requirement: Direct host navigation

The host header SHALL show direct icon controls for the other host destination, Settings, and Sign out, without requiring a hamburger menu. The Dashboard SHALL show Requests; Requests SHALL show Dashboard. Each control SHALL have an accessible name and reveal its text label on mouse hover. A pending request count SHALL remain visible on the Requests control.

#### Scenario: Navigate between host pages

- **WHEN** the host is on Dashboard and selects Requests, or is on Requests and selects Dashboard
- **THEN** the corresponding page opens using a directly visible header icon

#### Scenario: Discover an icon's meaning

- **WHEN** a person hovers or focuses a host header icon
- **THEN** the control's text label is available and its purpose is conveyed to assistive technology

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
