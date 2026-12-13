# Proposal

Tracking issue: [#722](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/722).

## Why

A new host can receive calendar and hours tutorial messages before Thyme introduces itself. The first conversation must introduce Thyme and ask for the language in English, then start setup only after the answer.

## What Changes

- Send “Hi, I'm Thyme, your scheduling assistant. I'll help you set up your meeting availability.” followed by “Which language would you like me to use? English or 한국어?”
- Hold automatic setup prompts and Google-return continuation while a new conversation awaits language choice.
- Accept English/Korean language choices, retain the first accepted input as the choice, and continue setup in that language without another greeting.
- Preserve configured hosts and conversations already underway.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `host-imessage-channel`: introduction and language choice precede new host setup on linked messaging channels.

## Impact

Linked welcome, Google return, analysis completion, inbound host routing, fixed-reply language and host setup instructions. No relay or database schema changes. Refines the initial sequence of [host-onboarding-in-chat](../host-onboarding-in-chat/proposal.md) and the [host onboarding UX](../../../documentations/user_experience/05_host_onboarding_flow.md); its calendar-first prompts now follow language choice.
