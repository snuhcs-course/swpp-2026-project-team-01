# Proposal

## Why

A beta report describes 11:00 and 13:30 offered around a rejected 12:30 request, while 13:00 booked when requested directly. For a one-hour meeting blocked by 12:00–13:00 busy time, the current search reproduces that omission: it excludes alternatives overlapping the requested interval instead of comparing possible starts.

Tracking issue: [#718](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/718). This refines the [nearest open times contract](../../specs/meeting-feasibility/spec.md#requirement-nearest-open-times-around-the-requesters-windows), consistent with [PRD FR-13](../../../documentations/02_product_requirements.md). The original beta request's duration and calendar evidence are unavailable; a different host accepting 12:30 does not establish a calendar-check failure.

## What Changes

- Find alternatives before the earliest requested start and after the latest start that could fit the requested windows, retaining full-duration feasibility checks.
- Include feasible shifted meetings even when they overlap part of the unsuccessful requested interval.
- Preserve the seven-day search, deadline reserve, host limits, privacy and explicit selection/re-evaluation flow.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `meeting-feasibility`: Measure nearest alternatives by their starts instead of requiring their whole intervals to fall outside the requested windows.

## Impact

The existing evaluation search and its unit/integration tests change. No database, provider, agent prompt or UI contract changes. The owning behavioral delta lives here; product intent and setup are unchanged.
