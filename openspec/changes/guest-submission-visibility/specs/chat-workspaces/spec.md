## ADDED Requirements

### Requirement: Explicit host calendar entry during guest time selection
A visible submitted request that is choosing a time SHALL say Waiting for guest to choose a time rather than Coordinating a time. When no proposal is current, its card SHALL explain that the guest is choosing and offer Suggest a time. The request decision calendar SHALL open only when the host explicitly opens the suggestion editor and SHALL close when that editor is closed.

#### Scenario: Wait for the guest
- **WHEN** the host expands a visible request that is choosing a time
- **THEN** the waiting guidance is shown without automatically opening a calendar or a Find times action

#### Scenario: Host offers a time
- **WHEN** the host chooses Suggest a time
- **THEN** the suggestion editor and calendar become visible and no suggestion is shared until explicitly submitted
