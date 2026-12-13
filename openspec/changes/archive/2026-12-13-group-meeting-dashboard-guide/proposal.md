# Proposal

Tracking issue: [#737](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/737)

## Why

Hosts have said that group scheduling is hard to discover from the web Dashboard. The KakaoTalk room flow already exists, but the Dashboard only exposes the individual booking link.

## What Changes

- Add a compact **Plan with a group** row directly below the Dashboard booking link when KakaoTalk room meetings are available.
- Open a **How to invite** dialog that shows Thyme's cat, the configured KakaoTalk ID with a copy action, and two short steps: add and invite Thyme, then mention it with the meeting's purpose and preferred date range.
- Preserve the existing room start and booking behavior. The row is guidance, not a web creation flow.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `site-header`: The host Dashboard exposes the KakaoTalk room entry point beside its existing booking-link guidance.

## Impact

The `/app` Dashboard and its client components change. No schema, relay, agent, or API behavior changes. This builds on the room behavior in [`group-chat-scheduling`](../../group-chat-scheduling/proposal.md) (#502) and follows the [group meeting flow](../../../../documentations/user_experience/07_group_meeting_flow.md). No unresolved product decision remains for this small entry point.
