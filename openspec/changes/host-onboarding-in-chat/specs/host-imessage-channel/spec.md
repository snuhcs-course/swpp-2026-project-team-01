## MODIFIED Requirements

### Requirement: Setup over iMessage
A linked host SHALL be able to finish setup in the linked conversation without opening `/app`. Sign-in, Google consent and protected fields SHALL stay browser steps; Thyme SHALL send a link for connecting Google Calendar that returns the host to the conversation. Linking SHALL send a welcome by where the host stands: a ready host is told what Thyme can do, a host without a usable Calendar gets the Calendar link, and any other host is told which calendar is used. Once the analysis settles, the service SHALL send the hours question once, with the suggested hours. When at least five counted meetings support it, that same message SHALL include a compact meeting-activity heatmap without an extra question; sparse and failed analyses SHALL omit it. Thyme SHALL then ask one place question that also asks how the host meets and travels, and ask again only for an answer that is missing. Thyme SHALL send the selected week's open slots and their place as one image with up to three highlighted recommendations, and ask whether to open the settings. Settings SHALL be saved only for the current settings review whose image was sent, by the host's clear words to the assistant or the exact `confirm <ref>` command, under the same checks as the web confirmation, and the reply SHALL carry the booking link.

#### Scenario: Welcome into setup
- **WHEN** a host with a usable grant who is not ready links a sender
- **THEN** the welcome says which calendar is used, and the hours question follows once the analysis settles

#### Scenario: Back from Google
- **WHEN** a linked host signs in with Google from Thyme's Calendar link
- **THEN** one message is queued to the linked conversation even if the sign-in is replayed, it does not claim Calendar was granted, and the browser returns to `/app`, which says Google Calendar is connected when the grant can use it

#### Scenario: Two questions
- **WHEN** the host answers the hours question and then "역삼역 근처, 대면이고 지하철로 다녀요"
- **THEN** Thyme sends the slot image followed by one message that summarizes the open times and asks whether to open them

#### Scenario: Slot image and link
- **WHEN** the host agrees to the slot image
- **THEN** the settings are saved and the reply carries the booking link

#### Scenario: Stale settings review
- **WHEN** the host sends `confirm <ref>` after the draft changed
- **THEN** nothing is saved and the reply names the current review's reference
