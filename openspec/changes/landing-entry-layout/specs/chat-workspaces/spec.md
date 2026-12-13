## ADDED Requirements

### Requirement: Compact public landing entry choices
The default public landing SHALL show **Continue with Google** without the Google permission explanation beneath it. It SHALL group **Connect with KakaoTalk**, when configured, and **Start with your AI agent** as secondary links on one row when space permits, with no repeated “Or” prefix. At phone widths the links MAY stack, with readable labels and reachable touch targets. Google SHALL retain `/auth/sign-in`, KakaoTalk SHALL retain `/?flow=kakaotalk`, and the agent link SHALL retain `#agent`. Messaging handoff screens SHALL retain their existing Google permission explanation.

#### Scenario: Default landing
- **WHEN** a visitor opens `/` with KakaoTalk configured on a wide screen
- **THEN** the Google button has no permission reason, and the KakaoTalk and AI-agent links appear together on one row with their existing destinations

#### Scenario: Phone entry choices
- **WHEN** a visitor opens the landing on a phone
- **THEN** the alternative links remain readable and reachable without horizontal scrolling or a repeated “Or” prefix

#### Scenario: KakaoTalk unavailable
- **WHEN** KakaoTalk is not configured
- **THEN** only the AI-agent alternative appears, with no orphan separator

#### Scenario: Messaging handoff to Google
- **WHEN** a messaging-first visitor reaches the Google handoff
- **THEN** the Google permission explanation remains beneath the Google button
