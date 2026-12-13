# Host change draft flow

## Why
Change meeting currently reopens a booked request before the host edits anything. Dismiss suggestions removes only the pending suggestion, leaving the request negotiating and the host on an unrelated proposal/calendar screen.

## What Changes
- Web Change meeting opens a private editor without reopening the request.
- Saving a pending suggestion preserves the booked meeting state; sharing atomically starts the existing checked change flow.
- Discarding a draft returns to the original booking receipt and closes the editor/calendar.
- Safely recover legacy unshared host openings only when no intervening request revision or proposal change occurred.

## Capabilities
### Modified Capabilities
- `meeting-requests`: separate a private host draft from a shared booking change.

## Impact
Host request cards and editor transitions, shared suggestion commands and bounded booked-host authorization. Existing shared changes, calendar patches, cancellation and guest agreement remain the existing lifecycle. No schema change or live data rewrite. See [post-booking changes](../post-booking-changes/design.md) and [host-only changes](../host-only-meeting-changes/proposal.md).

Tracking issue: omitted under the user's instruction not to create issues for this work.
