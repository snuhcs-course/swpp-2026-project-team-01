# Design

## Context

See [proposal.md](proposal.md). Request windows describe intervals in which the whole meeting must fit. The nearest search currently treats those same intervals as forbidden busy time. The existing 15-minute grid and full-duration engine remain authoritative.

## Goals / Non-Goals

**Goals:** Correct the fallback boundaries symmetrically without relaxing any real host or requester constraint.

**Non-Goals:** Inferring a lunch rule from a title, changing calendar transparency or note exclusions, changing ordinary candidate ranking, or attributing the unidentified beta hosts' different results.

## Decisions

For duration D, let the earliest requested start be the minimum window start; let the latest be the maximum of each window's `max(start, end - D)`. The clamp also defines a useful boundary for windows shorter than D. Search strictly earlier/later starts, extending each search interval's end by D so a complete meeting may extend across the search boundary. Search days remain elapsed 24-hour slices as before. Filter by start direction, not by interval overlap with the unsuccessful request. Retain the existing feasibility, travel cache, weekly limit and deadline logic.

A universal 12:00–13:00 block would be incorrect: confirmed hours and conflict-calendar busy evidence differ per host. No lunch-specific policy is introduced. The original whole-interval exclusion is rejected because the requested interval is a preference to move, not a second calendar commitment.

The reference `vercel/eve` eve-chat-template at `8c55ea7c132f` separates agent tools from application services and has no scheduling engine. Follow the repository's established server-owned evaluation and colocated Vitest tests; keep this decision out of model prose.

## Risks / Trade-offs

- Shifted alternatives can overlap the original requested interval: they still need explicit requester acceptance and re-evaluation.
- Exact beta metadata is missing: prove the reported shape with synthetic calendar fixtures and state this attribution limit.
- Provider work remains bounded by the existing candidate cap and deadline; do not expand route budgets.

## Migration Plan

Deploy with application code; no migration or relay update. Rollback restores the previous fallback boundary. Existing published evaluations remain unchanged.
