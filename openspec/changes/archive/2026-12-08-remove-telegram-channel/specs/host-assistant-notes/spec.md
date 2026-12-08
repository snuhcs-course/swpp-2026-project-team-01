## MODIFIED Requirements

### Requirement: Setting the notes in setup, Settings and in words

The service SHALL ask for the notes as the last, optional step of host setup, which the host can answer with notes, with none, or skip for now. The setup review SHALL show the notes with Edit, and Settings SHALL show and save them. The host's assistant SHALL save the notes from the host's words, on the web and in the host's linked iMessage or WhatsApp conversation, by sending the whole notes after the change, and SHALL NOT add anything the host did not say.

#### Scenario: Setup asks last and allows a skip

- **WHEN** a host has answered every other setup step and has not answered the notes step
- **THEN** the notes step is the open card
- **AND** Skip for now moves on to the review without saving anything

#### Scenario: A preference stated in the linked messenger

- **WHEN** a host writes "투자 상담은 30분으로 해줘" in their linked messenger
- **THEN** the assistant saves the notes with that preference added to the existing notes
- **AND** no setting changes
