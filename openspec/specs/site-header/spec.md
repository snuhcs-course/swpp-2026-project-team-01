# site-header Specification

## Purpose
Define persistent site chrome, direct host navigation, the settings modal's sections, and the product icon across the web app.

## Requirements

### Requirement: Persistent site header

Every web page that displays the Find Me a Time site header SHALL keep that header visible at the top while its own content scrolls. The header SHALL use the opaque canvas colour and a subtle bottom boundary. Page titles SHALL have clear spacing below it, and sticky subnavigation SHALL remain readable below it on narrow and wide screens.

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

The host settings modal SHALL show the host's current booking URL in a top row when setup is ready and copy it to the clipboard when clicked, with success or failure feedback. Below that row, without an extra blank strip, it SHALL provide Availability, Preferences, and Connected apps as separate sections inside one modal. Connected apps SHALL group messaging, Google Calendar, and agents in distinct white cards. A host SHALL be able to switch sections without closing the modal, and existing account-settings deep links SHALL open the relevant Preferences section.

#### Scenario: Manage connected apps from settings

- **WHEN** a host opens the settings modal and selects Connected apps
- **THEN** Google Calendar, messaging connections, and connected agents appear inside the same settings modal

#### Scenario: Copy the host's booking link

- **WHEN** a ready host opens the settings modal and clicks the booking URL in its top row
- **THEN** the current booking URL is copied and the modal confirms the result
