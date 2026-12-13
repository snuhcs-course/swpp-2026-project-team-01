# Guest submission visibility

## Why
The receiving host currently sees identified guest requests before any time has been selected or agreed. The host's Requests list calls this Coordinating a time and opens a private calendar, making unfinished intake look actionable.

## What Changes
- Treat the first explicit proposal agreement as submission to the receiving host.
- Hide unsubmitted requests from receiving-host lists, detail reads, tools, decisions, dashboard requests and request-specific notices.
- Keep already-submitted requests visible during later changes, including confirmed meetings; preserve tutorials.
- Label ongoing time selection clearly and open the request calendar only when the host chooses Suggest a time.

## Capabilities
### Modified Capabilities
- `meeting-requests`: receiving-host visibility begins at first agreement.
- `chat-workspaces`: waiting guidance and explicit calendar entry.

## Impact
Shared host reads/authority checks, dashboard projection, notices and Requests UI. No schema change; immutable agreement history is the submission evidence. This supersedes early host review of unsubmitted intake, including automatic weekly-limit exception escalation. Guests without an available time must adjust their dates rather than silently exposing unfinished intake. See [meeting requests](../../specs/meeting-requests/spec.md) and [request accordion](../request-page-accordion/proposal.md).

Tracking issue: omitted under the user's instruction not to create issues for this work.
