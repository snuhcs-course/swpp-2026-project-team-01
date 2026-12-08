## MODIFIED Requirements

### Requirement: Host review audience
The host account SHALL have one assistant discussion and runtime session retained as its currently linked messenger changes among iMessage, WhatsApp and KakaoTalk. The existing one-active-binding-per-host constraint SHALL remain. Requests SHALL be addressed as data by ref, without per-request host-review sessions. The tool set SHALL cover request listing/details, schedule/image, settings, decisions, suggestions, guest questions and exceptions; unfinished setup SHALL be handled in the same session. Every tool SHALL recheck actor, generation and target authority.

#### Scenario: Host asks the assistant to approve
- **WHEN** a turn not authorized as the host's linked messenger input asks to approve
- **THEN** no approval is recorded through messenger tools; the host can use the existing web decision card

#### Scenario: Host review session of another request
- **WHEN** the account assistant reads a received request by ref
- **THEN** it returns the host projection only if that account owns it, without disclosing another host's request existence

#### Scenario: Several linked channels
- **WHEN** the host asks about a received request in KakaoTalk, changes the active binding to WhatsApp, and asks for their schedule
- **THEN** both inputs continue the same account session, turns are ordered at account scope, and each reply returns through its input's authorized channel

#### Scenario: Host settings or setup after a request notice
- **WHEN** a host asks to read or change settings, or continue unfinished setup, after any request notice
- **THEN** the same account tool set handles it using the existing settings and setup commands without switching discussion
