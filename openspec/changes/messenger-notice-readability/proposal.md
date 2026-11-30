# Proposal

Tracking issue: #516

## Why

Actual booking and request messages sent to iMessage and Telegram are dense paragraphs on a phone. A recipient cannot tell at a glance whether a reply is needed.

## What Changes

- Give fixed booking and request notices short, separated lines.
- Put a leading action marker on messages needing a reply or decision, and a status marker on information-only notices.
- Preserve references, exact proposal details, decision buttons and channel behavior.

## Capabilities

### Modified Capabilities

- `host-imessage-channel`: fixed host notice presentation, shared with Telegram.
- `meeting-requests`: fixed guest notice presentation.

## Impact

Fixed channel text and notice composition, related tests. No delivery or decision semantics change.
