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

### Requirement: Concise illustrated landing overview
The landing SHALL present three full-size illustrated feature rows: negotiation, travel context and booking approval. Its existing blue conversation demo SHALL also offer selectable examples explaining that guests see offered times rather than private calendar events or host rules, and a guest-side scheduling conversation reached from a host's booking link, labeled as the guest view, showing that no sign-up is needed, a time is offered in the guest's timezone, and approval is requested from the host only after the guest agrees. These examples SHALL share the existing demo area rather than add vertical sections. The full AI/MCP prompt section, copy action and `/SKILL.md` link SHALL remain visible below the setup steps, and the top AI link SHALL continue to scroll to it rather than expand an inline panel.

#### Scenario: Core illustrations stay large
- **WHEN** a visitor reads the feature overview
- **THEN** negotiation, travel context and booking approval each retain their existing large illustration, with no separate privacy or guest-access feature rows

#### Scenario: Privacy and guest access in the demo
- **WHEN** a visitor selects either new example in the blue demo
- **THEN** the corresponding conversation explains privacy or guest access within the existing demo area

#### Scenario: Prominent AI entry
- **WHEN** a visitor follows the top **Start with your AI agent** link
- **THEN** the page scrolls to the full AI/MCP section with its prompt, copy action and `/SKILL.md` link

#### Scenario: Guest uses the booking link without signing up
- **WHEN** a visitor selects the account-free guest example
- **THEN** it shows a labeled guest view in which Thyme welcomes the guest without sign-up, the guest asks for a meeting, and Thyme offers a local time and asks whether to seek host approval, rather than a host asking whether their guests need accounts
