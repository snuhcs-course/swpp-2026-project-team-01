## ADDED Requirements

### Requirement: Introduction and language before new host setup
A never-configured host with no accepted conversation input SHALL receive the English introduction “Hi, I'm Thyme, your scheduling assistant. I'll help you set up your meeting availability.” followed by an English language question offering English and Korean. Calendar roles, tutorial overview and hours prompts SHALL wait for the host's choice, including when analysis finishes or Google consent returns first. An unrecognized reply SHALL repeat only the language question and start no model turn. The supported choice SHALL become the first accepted conversation input and subsequent onboarding SHALL use that chosen language without repeating the introduction. The service SHALL send the calendar step (1/4) in that language before the hours step (2/4). A completed analysis SHALL queue the hours question once, and the language-choice model turn SHALL NOT send another hours question. Configured hosts and existing conversations SHALL continue without a new language gate.

#### Scenario: Background analysis finishes first
- **WHEN** the host links and the calendar analysis finishes before a language is chosen
- **THEN** only the introduction and language question are sent and the hours question remains unsent

#### Scenario: Korean named in English
- **WHEN** a new host replies “Korean”
- **THEN** the choice starts setup with the Korean calendar step (1/4), followed by at most one Korean hours question (2/4), without an English or bilingual repeat greeting

#### Scenario: Unknown reply and Google return
- **WHEN** an awaiting host sends a non-choice reply or returns from Google
- **THEN** no tutorial or calendar/hours prompt bypasses the language question

#### Scenario: Existing host
- **WHEN** a host has saved settings or already has accepted conversation input
- **THEN** linking and subsequent messages retain their existing behavior
