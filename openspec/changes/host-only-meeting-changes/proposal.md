# Host-only meeting changes

## Why
Guest-initiated reopening adds transitions between coordination and host approval that are difficult to predict in real use. Guests can withdraw or cancel and make a fresh request instead.

## What Changes
- Only the receiving host can reopen an agreed or booked meeting for changes.
- Guests can still supply initial details and respond to host suggestions, but cannot reopen an agreement or booking.
- Remove guest change actions and tools; preserve cancellation and withdrawal with explicit confirmation.

## Capabilities
### Modified Capabilities
- `meeting-requests`: restrict reopening to the receiving host.

## Impact
Shared commands, guest web actions, assistant and MCP tools, and scheduling guidance. No schema change. Existing open changes remain usable. See [current contract](../../specs/meeting-requests/spec.md) and [existing change design](../post-booking-changes/design.md).

Tracking issue: omitted at the user's explicit request.
