# Guest decision completes host booking changes

## Why
A host who sends a change to an already confirmed meeting is asked to approve it again after guest agreement. The waiting screen repeats itself, calls this choosing a time and permits another change while the first one is unanswered.

## What Changes
- The verified host share of an exact checked change is the host's authorization for that version. Guest acceptance proceeds directly into the existing replacement-booking job; initial requests still require host approval.
- Guest decline keeps the original confirmed meeting. Guest account details offer explicit accept/decline actions, including after a private link expires.
- Freeze further scheduling edits while a host change is checking or awaiting a response. Preserve whole-meeting cancellation.
- Show one waiting explanation, the correct approval-of-changes label, and no disabled approval or new-change buttons to the host.

## Capabilities
### Modified Capabilities
- `meeting-requests`: exact host-share authorization followed by guest decision.

## Impact
Shared agreement/reservation logic, account-authorized guest decision routes, guest tools and instructions, host/guest Requests projections and controls. No schema change: authorization is tied to the shared draft's proposal and verified host command outcome. No live data rewrite.

Tracking issue: omitted at the user's explicit request.
