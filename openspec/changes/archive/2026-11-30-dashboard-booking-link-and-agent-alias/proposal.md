# Proposal

## Why

The host booking URL appears twice, and the Dashboard copy control separates its label, address, and feedback into awkward rows. Handles that match service roles or public routes can also mislead people, while an agent-shared URL needs an explicit namespace without changing the host's own link.

## What Changes

- Show one labeled, single-row booking link on the Dashboard, with copy and handle editing in the same control; remove its duplicate from Settings.
- Reserve service role and route names before a handle is assigned. Show a clear, accessible duplicate-name warning when another host owns a candidate.
- Give host agents an `/agent/{handle}` booking URL to share, while the Dashboard continues to copy `/{handle}`. Both URLs open the same public host booking page and resolve to the same handle.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `site-header`: booking-link placement and copying move to the Dashboard.
- `host-admission`: reserved role and route names and duplicate feedback.
- `public-agent-entry`: agent-shared host URL alias and discovery.

## Impact

Host Dashboard and Settings UI, handle validation, agent-facing setup and status outputs, public route matching, and URL parsing. No schema or migration change. No tracking issue was created for this follow-up because the user requested a PR without a new issue in this session.
