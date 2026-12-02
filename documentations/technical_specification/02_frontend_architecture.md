# Frontend Architecture

Date: 2026-10-19

Status: Phases 1 and 2 implemented; later phases proposed

Companion: [Page list](../user_experience/04_page_list.md)

## Scope and decisions

Use Next.js App Router, React, TypeScript and npm, with eve as the intended conversation runtime. Retain shadcn/ui and selected AI Elements as UI direction. Since 2026-10-20 the workspace uses the shadcn/ui AI Elements patterns rather than copied AI SDK Elements files ([migration guide](https://ui.shadcn.com/docs/ai-elements#migrating-from-ai-sdk-elements)): Message Scroller, Message and Bubble for the conversation, Prompt Input for the composer, compact rows for tool calls and reasoning, Questionnaire for the one-question-at-a-time setup steps, Trace for collapsed evidence, Field and Item for calendar rows, the shimmer utility for loading states, and the `loading-dev` `LinearDots` indicator in Thyme's message slot while a turn runs without new text (still under reduced motion, with the words "Thyme is thinking…" shown beside it). The workspace opens its follow of the discussion's events before it posts a message, so a reply streams in as the runtime records it. Add patterns with `npx shadcn@latest add <name>`; `trace` and `questionnaire` exist only in newer styles such as `radix-rhea`, not in the repository's `new-york` style, so install those with that style selected and keep the components under `apps/web/components/ui/`. Apply [Thyme visual direction](../../DESIGN.md). Phase 1 built the root npm package, `/`, `/auth/sign-in`, `/auth/callback` and the `/app` workspace on the copied eve chat template. Phase 2 added the setup cards in `/app`, the public host page `/{handle}`, `/SKILL.md`, `/{handle}/SKILL.md` and `/llms.txt`; the other routes do not exist yet.

**Pinned versions.** All dependencies are exact, as the [foundation design](../../openspec/changes/archive/2026-11-24-application-foundation/design.md#4-dependency-set) records, and `package-lock.json` is committed. Installed on 2026-10-19 (`npm ls --depth=0`) on Node.js 24 and npm 11:

| Group | Packages |
|---|---|
| Runtime and framework | `eve` 0.80.1, `ai` 7.0.143, `next` 16.3.8, `react` and `react-dom` 19.2.8, `zod` 4.4.3 |
| Data and identity | `@supabase/supabase-js` 2.118.0, `@supabase/ssr` 0.12.7, `postgres` 3.4.9 |
| Sandbox environment (unused by domain tools) | `just-bash` 3.6.1; pure JavaScript, no container or VM |
| UI | `tailwindcss` and `@tailwindcss/postcss` 4.3.3, `radix-ui` 1.6.7, `class-variance-authority` 0.7.1, `clsx` 2.1.1, `tailwind-merge` 3.6.0, `cmdk` 1.1.1, `lucide-react` 1.33.0, `use-stick-to-bottom` 1.1.6 |
| Message rendering | `streamdown` 2.7.0, `@streamdown/cjk` 1.0.3, `@streamdown/code` 1.1.1, `@streamdown/math` 1.0.2, `@streamdown/mermaid` 1.0.2, `shiki` and `@shikijs/{core,engine-javascript,engine-oniguruma}` 4.3.1 |
| Development | `typescript` 7.0.2, `@typescript/native-preview` 7.0.0-dev.20260707.2, `@types/node` 24.19.2, `@types/react` 19.2.18, `@types/react-dom` 19.2.4, `vitest` 5.0.5, `@playwright/test` 1.64.1, `oxlint` 1.88.0, `tsx` 4.23.15 |

Update a version deliberately in its own pull request, and update this table with it.

The UI depends on client-safe contracts and shared authorized operations, never directly on tables, RPCs or function URLs. Confirm the separately built web/eve composition before expanding the workspace. [Source templates](#reference-repositories) are references; their authentication, persistence and generic tool approval cannot replace product authority.

## Reference repositories

The implementation copies one base template and builds Find Me a Time on top of it; the other repositories are studied closely for architecture, design and UX rather than skimmed: before designing a module, read how each reference structures it and prefer its proven shape over a new one unless a contract here says otherwise. None is a dependency or compatibility boundary. Pin each reviewed revision in the foundation change, record source commits in the implementing pull request and preserve upstream license notices on copied code. Keep npm and pin a tested dependency set rather than copying a template's lockfile or floating ranges.

### Base template

Copy the **eve chat template** as the base. It already matches the agreed stack (Next.js App Router, React, TypeScript, shadcn/ui, eve as a separately built service composed through root `vercel.ts`), tracks current eve releases, and is small enough (about 90 TypeScript files, one `apps/web` app) that replacing its identity and persistence is less work than removing another template's product features. Its starter mode is a shared password with browser-local chats and a shared memory document; its production mode is Sign in with Vercel plus Neon and Upstash. Replace both with Supabase Auth and our durable domain storage before any real host data enters the app. Route authentication alone does not enforce per-session ownership; our actor/resource/audience bindings do.

OpenInstinct was considered as the base and rejected: it is a complete product (about 440 TypeScript files) whose centre is a Kernel cloud-browser subagent, an encrypted password vault, Stripe Link purchases, Linq iMessage and Better Auth on Neon, with pnpm and Turbo. Most of it would be deleted, and its eve pin (0.66.3) is older than the chat template's. The personal-agent template is Nuxt/Vue and the memory agent template has no web UI, so neither can be the base.

### Pattern references

| Reference | Use for | Do not adopt |
|---|---|---|
| [eve chat template](https://github.com/vercel/eve/tree/main/apps/templates/eve-chat-template) | Base copy: root `agent/`, `apps/web/`, `useEveAgent` client integration, stored stream events and session cursors for `/chat/[id]` resume, streaming and message rendering | Shared password identity and its shared memory/connection grants, Sign in with Vercel, Neon/Upstash, unrestricted tools, pnpm lockfile |
| [OpenInstinct](https://github.com/Merit-Systems/OpenInstinct) | Closest shipped shape to ours on Next.js 16 + eve: eve channel for iMessage with phone-verified users mapped to accounts, user-scoped Google OAuth through a connector for Calendar/Gmail/Contacts, scheduled runs, per-user memory slots with revision checks and bounded records, server-side request scoping, repository `AGENTS.md` conventions | Kernel browser subagent, password vault and autofill, Stripe Link wallet, Linq transport (we use Photon Spectrum), Better Auth/Neon/Blob, AI Gateway default, Vercel Pro cron dependency |
| [personal-agent template](https://github.com/vercel-labs/personal-agent-template) (also [in the eve monorepo](https://github.com/vercel/eve/tree/main/apps/templates/personal-agent-template) with Sendblue iMessage) | Account/channel linking between browser and messaging, internal API between web and agent services, user-approved `save_memory` proposals, durable approval on write tools | Nuxt/Vue frontend, Better Auth, Sendblue/Slack/Linear integrations, personal-assistant privileges |
| [eve memory agent template](https://github.com/vercel-labs/eve-memory-agent-template) | Smallest example of eve memory slots: separate per-user and per-group memories keyed to verified channel identity, recalled before each turn, with instructions on when the model may save | Slack transport, Vercel Blob/Sandbox storage, no web UI to reuse |
| [Vercel chatbot](https://github.com/vercel/chatbot) | Message and composer interactions, responsive polish, empty/loading/error states and browser-test patterns | Auth.js, a second user database, Neon/Blob provisioning, guest accounts, public sharing and uploads, generic artifacts, model picker |
| [cal.diy](https://github.com/calcom/cal.diy) | **Design reference only.** Booking-page layout and interaction (`apps/web/modules/bookings/components/`: `Booker`, `EventMeta`, `DatePicker`, `AvailableTimes`, `Unavailable`, `BookingSuccessCard`), the public booking and success pages under `apps/web/app/(booking-page-wrapper)/`, the weekly availability editor (`packages/features/schedules/components/ScheduleComponent.tsx`, `packages/platform/atoms/availability/`), the timezone selector (`packages/features/timezone/components/`), and the scheduled-email presentation (`packages/emails/src/templates/{Attendee,Organizer}ScheduledEmail.tsx` and `packages/emails/src/components/`) already cited by the [confirmation design](../user_experience/03_interfaces.md#booking-confirmation-email-and-calendar-invitation) | Its architecture entirely: tRPC, Prisma, the monorepo and `packages/ui` design system, Cal brand tokens and fonts, the slot-reservation model, event types, embeds, and the Cal.com API. We take how its scheduling screens look and behave, restyled with the [Thyme direction](../../DESIGN.md), never how they are built |

Memory slots in these templates let the model write durable facts about a user; in Find Me a Time, scheduling policy is written only through confirmed settings commands, so any memory slot holds non-authoritative context at most. No reference supplies email delivery or the Photon Spectrum iMessage transport, and none overrides the no-sidebar [workspace contract](../../openspec/specs/chat-workspaces/spec.md).

## Source organization

Phase 1 created `agent/`, `apps/web/`, `lib/contracts/`, `lib/server/`, `tests/` and the `supabase/` paths below; the `lib/server/providers/`, `db/` and `jobs/` subdirectories are a future layout:

```text
agent/                      eve definition, instructions, tools and channel adapters
apps/web/                   Next.js routes, feature UI and web-specific adapters
lib/contracts/              browser-safe schemas, actions and audience projections
lib/server/                 shared identity, onboarding, scheduling, booking, delivery
lib/server/providers/       narrow Calendar, Routes and messaging adapters
lib/server/db/              transactions and repositories
lib/server/jobs/            durable dispatch and reconciliation
tests/integration/          cross-module, database and runtime verification
tests/e2e/                  browser journeys
supabase/schemas/           desired application schema
supabase/migrations/        reviewed migration chain
supabase/tests/             grants, invariants and concurrency tests
```

Unit tests live beside modules. Defer independently published packages, new worker apps and bridge deployments until a measured runtime need justifies them. Root `vercel.ts` composes the web and eve services into one deployment.

## Logical boundaries

Server entry points authenticate, authorize, validate and delegate. Eve tools invoke the same domain operations as web, MCP, user CLI and verified channels, and are registered per session audience ([permission layers](04_agent_configuration.md#permission-layers)). Provider credentials, privileged persistence and model configuration stay server-only. Contract modules must be safe for both browser and server builds; check indirect/re-export imports as well as direct imports.

Render only audience-filtered server snapshots. React handles local interaction; it does not decide host eligibility, agreement, approval, feasible candidates or booking outcomes. Runtime events and model text cannot invent action-card permissions.

## Rendering and state ownership

| State | Authority |
|---|---|
| Host identity, eligibility, grants and channel binding | Current server verification |
| Request, proposal, decisions, candidate evidence and booking | Durable versioned domain state |
| Conversation/runtime binding and committed inputs | Application-owned scope backed by durable execution |
| Transcript and action cards | Authorized audience projection |
| Guest composer text, open dialogs and unsaved control edits | Local React state |

Use stable message/artifact identities, revision-aware commands and exact retry identity. Do not persist private transcripts or bearer/provider credentials in browser local storage. Clear protected snapshots on sign-out, actor change and revocation. Shared caches must never contain private HTML, responses or streams.

## Identity and conversation selection

One host workspace at `/app` serves access, request selection, review and settings, with no host conversation on the web ([`remove-host-web-chat`](../../openspec/changes/archive/2026-11-23-remove-host-web-chat/proposal.md)). Setup and host-private request discussion happen only in the linked messenger, and stay distinct from shared/requester discussion. Selecting a request ID changes context only after ownership is checked. Notification links, reload and browser consent restore authorized scope without treating the URL as proof.

The guest starts at `/{handle}`: an ink landing (**Start with your AI agent**, **Continue with web**), then the web start (`GuestStart`), which shows two fixed messages and the identity card and calls no model. **Continue with Google** or **Continue without Google** writes a hidden draft request (`request.start`) and identifies it; the guest then opens `/booking/[bookingId]` (`window.location.assign`, or the Google return), where the conversation continues before and after booking ([`guest-flow-completion` U6–U10](../../openspec/changes/guest-flow-completion/proposal.md#decisions)). The user-facing booking ID resolves to a request, not a provider event ID. The random booking identifier in the URL is the requester's credential, so the page sends `Referrer-Policy: no-referrer`, is excluded from indexing and never writes the identifier into shared Calendar descriptions or full request logs. Reserve protocol/application route names before resolving handles.

## Guided guest intake

`GuestStart` and `GuestWorkspace` share one frame (`GuestFrame`): the ink stage and top bar, the web start's two fixed messages at the top of the thread, and **View request details**, a panel closed by default that holds whose request it is, the current summary and the creation email's line; it shows only the latest selected or agreed time, with earlier time versions left in the conversation, and has no timezone-changing control or privacy footer ([U11, U12](../../openspec/changes/guest-flow-completion/proposal.md#decisions)). In `GuestWorkspace` every card (Calendar connection and selection, review, meeting details, candidate times, proposal) is an entry of the thread placed by the time it was raised. At most one is open, the current next step's; an answered one becomes the guest's own reply bubble with its **Change** where allowed. After the Calendar step a fixed message asks what the meeting is for and the composer opens; the assistant gathers the rest (U13). The wait for the host is a line in the thread. The composer sits below the thread with no controller menu; Connected agents remains in the details panel for viewing and revoking agent grants. Once the request is sent and awaits host approval, two compact tabs attach above the composer: **Change meeting** reopens it for a new time or detail, and **Cancel meeting** confirms withdrawal. The same tabs remain after booking, when they change or cancel the confirmed meeting. While the calendar booking is being written, they stay visible but unavailable. Before the request is sent, the guest adjusts it in chat. The identity card on the web start offers optional Google prefill that requests identity and availability-only Calendar access on one screen, plus manual continuation; a declined Calendar part still prefills identity and skips the Calendar step, and request-bound Calendar consent can be granted later. Preserve the detected IANA timezone, date-specific offsets and supplied details. Review extracted changes before applying them; resolve ambiguous dates, duration or physical place before agreement. Contact proof and recovery remain protected controls, never chat/model inputs.

## Host setup conversation

Since #326 ([`remove-host-web-chat`](../../openspec/changes/archive/2026-11-23-remove-host-web-chat/proposal.md)) the host web has no setup conversation: no composer, message history, streamed reply, authored onboarding message, answered-card receipt or **Restart Thyme**, and the web app mounts no `/api/chat` route. The [host onboarding flow](../user_experience/05_host_onboarding_flow.md) records the states and server checks; the [agent configuration](04_agent_configuration.md) records how the conversation runtime is defined. Setup happens in conversation with Thyme in the host's linked messenger, as the sections below describe for the messenger. A host whose setup is incomplete is led to link a messenger first (the link step after Google sign-in); if such a host reaches `/app`, the workspace shows only "Finish setup with Thyme in your messaging app" and the messaging card. A ready host's workspace keeps the settings dialog, the calendar Dashboard and the Requests list, and on `/app?view=...` the share links card and the sample request offer, as cards, with the messaging card until the host links a messenger or chooses Maybe later. The guest's booking conversation still uses the chat components.

The setup guidance itself is unchanged. Suggest actual conflict calendars first, then a writable booking destination; explain/edit and confirm selection. Automatically analyze the saved conflict calendars over the past/next four weeks, disclose scope and bounded failures, and present evidence-based or labeled starter preferences: preferred times, weekly meeting load without a suggested limit (the limit stays off unless the host sets one), note-like entries to exclude and the most frequent area and venue, each as a question with its sample size. **Analyze again** is a recovery/refresh action, not a required second opt-in for the first scan.

Ask meeting mode/location explicitly and reuse explicit prior answers. In-person/either requires transportation or per-trip policy and an extra travel buffer; online-only skips these controls. Suggestions and typed corrections update a draft. Current final review, explicit confirmation and server readiness checks precede saved policy/publication.

Keep the messenger link card on the link step and the messaging card; the same card links WhatsApp ([`host-whatsapp-channel`](../../openspec/changes/archive/2026-11-24-host-whatsapp-channel/proposal.md#decisions), design 6): `channelOffer` in `lib/contracts/messaging-channel.ts` picks the channel from the user agent, and **Connect WhatsApp** navigates to `whatsAppLinkFor`'s `wa.me` link. Tapping **Connect iMessage** fetches the one-time link code and then navigates to the platform's `sms:` deep link (`&body=` on iOS and iPadOS, `?body=` on Android) so Messages opens with the line's number and the link message already in the input; desktops and other browsers get no navigation but the line number, the code with **Copy** and a QR code of the iOS deep link rendered on the client. Then come the sender confirmation, showing the whole number or Apple ID email (#118), the **Send me a code instead** fallback with phone entry and six-digit proof, the connection summary and optional skip. Browser sign-in and Google consent use protected handoffs; returning restores the same draft. Code fields submit directly to the protected server, outside transcripts and model context. In the linked conversation, setup ends without cards: the host's yes to the slot image of the current review confirms the settings ([`host-onboarding-in-chat`](../../openspec/changes/host-onboarding-in-chat/proposal.md#decisions), #166); the web's part of that path is linking and Google sign-in.

The same card links Telegram ([`host-telegram-channel`](../../openspec/changes/archive/2026-11-24-host-telegram-channel/proposal.md#decisions), design 6): **Connect Telegram** creates the code and then navigates to `https://telegram.me/<TELEGRAM_BOT_USERNAME>?start=<code>`; computers also get the link as a QR code and **Copy**, and the confirmation shows the Telegram name with the sentence that Telegram keeps bot chats on its servers. The Telegram chat's buttons are not web components: the server sends them as Bot API inline keyboards (design 7), and a tap reaches the agent service's `POST /telegram/webhook`, never the web app.

The same card links SMS ([`sms-channel`](../../openspec/changes/sms-channel/proposal.md#decisions), design 5 and 6), and so do the landing's `/?flow=sms`, the booking page's **Get updates by text** and the agent connect page (`/connect/link/{token}`). `channelOffer` puts SMS first on every device other than iPhone, iPad and Mac while the server reports it configured and the gateway healthy. Each surface renders `SmsConsent` (`apps/web/app/_components/sms/sms-consent.tsx`): the checkbox unticked with `SMS_CONSENT_TEXT` and the privacy and terms links, `SMS_PRIVACY_NOTE`, and **Get my code**, disabled until it is ticked, which passes `SMS_CONSENT_VERSION` (`lib/contracts/sms-consent.ts`) to the request that creates the attempt. The code then shows as for iMessage, with `deepLinkFor` addressing the gateway's number: **Open Messages** on a phone, the number, code, **Copy** and a QR code on a computer. No number field is shown for SMS.

## Commands, artifacts and human decisions

Cards are typed, allowlisted projections with current revisions and permitted actions. Distinguish candidate selection, requester agreement, host approval, booking dispatch and confirmed receipt. Confirmations must identify the current proposal/settings review; model prose, an OAuth grant or a delivery receipt is insufficient.

Keep structured controls usable when the model fails. Stale cards refresh rather than silently mutate newer state. Pending commands reuse retry identity across lost responses and status lookup; no automatic second send is created from an uncertain result.

## Streaming and cross-channel updates

Authorize every runtime create/read/list/stream/input/control route and recheck authority on tools and stream delivery. Default runtime endpoints fail closed. Reconnect resumes an authorized cursor; terminal recovery is a separate explicit transition preserving committed inputs, history, cumulative usage and current scope. Do not silently create replacement sessions on missing state.

Use one committed transcript projection and prevent duplicate message animation/replay. Browser recovery preserves unsent drafts and reachable cards without claiming a failed or uncertain provider operation succeeded.

## Accessibility and verification

Check phone widths, 200% zoom, keyboard-only interaction, reduced motion, forced colors and focus restoration. Keep the composer/actions reachable when the mobile keyboard opens; timezone and status are readable beyond color. Use labeled controls and restrained announcements. Retain only local unsent draft text after access loss, with select/discard actions, while removing protected server data.

Verify two-host/two-requester isolation, unauthorized raw routes, protected import boundaries, callback/reload recovery, stale/concurrent actions, reconnect versus terminal recovery, model failure and complete scheduling journeys. Pin dependencies and introduce documented app build/check commands with the foundation implementation. Fixtures and controlled provider/device checks supply different evidence; neither replaces the other.
