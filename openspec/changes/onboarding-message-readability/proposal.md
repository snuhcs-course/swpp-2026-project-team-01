# Proposal

Tracking issue: #541

## Why

The linked messenger onboarding still sends long paragraphs, switches language unexpectedly, and can ask for meeting mode or travel after the host has already answered. The booking and request notices now have clear markers, so setup should follow the same convention.

## What Changes

- Shorten the fixed calendar, hours, open-times and tutorial messages; separate the preview details, tutorial result and action onto readable lines.
- Use `❓` for an answer or approval, `🔔` for information, and `✅` for a completed save.
- Instruct the setup assistant to combine place, meeting-mode and travel answers across turns, avoid repeated questions, and keep the host's language.

## Capabilities

### Modified Capabilities

- `chat-workspaces`: linked messenger host setup presentation and replies.

## Impact

Shared iMessage and Telegram text, setup agent instructions and related tests. Booking availability, calendar roles and delivery behavior stay the same.
