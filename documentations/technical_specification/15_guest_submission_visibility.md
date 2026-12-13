# Guest submission and host visibility

A real request is submitted to its receiving host when the guest explicitly agrees to a proposal for the first time. Identification, entering preferences, searching and selecting candidate times remain private intake. This supersedes earlier host-review and request-accordion behavior that exposed identified requests before agreement. Detailed behavior belongs to the [guest-submission-visibility change](../../openspec/changes/guest-submission-visibility/specs/meeting-requests/spec.md).

The host's Requests list, menu counts, detail reads, messenger/MCP tools, dashboard request blocks and request-specific notices use this submission boundary. Normal host decisions reject unsubmitted IDs. The guest can continue the request through their own authorized channel. Already-submitted requests retain visibility during later changes and after closure, using immutable agreement history; host tutorials remain available. No schema migration or live data rewrite is needed.

A full-week limit before submission no longer automatically asks the host to waive it or reveals unfinished intake. The guest may give other dates. Exception handling remains available for requests that were already submitted. Existing queued notice jobs and frozen host notice/template sends also recheck visibility before exposing the request.

A submitted request choosing again says **Waiting for guest to choose a time**. Its idle card offers **Suggest a time**. The request calendar opens with the suggestion editor and closes with it; candidate searches do not automatically open a calendar. The source architecture remains the existing shared command/authorized projection structure documented in the [frontend architecture](02_frontend_architecture.md#reference-repositories).
