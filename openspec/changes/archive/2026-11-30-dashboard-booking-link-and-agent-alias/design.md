# Design

## Context

`setupLinks` supplies the canonical `/{handle}` URL to the web setup state and command results. The host agent's status, setup projection, confirmation tool, and linked-chat confirmation separately expose those results. `app.host_handles` already enforces uniqueness with a primary key and serializes assignment; the availability API reports `reserved` and `taken`. See [proposal.md](proposal.md) for the user-facing issue.

## Goals / Non-Goals

**Goals:** Keep one host-owned Dashboard link, give agent-shared links an explicit route, and make reserved or duplicate candidates clear before save.

**Non-Goals:** Change the database handle format, make released handles reusable, or change requester-private booking links.

## Decisions

- Keep `setupLinks` canonical for the web and create a separate agent-facing link projection. Agent status, setup reads, and confirmations use that projection, so existing web URLs stay stable.
- Add `/agent/[handle]` as an alias for the existing public host page without redirecting. The agent segment is reserved, and Markdown negotiation for the alias uses the existing host document.
- Extend the linked-host message parser to read the optional `agent/` prefix. Retain the original `/{handle}` and `@handle` forms.
- Enforce new reserved words in the shared handle contract. The availability API and transactional assignment already call it, so both draft checks and saves reject the same names. Use a visible `role="alert"` for a taken name in onboarding and handle editing.
- Keep the Dashboard row compact on desktop and mobile, with the label and two icon controls in one surface. The full URL is copied even when its visible text truncates; copy feedback is icon-based with a screen-reader live region.

## Risks / Trade-offs

An already assigned handle that becomes reserved would stop resolving as a host page. The existing reserved-list policy already has that consequence; check the shared environment before release if a newly reserved name is in use. The alias serves the same page, so analytics may count two public paths for one host; no host or requester identity is split.
