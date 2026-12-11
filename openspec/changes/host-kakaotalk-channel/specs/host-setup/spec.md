## ADDED Requirements

### Requirement: Reachable KakaoTalk web setup review
A host with an active KakaoTalk binding SHALL reach the current review on `/app` without replaying optional questions or being sent back to chat. It SHALL show the proposed settings, stated answers and current open-times preview. Missing required answers SHALL have edit actions and block confirmation. Calendar prerequisites SHALL retain precedence. Explicit confirmation SHALL accept only the stated answers shown and confirm the displayed revision and proposal hash.

#### Scenario: Return after four chat steps
- **WHEN** a KakaoTalk host follows the setup review link with a complete stated draft
- **THEN** the web shows the review, open-times preview and enabled confirmation button without asking optional questions again
- **AND** confirming saves the reviewed settings and makes the host ready

#### Scenario: Missing or changed answers
- **WHEN** the host reaches the review with a missing required answer or changes it in another session
- **THEN** the review names missing answers and offers their editors, or refreshes after a stale command without saving a newer proposal

### Requirement: Setup review survives external-browser sign-in
The setup review link SHALL use `/app?view=setup-review`. Google sign-in in an external browser SHALL preserve that fixed destination through consent renewal and failure retries, without KakaoTalk cookies. The link SHALL carry no sign-in credential or host identity. Review and preview SHALL load only the authenticated host's draft. An arbitrary query destination SHALL NOT choose the return.

#### Scenario: Signed out in KakaoTalk
- **WHEN** a host opens the review link in KakaoTalk, moves sign-in to the external browser and signs in with the linked Google account
- **THEN** the authenticated browser opens the current setup review directly
- **AND** the host can review and confirm without returning to KakaoTalk or locating the screen manually

#### Scenario: Sign-in cancelled or Calendar consent renewed
- **WHEN** a review sign-in is cancelled or requires another Calendar consent screen
- **THEN** its retry or renewed consent retains the fixed setup-review destination

#### Scenario: Private preview for the reviewed proposal
- **WHEN** the web requests an open-times preview
- **THEN** the service authenticates the host, checks the supplied proposal hash against that host's current proposal and serves a private uncached PNG
- **AND** a changed proposal or unavailable Calendar does not produce a misleading preview
