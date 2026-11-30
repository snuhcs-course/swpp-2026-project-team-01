# conversation-access Specification

## Purpose

Keep runtime conversations and scheduling tools accessible only to the verified participant and intended discussion audience, including after reconnect and revocation.

## Requirements

### Requirement: Authorized runtime access
The service SHALL verify the actor, resource, audience and current grant before creating, reading, listing, streaming or mutating a conversation. A runtime session identifier SHALL not grant access.

#### Scenario: Another participant supplies a session ID
- **WHEN** a host or requester supplies another participant's runtime session identifier
- **THEN** no history, stream or action is exposed and no model work begins

#### Scenario: Revoked continuation
- **WHEN** a participant's grant is revoked before a continuation or tool call
- **THEN** the operation is denied even if the runtime previously accepted that participant

### Requirement: Separate discussion audiences
The account assistant and each requester discussion for a guest without an account SHALL use separate authorized contexts. The account assistant SHALL access received requests as their host and account-associated sent requests through the requester projection only. A tool that an audience must not use SHALL NOT be registered in that audience's context, so that instructions are never the only barrier; a shared tool SHALL derive the actor from the verified session and return only that audience's projection. The requester discussion's history SHALL be readable only by that request's requester: no host route, view or tool SHALL read it. The account session SHALL NOT import requester discussion histories or another host's private memory. Separate authorized audiences SHALL NOT merge their histories or memory.

#### Scenario: Host asks for the requester conversation
- **WHEN** a host, or the assistant in an account assistant session, asks for the requester's conversation with the assistant
- **THEN** no route, view or tool returns it, and the host sees only the host projection of the request

#### Scenario: Requester asks for host data
- **WHEN** a requester session asks the assistant for the host's calendar contents, rules or exception reasons
- **THEN** no tool able to read them exists in that context, nothing is read, and the assistant answers within the requester projection

### Requirement: Recovery preserves application authority
Stream replay, runtime restart and repeated tool execution SHALL recover committed state without generating new approval or repeating committed commands. Failed model operations SHALL leave saved scheduling policy unchanged.

#### Scenario: Tool result lost after commit
- **WHEN** the runtime retries a tool after its command committed but the result was lost
- **THEN** current access is checked and the saved idempotent result is returned without another effect

### Requirement: Explicit terminal runtime recovery
A currently authorized participant SHALL be able to explicitly recover a confirmed failed runtime for the same logical conversation. Recovery SHALL require trusted terminal evidence and an exact observed generation. Missing, timed-out, active, or uncertain runtime state SHALL NOT authorize replacement. Closed resources and revoked authority SHALL remain denied.

#### Scenario: Existing authentication failure
- **WHEN** an authorized participant requests recovery after a recorded model authentication failure, including one predating this feature
- **THEN** the service creates at most one successor for the same conversation and preserves its host, request and audience

#### Scenario: Uncertain runtime state
- **WHEN** inspection times out, no session can be resolved without terminal evidence, or the observed generation has changed
- **THEN** recovery creates no successor and returns a safe unavailable or stale result

#### Scenario: Concurrent or repeated recovery
- **WHEN** participants concurrently recover the same failed generation, or retry after a lost response
- **THEN** one durable transition wins, exact retries return its status and stale or changed requests cannot replace the successor

### Requirement: Recovery fences retired execution
Retired runtime generations SHALL NOT perform new model work, tool operations, delivery or settlement. The service SHALL recheck current generation and participant authority under the relevant transaction locks and after asynchronous reads. Recovery SHALL NOT extend original grants or create scheduling decisions.

#### Scenario: Old tool resumes after recovery
- **WHEN** an old runtime attempts a tool, model reservation, delivery or settlement after its generation is retired
- **THEN** the operation is denied without changing domain state or the successor's work

#### Scenario: Revocation during recovery
- **WHEN** a credential expires or is revoked while terminal inspection or a recovery lock is pending
- **THEN** recovery is denied and no successor gains that credential's authority

### Requirement: Recovery preserves accepted work and history
Recovery SHALL preserve accepted input identities, exact retry fingerprints, prior tool results and all authorized conversation history. Pending work SHALL retain its original authority and budgets. Completed inputs SHALL NOT be executed again. Historical stream cursors SHALL remain meaningful without exposing raw runtime IDs or mixing audiences.

#### Scenario: Pending input after terminal failure
- **WHEN** recovery finds input accepted after the prior runtime failed
- **THEN** eligible pending input continues with its original message and retry identity, while expired authority cannot be renewed through recovery

#### Scenario: History and cursor continuation
- **WHEN** an authorized browser or agent reads history across a recovered generation, including with a pre-recovery cursor
- **THEN** prior permitted history and subsequent output appear in order without duplicate committed output, private cross-audience data or dropped history

#### Scenario: Committed tool result before failure
- **WHEN** a continued input repeats an operation that committed before runtime failure
- **THEN** current authority is rechecked and the saved result is reused without a second effect or fabricated approval

### Requirement: Host review audience
The host account SHALL have one assistant discussion and runtime session retained as its currently linked messenger changes among iMessage, WhatsApp, Telegram and KakaoTalk. The existing one-active-binding-per-host constraint SHALL remain. Requests SHALL be addressed as data by ref, without per-request host-review sessions. The tool set SHALL cover request listing/details, schedule/image, settings, decisions, suggestions, guest questions and exceptions; unfinished setup SHALL be handled in the same session. Every tool SHALL recheck actor, generation and target authority.

#### Scenario: Host asks the assistant to approve
- **WHEN** a turn not authorized as the host's linked messenger input asks to approve
- **THEN** no approval is recorded through messenger tools; the host can use the existing web decision card

#### Scenario: Host review session of another request
- **WHEN** the account assistant reads a received request by ref
- **THEN** it returns the host projection only if that account owns it, without disclosing another host's request existence

#### Scenario: Several linked channels
- **WHEN** the host asks about a received request in Telegram, changes the active binding to WhatsApp, and asks for their schedule
- **THEN** both inputs continue the same account session, turns are ordered at account scope, and each reply returns through its input's authorized channel

#### Scenario: Host settings or setup after a request notice
- **WHEN** a host asks to read or change settings, or continue unfinished setup, after any request notice
- **THEN** the same account tool set handles it using the existing settings and setup commands without switching discussion

### Requirement: Host discussions only in the messenger
The host account discussion SHALL be opened and continued only from its linked messengers or an explicitly authorized local evaluation entry. The website SHALL mount no route that sends a host message, reads a host discussion's state or history, or recovers a host discussion. The conversation functions and their HTTP adapter MAY remain as server code; a host request scope given to that adapter SHALL be refused before any discussion is read, created, sent to or recovered, and SHALL NOT be answered from the setup discussion.

#### Scenario: Browser calls a host chat route
- **WHEN** a signed-in host's browser posts a message to, or reads the state, history or recovery of, a host discussion on the website
- **THEN** no such route exists, so nothing is sent, read or recovered

#### Scenario: Adapter names a request
- **WHEN** a request to the host chat adapter names a request, even the host's own
- **THEN** it answers `400 request_scope_unsupported`, no request discussion is created or read, and nothing reaches the setup discussion

#### Scenario: Messenger message about setup or a request
- **WHEN** a linked host writes in their messenger about setup or about a request
- **THEN** the message continues the same account discussion with ref-addressed tools and no request selection

### Requirement: Sent requests within the account assistant
An account holder SHALL read and act on their verified account-associated sent requests in the same account conversation through the requester projection. This SHALL NOT expose the receiving host's private schedule, settings, ledger, memory or requester conversation history. A typed contact email SHALL NOT establish account ownership. A messenger sender linked to the account is a verified identity: a request of another host whose guest link the same sender holds SHALL become the account's sent request when that sender next writes. Guests without an account SHALL retain per-request requester sessions on web, email and messenger.

#### Scenario: Host is also a guest
- **WHEN** an account holder asks for their sent request's current times and their own schedule
- **THEN** one account conversation reads that request as its requester and the account's own schedule as its owner

#### Scenario: Linked sender holds a guest link
- **WHEN** a sender linked to a host account also holds a guest link to another host's request and sends a message
- **THEN** the message goes to the account conversation, that request is listed among the account's sent requests, and a request the account itself hosts is not

#### Scenario: Wrong direction
- **WHEN** the account tries to approve its sent request as the receiving host
- **THEN** the action is denied and no receiving-host private data is returned

#### Scenario: Anonymous requester
- **WHEN** a guest without an account continues by web, email or messenger
- **THEN** their existing per-request session and tools remain scoped to that request, with no host-private memory, ledger, schedule or cross-request access
