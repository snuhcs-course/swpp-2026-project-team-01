# Find Me a Time — Backend Architecture

Status: Phases 1 and 2 implemented; later phases proposed

Date: 2026-10-19

Basis: [PRD](../02_product_requirements.md), [technical overview](../04_technical_specification.md) and [capability contracts](../../openspec/specs/).

## Deployment shape

Use Supabase for Auth and durable scheduling state, Next.js for the web boundary, and eve for conversation execution. Separately built web and agent services are the intended direction; the foundation spike must select persistence, dispatcher ownership, worker placement and deployment routing. No separate worker or bridge app is assumed before that check.

Human waits and accepted operations live in durable state. Process memory, an HTTP response and a framework checkpoint cannot be the only record of an agreement, approval or provider effect. The model provider must be selected and tested server-side while preserving the numerical limits in the [model execution](../../openspec/specs/model-execution/spec.md) and [workspace message-acceptance](../../openspec/specs/chat-workspaces/spec.md) contracts.

## Database starting point

The selected project holds the Phase 1 and Phase 2 migrations, as recorded in [provider setup](03_provider_setup.md#supabase-project). Managed identity, Vault secrets and installed extensions are infrastructure; none supplies host eligibility, participant grants, conversation bindings or scheduling policy.

The schema baseline keeps application objects in a private `app` schema that the Data API does not expose, enables RLS with no policies on every table, and revokes the `anon` and `authenticated` default privileges; [`supabase/README.md`](../../supabase/README.md) describes the role matrix and its pgTAP tests. New tables and functions follow that baseline: test direct access and RPC authorization with each role, avoid editing managed Auth/Storage/Vault tables, and keep deliberate prerequisites for preinstalled extensions.

The runtime foundation uses isolated synthetic storage, with test-only principals kept out of production. Reusable product persistence is introduced through the reviewed application migration chain. Before hosted schema/API activation or live effects, identify target credentials and fence any competing consumers.

## Module boundaries

| Module | Responsibility |
|---|---|
| Identity/host eligibility | Verified host identity, active host accounts, the shared eligibility-and-readiness guard, request-scoped guests, current grants, channel bindings and revocation |
| Onboarding | Resumable drafts, calendar roles, explicit preferences, readiness and stable handles |
| Requests/conversations | Intake, revisioned state, lifecycle, canonical actor/resource/audience bindings |
| Feasibility | Deterministic availability, hard rules, buffers, travel and bounded evaluation |
| Proposals/decisions | Immutable versions, shared agreement, private exceptions and attributable current host approval |
| Booking | Durable identity/reservation, final revalidation, provider creation and reconciliation |
| Delivery | Frozen recipients/content, provider dispatch identity and truthful delivery status |
| Operations | Redacted diagnostics, limits, consumer ownership, audited recovery and backup/restore |

Thin web, MCP, CLI and channel adapters invoke the same authorized operations. Provider adapters implement narrow ports. Domain modules do not depend on browser cookies or framework-specific request types; [source organization](02_frontend_architecture.md#source-organization) defines the future layout.

## Authorization architecture

Authenticate before selecting private data or model context. Completing Google sign-in creates the host account with active status; verify host eligibility separately from Google login and Calendar consent. One shared eligibility-and-readiness guard in the domain layer decides it. Host setup, calendar connection and all hosting operations require an active host account, and public booking profiles additionally require completed setup: confirmed rules, timezone, a unique handle and a writable booking destination. This single guard is where an invitation condition could be added later. Abuse controls are rate limits on sign-up and handle changes, reserved handles and operator suspension, with limits decided in the host-accounts change design. Operators use a separate administrator CLI for host suspension and restoration, private diagnostics and audited recovery. Requester continuation authorizes one request; public handles and IDs grant no private access. Personal-agent grants require current owner/resource/scope checks and revocation. Operator authority remains separate from users and their agents.

Recheck relevant authority and expected revision inside the transaction that changes state, including expiry after blocking waits. For provider I/O, recheck the context before committing its result. Project only the permitted audience; server-side filtering precedes serialization and model context construction. Conversation tools are registered per audience, so a tool the audience must not use is absent rather than denied ([permission layers](04_agent_configuration.md#permission-layers)). Default/raw runtime endpoints must fail closed.

### MCP OAuth and CLI

Use resource-specific tokens, explicit scoped consent, PKCE, exact registered callbacks, discovery, current-grant checks and refresh/revocation semantics from [agent-client authorization](../../openspec/specs/agent-client-authorization/spec.md). Supabase login or a Calendar token cannot substitute for this boundary. An authenticated SDK fixture does not prove any named client works.

The [`agent-access` change](../../openspec/changes/archive/2026-11-24-agent-access/design.md) builds the authorization server into the web service: each listed origin is its own issuer, `/mcp` is the host resource and `/{handle}/mcp` the requester resource of one ready host, access tokens are Ed25519 JWTs signed with `AGENT_TOKEN_SIGNING_KEY`, and codes, refresh families, grants and clients live in the private `app` schema. The MCP handler is stateless and serves the current and the handshake protocol revisions; its tools call the same commands and projections as the web through the command pipeline, with retry keys bound to the grant. Host approval and decline stay a click in `/app`.

Account-free requester bootstrap: the consent page for `/{handle}/mcp` shows that host and grants one future request; `create_request` creates exactly one request, also on retry, sends the booking link to the requester's own email and permanently restricts the grant to that request. Both CLIs are described in [CLI direction](05_cli.md).

## Command and query pipeline

Each command carries validated intent, resource ID, expected revision and stable retry identity. Proposal decisions name the current version. Derive identity, scope and human-confirmation evidence server-side; caller booleans and model assertions are not proof.

Authorize, validate, lock in a documented order, recheck, apply the domain transition and publish durable work atomically. Freeze idempotency inputs: exact retry returns the same outcome; changed retry conflicts. Queries use audience-safe projections and stable owner-bound pagination. Error output must not reveal foreign resource existence or secrets. Follow [application commands](../../openspec/specs/application-commands/spec.md).

## Host setup and calendar analysis

Keep an active host's draft separate from confirmed policy. Prefer explicit choices, then authorized evidence, then labeled starter defaults. Recommend actual visible calendars using bounded disclosed evidence, review conflict calendars separately from the writable booking destination, and save only on confirmation. Automatically analyze saved conflict calendars over the past/next four weeks, bounded by [analysis retention](../../openspec/specs/calendar-analysis-retention/spec.md), producing start-time and weekday distributions, weekly meeting load split by attendee email domain, note-like event classification and the most frequent area and venue, each with its sample size. Free time, repeated venues and classifications are evidence for suggestions, never preferences until the host confirms. The weekly meeting limit is never inferred: it stays off unless the host sets one, and a limit the host sets is a preference applied in feasibility, not a hard constraint. The hours suggestion counts meetings with guests and located appointments without guests: one weekday window from the second-earliest start to the second-latest end, rounded to whole hours, a weekend day only with two events, and Monday–Friday 10:00–20:00 as the starter default below five events ([`host-onboarding-in-chat` design 3](../../openspec/changes/host-onboarding-in-chat/design.md#3-the-hours-suggestion), #166).

Ask mode/location explicitly. Physical/either mode requires transportation or per-trip policy and an extra buffer; online-only omits those fields. Calendar metadata, draft/rules revisions and current authority must remain valid at final settings confirmation. For a host with a linked iMessage or WhatsApp conversation, a usable grant and no roles, the service saves the primary calendar as the default roles under the same checks; the model receives up to five frequent event locations only as quoted place candidates; `preview_next_week` computes next week's open slots from the current review with the feasibility rules and queues them as one image, rendered at send time with a bundled font; and confirmation from the chat requires that the latest image sent there is for the current review, accepting the stated mode, location and travel mode it shows ([`host-onboarding-in-chat` design](../../openspec/changes/host-onboarding-in-chat/design.md), in progress). Stale suggestions never overwrite explicit values.

## Request lifecycle and feasibility

Preserve [meeting requests](../../openspec/specs/meeting-requests/spec.md): complete account-free English/Korean intake, reviewed extraction, current immutable proposals, protected continuation and closure. Actionable requests expire seven days after creation or at the earlier requested-window end. The random booking link is the requester's only credential and lasts at most thirty days; closure removes mutation and OAuth authority, retaining only allowed minimal terminal receipt access while unexpired.

Record optional Google identity and Calendar consent as distinct grants even when one consent screen requested both, and keep both distinct from request authority. Changed/manual attendee addresses require proof; matching email never merges requests. Requester Calendar failures pause dependent evaluation until reconnection or explicit manual/agent availability replaces them.

Follow [meeting feasibility](../../openspec/specs/meeting-feasibility/spec.md): evaluate full intervals, date-specific timezones/DST, overnight windows, busy/focus constraints and both physical travel legs. Unknown or failed route data never means zero travel. Host exceptions may waive preferences only. Resolve online travel and route geography/modes in the owning change before final behavior is approved. The model ranks valid candidates and proposes clarifications; it cannot relax hard constraints or write confirmed policy.

## Approval, booking and recovery

Require requester agreement on shared details and attributable host approval on the current proposal, including applicable private exceptions. Changes invalidate the affected decisions. If a channel/client cannot establish exact human attribution, use protected web review. Natural-language assent alone must not bypass a protected confirmation contract.

Persist booking identity, selected destination, provider-valid event identity, frozen payload, reservation and attempt before creation. Coordinate simultaneous requests for the same host and recheck feasibility immediately before dispatch. An uncertain write remains pending and retains its reservation until reconciliation establishes the outcome. Definitively rejected retries require current decisions and fresh revalidation. Do not claim a booking from a delivery/read receipt.

Generate receipt, confirmation email and Calendar event from confirmed event data; keep private conversation credentials out of shared event descriptions. Delivery failure is independently recoverable and cannot cause another event. See [confirmation design](../user_experience/03_interfaces.md#booking-confirmation-email-and-calendar-invitation). Detailed approved-booking/notification behavior must be recreated as pending specs before its change starts.

## Jobs, inbox and outbox

Record authenticated provider input durably before acknowledging it. Deduplicate provider IDs and freeze the receiver generation, verified sender/thread binding and selected request/audience. Forwarded links, display names and quoted claims do not confer authority. One transport has one intended consumer; competing deployments must be fenced before activation.

Atomically publish jobs with domain transitions. Use bounded leases, ownership fencing, recoverable wake-ups and redelivery-safe completion from [durable jobs](../../openspec/specs/durable-jobs/spec.md). Outbound jobs freeze route, recipient and content before dispatch. Verify each provider's actual idempotency window; after uncertainty exceeds that window, reconcile or require an audited recovery decision instead of blind resend.

### Email provider direction

Cloudflare delivers contact-verification and recovery messages and confirmed-booking notices. AgentMail owns requester conversation inboxes, threads and replies, and sends requester status notices from the product inbox: in the request's thread, or as a new message whose thread is then bound to the request (`email_threads.origin = 'notified'`), so a requester who started on the web can answer by replying; without a configured inbox they fall back to Cloudflare with the booking link ([`guest-flow-completion` U15](../../openspec/changes/guest-flow-completion/proposal.md#decisions)). The MVP deployment must disable Auth email login for Google-only host login; the current hosted setting is not verified by this schema audit. Transactional email setup is independent of host sign-in. A host's own email with the product inbox in To or Cc starts an email meeting ([`host-email-cc`](../../openspec/changes/host-email-cc/proposal.md)): `app.email_meetings` and its people, offers, agreements and inputs hold the thread's state, an eve session per meeting runs the model's turns, and the `email_meeting_booking` job books on the host's calendar with a fixed event ID. `EMAIL_DELEGATION` turns it on; off, the inbox serves guests only.

### iMessage

Photon Spectrum is the selected transport direction. A host-sent one-time link code, consumed by the channel before any model turn and confirmed in the authenticated browser, binds that sender to the active host. The code can also start from the landing before sign-in, and either start binds only after Google sign-in and browser confirmation; the service-sent fallback code is not offered, because Photon's shared lines refuse a first message to a number that has not written first ([`host-imessage-channel`](../../openspec/changes/archive/2026-11-24-host-imessage-channel/proposal.md#decisions) D15, D16). Unlinked/group senders get no private state. Freeze explicit request selection before dispatch; ambiguous replies do not select a request or approve a proposal. Unlinking revokes future access. Contact-card saving is optional and establishes no identity proof. The Phase 6 spike chose an application-owned adapter: a signed receiver that stores receipts before acknowledging, and an outbox whose uncertain sends are never repeated ([`host-imessage-channel` design 1](../../openspec/changes/archive/2026-11-24-host-imessage-channel/design.md#1-the-transport-spike-and-the-adapter)).

The same line serves guests ([`guest-flow-completion` design 1 to 5](../../openspec/changes/guest-flow-completion/design.md#1-guest-linking)). A request-owned link code sent from Messages creates a `requester_imessage_bindings` row separate from the host's binding, so one number can be a host and a guest on several requests. A message follows the last message the line sent that number: after a guest notice or reply it enters that request's requester discussion as `[iMessage] …` (a guest email enters as `[Email] …`) and the turn's final text, without Markdown marks, is the reply; after a host message it takes the host path. Guest notices are frozen from the event's records without the booking link through the same notice job and outbox. A message in the conversation of a declined, expired or withdrawn request creates one revised request (`requests.revised_from_request_id`, unique, at most 10 in a chain), carrying the windows still ahead and `details.excludedTimes` (the declined time), and moves the binding or email thread there; a booked request's conversation stays open for questions about the meeting.

The [`guest-imessage-first` change](../../openspec/changes/guest-imessage-first/design.md) also lets the host's public page create a private draft and its request-owned code before identity. A valid direct iMessage code binds that draft; fixed receipt handling asks for name, then email, and calls the existing draft-identification path, which emails the private booking link. It then offers Calendar connection on that link or an explicit skip in iMessage. Only after the Calendar step does the guest's text enter the requester discussion and assistant tools. This preserves the web intake order without making an unverified sender's phone number an email credential.

## Operations and verification

Keep secrets, private text and provider credentials out of tracked evidence and user logs. Provide read-only private diagnostics and guarded audited recovery through separate operator authority. Verify backups with synthetic populated-state restoration into an isolated database. Establish local/preview/release separation and default preview delivery fencing.

Test transactions, grants/RLS, two-host/two-requester isolation, stale decisions, concurrent writes, missing wake-ups, process death, lost provider responses, revoked grants, model limits and safe projections as each change lands. Fresh provider/device/client evidence is required alongside fixtures.

## Open technical decisions

Runtime placement is proposed in the [foundation design](../../openspec/changes/archive/2026-11-24-application-foundation/design.md) and confirmed at Phase 1 exit. OAuth implementation/client versions, rule/travel policy, meeting-link/Calendar-event ownership, transport allocation, retention and measurable limits remain open decisions. This document does not prescribe table/RPC names, exact endpoint internals or executable commands.
