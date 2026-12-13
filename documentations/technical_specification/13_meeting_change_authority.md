# Meeting change authority

The [host-only meeting changes](../../openspec/changes/host-only-meeting-changes/proposal.md) change supersedes the permission for either party to reopen an agreed or booked request in PRD FR-43 and AC-35, and the guest reopening paths in the post-booking and guest booking designs. The receiving host alone initiates changes. Detailed behavior belongs to the [change specification](../../openspec/changes/host-only-meeting-changes/specs/meeting-requests/spec.md).

A guest chooses and refines details before agreement and can respond when the host initiates changes. After agreement, a guest who wants different details withdraws the request or cancels the booked meeting, then starts a new request. Asking to move a meeting does not authorize cancellation: the assistant asks for explicit confirmation first. A replacement request is subject to normal availability, intake limits and host approval; the original time is not reserved after cancellation.

The shared command layer enforces authority for web, messenger and MCP callers. Guest tools and web actions offer cancellation, not reopening. Legacy change operations refuse new guest calls. Already-open changes continue under their existing lifecycle; no data migration or automatic cancellation is performed. Host-initiated changes keep the existing event until an approved replacement is booked.
