# Booked request details

## Why
Requests expands a booked sent request into obsolete webchat instructions rather than its confirmed meeting. Webchat has been removed from the guest flow, so this presentation misleads guests.

## What Changes
- Show confirmed meeting details for booked sent requests, including while a host-initiated change is open.
- Use the confirmed meeting title as the detail heading for both receiving hosts and guests; omit redundant Meeting/Booking labels and the What row.
- Replace archived chat and the request-page link with a receipt and explicit guest cancellation.
- Authorize sent receipt reads and cancellation by the signed-in requester account, including after the private link expires.

## Capabilities
### Modified Capabilities
- `chat-workspaces`: booked sent requests display meeting details in place.

## Impact
Requests UI, account-authorized receipt and cancellation routes, and shared cancellation validation. No schema change. Received host controls remain as specified by [host-only changes](../host-only-meeting-changes/proposal.md).

Tracking issue: omitted under the user's instruction not to create issues for this work.
