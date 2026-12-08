## MODIFIED Requirements

### Requirement: Channel offered by device
The linking card, the link step after sign-in and the landing's start before sign-in SHALL offer WhatsApp first on Android and iMessage first on iPhone, iPad and Mac, each with the other configured channels as a choice to use instead (WhatsApp on Apple devices), and on other devices first ask which app the host uses on their phone.

#### Scenario: Android host
- **WHEN** an Android host opens the link step
- **THEN** it offers **Connect WhatsApp** and no iMessage action

#### Scenario: Windows computer
- **WHEN** a host opens the linking card in a browser on Windows
- **THEN** it asks whether the host uses iMessage or WhatsApp before showing either channel's code
