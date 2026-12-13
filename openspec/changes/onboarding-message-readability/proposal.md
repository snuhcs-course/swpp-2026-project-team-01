# Proposal

Tracking issue: #541

## Why

The linked messenger onboarding still sends long paragraphs, switches language unexpectedly, and can ask for meeting mode or travel after the host has already answered. The booking and request notices now have clear markers, so setup should follow the same convention.

## What Changes

- Shorten the fixed calendar, hours, open-times and tutorial messages; separate the preview details, tutorial result and action onto readable lines.
- Use `❓` for an answer or approval, `🔔` for information, and `✅` for a completed save.
- Instruct the setup assistant to combine place, meeting-mode and travel answers across turns, avoid repeated questions, and keep the host's language.
- Name the preview as booking availability, separate the host's preference summary from the week, explain a next-week fallback accurately, and refer to the image when describing its shading.
- Shorten the Korean first-save sharing and tutorial copy. When group room meetings are available, link the first-save reply to the Dashboard's existing invitation guide and open that dialog after sign-in.
- Limit the web sample tutorial to approve and decline. Both finish the sample, show a clear web receipt, and send the linked host the same completion message.

## Capabilities

### Modified Capabilities

- `chat-workspaces`: linked messenger host setup presentation and replies.
- `meeting-requests`: sample tutorial decisions and completion.
- `site-header`: a fixed Dashboard guide link opens the existing group invitation dialog.

## Impact

Shared linked-messenger text, setup agent instructions, the Dashboard guide entry point, fixed sign-in return and related tests. Booking availability, calendar roles and relay behavior stay the same.
