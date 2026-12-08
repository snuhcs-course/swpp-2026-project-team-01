# Proposal

## Why

The existing ranking model sees only candidate times, and evaluations skip it when a requester states time preferences or uses their own host preferences. The first three offered times therefore cannot use the model to choose among similarly suitable, already feasible options for both parties.

Tracking issue: [#641](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/641). Product intent: [PRD FR-13](../../../documentations/02_product_requirements.md) and the current [meeting-feasibility contract](../../specs/meeting-feasibility/spec.md).

## What Changes

- Rank feasible candidate times using compact, request-scoped host and requester preference signals already available to the evaluation. Preserve the existing deterministic priority of the host's weekly-load and trip preferences, then the requester's stated preferences and guest-host preferences.
- Let the model choose order only within equal deterministic preference ranks. Keep the existing spread across days and times before the first three are presented.
- Validate model output, retain the existing 18-second evaluation deadline and deterministic fallback, and keep private calendar and preference evidence out of the requester response.
- Do not add new meeting modes, places, candidate times, learning from historical decisions, or a new UI flow.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `meeting-feasibility`: Constrained, preference-aware AI ordering of the first three offered times, with deterministic priority, privacy, and fallback preserved.

## Impact

`lib/server/evaluation.ts` and `lib/server/feasibility.ts` own ranking input, validation and ordering. The existing requester projection and three-time card consume the result without an API or database change. Unit and integration tests cover ordering and fallback. The PRD already calls for AI ranking of feasible candidates, so no product-direction edit is needed.
