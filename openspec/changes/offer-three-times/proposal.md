# Proposal

Tracking issue: [#496](https://github.com/snuhcs-course/swpp-2026-project-team-01/issues/496).

## Why

Since [`calendar-views`](../archive/2026-11-24-calendar-views/proposal.md) the guest's **Choose a time** card draws every offered time on the grid at once, up to the 40 an evaluation keeps. The team saw eight or nine times for an ordinary request on 2026-11-25 and found the choice slow. The assistant already describes three times and keeps the rest for when the guest asks, and a [group meeting](../../specs/group-scheduling/spec.md) plans up to three options, so the card is the one surface that disagrees.

## What Changes

- The **Choose a time** card shows three of the evaluation's times at once, in the evaluation's order. That order is already [spread across the guest's range](../../specs/meeting-feasibility/spec.md) (#242), so the three are on different days or parts of a day, not the three earliest.
- **Find other times** shows the next three of the same evaluation and searches again only when none are left, as the assistant does with `laterCandidates`.
- The tick list under the grid lists the times shown, so the guest still offers up to three together.
- The evaluation, its stored projection, the assistant's `candidates` and `laterCandidates`, and the requester agent's tools are unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `meeting-requests`: the times card shows three offered times at once and pages through the rest before searching again.

## Impact

`lib/contracts/feasibility.ts` (`TIMES_SHOWN`, `timesPage`), the guest's times card in `apps/web/app/_components/requester/request-cards.tsx`, their unit tests, and the page list, guest booking flow and `DESIGN.md`. No schema, provider or agent-instruction change.
