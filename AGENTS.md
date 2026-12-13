# Agent guidance

This repository is the SNU SWPP Project Team 01 workspace. Keep changes small, reviewable, and aligned with the team's agreed requirements.

## Project status

Implementation has started with the [`application-foundation`](openspec/changes/archive/2026-11-24-application-foundation/proposal.md) change, whose [design](openspec/changes/archive/2026-11-24-application-foundation/design.md) records the runtime stack. Phase 1 (sign-in, the `/app` workspace, the Supabase schema baseline and the platform mechanics) and Phase 2 ([`host-onboarding`](openspec/changes/archive/2026-11-24-host-onboarding/proposal.md): host setup, public host pages and skill documents, handles and sign-up limits, and the administrator CLI) are implemented, deployed and recorded in the [acceptance record](documentations/technical_specification/07_acceptance_record.md); requester and booking features arrive with later changes. Implement only within an open OpenSpec change.

The shared Supabase project is `anelszynxtvxoxqvzgqt`; it holds the migration chain on `release`, and the Vercel Production deployment of `findmeatime-release` is deployed from `release`: the `Deploy production` workflow pushes the migrations and then deploys on every push to `release`, never on a merge into `main` (see [deploying to the shared environment](documentations/technical_specification/03_provider_setup.md#deploying-to-the-shared-environment) for the steps and the recorded manual exceptions). Keep namespaces, default privileges and RLS as the schema baseline declares them, as described in [provider setup](documentations/technical_specification/03_provider_setup.md#supabase-project). Never push a migration chain onto a project whose state has not been checked.

## Repository layout

- `agent/`: the eve agent definition, instructions and channels. `agent/channels/eve.ts` authorizes every `/eve/v1` route through application code.
- `apps/web/`: the Next.js web app; `/` is the public entry and `/app` hosts the conversation.
- `lib/contracts/` and `lib/server/`: browser-safe contracts and server-only code shared by the agent and the web app.
- `tests/integration/` and `tests/e2e/`: Vitest integration tests and Playwright browser tests. Unit tests live beside their modules.
- `documentations/`: product direction, release scope, research, and explanatory documentation, starting with `01_one_pager.md`.
- `openspec/specs/`: main capability specifications, with detailed behavior in `<capability>/spec.md`.
- `openspec/changes/`: proposed behavior changes and archived implementation records.
- `supabase/`: local Supabase configuration, the desired schema, the reviewed migration chain and database tests.

## Changing KakaoTalk behavior

KakaoTalk has three layers. What the account says and does is decided in the agent and the service, which deploy with every merge to `main`. The relay only connects KakaoTalk to the service: change behavior in the first two, and leave the relay alone.

| To change | Edit |
|---|---|
| How Thyme talks in a group chat, and what it may offer there | `agent/instructions/group-chat.ts` |
| How Thyme talks to a linked host in a 1:1 chat (messages marked `[KakaoTalk]`) | `agent/instructions/host-imessage.ts` |
| What Thyme can do in a group: its tools | `agent/tools/group-chat.ts` and `lib/server/kakaotalk-room-tools.ts` |
| When Thyme answers in a group: the names that call it and the daily limits | `callsAssistant` and `groupSettings` in `lib/server/kakaotalk-groups.ts`, and the `KAKAOTALK_GROUP_*` variables in `.env.example` |
| How calls in a burst share one turn and one reply, and the batch window | `receiveGroupMessage` in `lib/server/kakaotalk-groups.ts`, `lib/server/kakaotalk-group-turn.ts` and `KAKAOTALK_GROUP_BATCH_SECONDS` |
| A room's fixed commands, which run without the model | `lib/server/kakaotalk-room-commands.ts` |
| How a room meeting starts, proceeds and ends | `lib/server/kakaotalk-room-call.ts` and `lib/server/kakaotalk-room-meetings.ts` |
| The fixed lines Thyme posts in a room or sends a host | `ROOM_LINES` and `ROOM_HOST_NOTICES` in `lib/server/channel-texts.ts` |
| What an incoming event does, and what is handed to the relay to send | `lib/server/kakaotalk-receiver.ts` and `lib/server/kakaotalk-outbox.ts` |

The relay is `apps/kakaotalk-mac-relay/`, a daemon on the team's Mac mini beside KakaoTalk for Mac; `apps/kakaotalk-relay/` is the standby phone relay. It reads KakaoTalk's database and posts each new message or membership change as a signed event, types what the outbox hands it, and reports its health, all as [`PROTOCOL.md`](apps/kakaotalk-relay/PROTOCOL.md) describes.

- **The relay reports facts and never decides.** It does not decide whether to answer, what to say or when. Its only rules of its own are the checks that must hold before text leaves the Mac or is typed into a room: a link code in a member's message in a group leaves only as a hash (the group's title is sent as it is), a message is typed only in the room it was claimed for, and nothing is claimed while the screen is locked.
- **A behavior that needs something the relay does not report yet** gets a new field on the event, described in `PROTOCOL.md`, and the decision that uses it stays in `lib/server/`.
- **A merge does not deploy the relay.** It runs from a copy installed on the Mac mini, which the owner replaces by hand ([relay README](apps/kakaotalk-mac-relay/README.md)). Say in the pull request when a change needs that. The helper `helper/KakaoAX.swift` also needs its Accessibility and Full Disk Access grants again after a rebuild.

You do not need the Mac mini to test a behavior change. Unit tests live beside each module, and `tests/integration/group-chat-*.test.ts` and `tests/integration/kakaotalk-*.test.ts` send the webhook events and claim the outbox as the relay does. The evals in `evals/group-chat/` call a paid model: run them only on the owner's word.

The behavior is specified in the `host-kakaotalk-channel`, `host-kakaotalk-mac-relay`, `kakaotalk-group-conversations` and `group-chat-scheduling` changes under `openspec/changes/`. A change in what people see needs its delta there, as [Documentation and specifications](#documentation-and-specifications) says.

## Tooling prerequisites

Use Node.js 24 and npm. Install with `npm ci`, then run the checks CI runs:

```sh
npm run build        # eve build, then next build for apps/web
npm run lint         # oxlint agent apps lib tests
npm run typecheck
npm test             # Vitest unit tests
```

`npm run test:integration` runs Vitest integration tests one file at a time against the local stack (`supabase start`); some start `eve dev` or `eve build` plus `eve start` with a local OpenAI stand-in. `npm run test:e2e` runs Playwright against `next dev`, `eve dev` and the same stand-in on ports 3100 to 3102, all pointed at the local stack (install a browser once with `npx playwright install chromium`); tests sign in through the real local Auth flow, never a bypass route. For local development, fill `.env` from `.env.example`, put local overrides such as the local stack's values in `.env.local`, and run `npm run dev`: it starts the web service on port 3000 and `eve dev` on port 2000, both from the root env files (the process environment wins, then `.env.development.local`, `.env.local`, `.env.development` and `.env`, as eve and Next.js order them), and refuses the shared and release projects. `npm run dev:web` runs only the web service with the same environment; `npm run dev:eve` runs the agent with its terminal UI. Run `npm run jobs:dev` to process locally produced jobs against `DATABASE_URL`; it refuses the shared and release projects.

Assume the GitHub CLI (`gh`), Vercel CLI (`vercel`), and Supabase CLI (`supabase`) are installed and available on `PATH`.

Use Supabase CLI **3.2.0** for this repository and confirm it with `supabase --version`. Coordinate CLI upgrades across the team and recheck the schema workflow when upgrading.

Use OpenSpec CLI **1.14.0** with the core profile and Codex integration. Install it with `brew install openspec` (macOS) or `npm install -g @fission-ai/openspec@1.14.0` (Node.js 20.19.0+), then verify with `openspec --version`. Initialize a fresh checkout with `openspec init --tools codex --profile core`. After a coordinated CLI upgrade, run `openspec update` in this repository and review the generated skill changes.

## Domain and DNS

The product is **Find Me a Time**, and its purchased domain is **findmeatime.com**. Cloudflare is the registrar and authoritative DNS provider. Keep Cloudflare nameservers while the domain is registered there; app hosting can use Vercel independently.

Use the official Cloudflare CLI, `cf` (also available as `cloudflare`), for DNS management. The verified version is **1.0.0-beta.12**. Install with `npm install --global cf@1.0.0-beta.12` using Node.js 22.18+, and check with `cf --version`. Since the CLI is in beta, verify command syntax after upgrades.

- Authenticate with `cf auth login`, then verify with `cf auth whoami`. For non-interactive automation, use `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; scope the token to the required account, zone, and permissions. Keep tokens, local authentication files, and `.cloudflare/` CLI caches out of Git.
- Discover commands with `cf cli search "create a DNS record"`, using only the action and resource type in search queries. Inspect the selected command's `--help` or `cf schema` output for arguments and request fields.
- Inspect the zone with `cf zones list --name findmeatime.com` and existing records with `cf dns records list --zone findmeatime.com`. Retrieve account and zone IDs from the authenticated account rather than guessing them.
- Create records with `cf dns records create --zone findmeatime.com --body '<JSON>'`. Preview changes with `--dry-run`, using the actual zone ID instead of the domain name because dry runs do not resolve names. Preserve unrelated records, including email and verification records. Re-read records after a change to verify the resulting state.

For Vercel deployments:

1. Identify the intended Vercel team and project, then attach the domain with `vercel domains add findmeatime.com <project-name>` in that scope.
2. Run `vercel domains inspect findmeatime.com` to obtain the exact required DNS records. Use its current values rather than copying generic IP addresses or CNAME targets.
3. Apply those records through `cf`, with `proxied: false` for Vercel web records (DNS only). `vercel dns` does not manage records hosted on Cloudflare nameservers.
4. Verify with `vercel domains inspect findmeatime.com`, DNS lookup, and an HTTPS request to the expected deployment. An active Cloudflare zone alone does not establish that the app is connected.

References: [Cloudflare CLI setup](https://developers.cloudflare.com/cf/get-started/), [DNS management](https://developers.cloudflare.com/cf/get-started/resources/), and [Vercel custom domains](https://vercel.com/docs/domains/set-up-custom-domain).

## Working agreements

- Read the relevant files before editing and avoid guessing the product architecture or dependencies.
- Lean on the reference repositories. Before designing or implementing a module, read how the [reference repositories](documentations/technical_specification/02_frontend_architecture.md#reference-repositories) structure, style and test the same thing, and follow their architecture and design wherever our contracts do not say otherwise. Name the repository and revision you followed in the pull request.
- Keep secrets, credentials, and local environment files out of Git. Add examples when configuration needs to be shared.
- Run the relevant checks for files you change, and report any checks that cannot run.
- Ask the user for one thing at a time. A conversation shows one small card or question at once, never a stack to scroll through; follow [one thing to think about at once](documentations/03_design_principles.md#4-one-thing-to-think-about-at-once) and the card recipe in `DESIGN.md`.
- For every feature change, check whether product, UX, technical, setup, or API documentation needs updating. Update the owning documents in the same change when behavior or setup changes; if no update is needed, say why in the final report.

## Documentation and specifications

Keep the documents complementary rather than duplicating the same requirements:

- `documentations/` owns product purpose, audience, release scope, research, and explanations such as architecture overviews. The one-pager and PRD describe product intent; link to capability specs for detailed behavior.
- `openspec/specs/<capability>/spec.md` owns the current agreed behavioral contract for that capability, including requirements and observable scenarios. Keep it aligned with completed, verified changes.
- `openspec/changes/<change-name>/` owns proposed deltas, their rationale, technical decisions when needed, and implementation tasks. Pending requirements stay here until the change is completed and archived into the main specs.

Use OpenSpec for substantial feature or behavior changes. Routine documentation edits, maintenance, and small fixes that preserve existing behavior do not need a new proposal. Start with a bounded change, review its requirements, implement and test it, then archive it to update the main specs. Do not promote unresolved PRD decisions or draft requirements into settled specifications.

Give each change one tracking issue and link them both ways: the issue names the change, and `proposal.md` names the issue number. Do not open an issue per `tasks.md` item; split off a sub-issue only when part of the change goes to another person or pull request, which makes the tracking issue an epic (see [Git workflow and pull requests](#git-workflow-and-pull-requests)). Pull requests that implement part of a change refer to the issue without a closing keyword, such as `Part of #N`, and the pull request that archives the change, even if it also implements it, closes it with `Closes #N`. Before archiving, update the deltas with what implementation changed. An archived change is a record: change the behavior later with a new change, not by editing the archive.

If product documents and capability specs disagree, resolve the discrepancy explicitly before implementing the affected behavior. Update the owning document and its links instead of silently choosing one interpretation or maintaining conflicting copies.

OpenSpec validation checks artifact structure and specification consistency; it does not prove the implementation works. Run relevant automated tests and review the code before treating a change as complete. Keep `openspec/config.yaml`, specifications, change artifacts, and generated project skills in Git.

Reference: [OpenSpec quickstart](https://openspec.dev/docs/quickstart).

## Korean translations

`ko/` mirrors the English documents as review translations for the team; the English documents are authoritative. Do not read, search or quote `ko/` unless the user asks for a translation or names a Korean file. The root `.ignore` hides `ko/` from ripgrep-based search, and the project settings ask before a file under `ko/` is read. When an English document changes, regenerate its Korean mirror from the English source instead of editing the Korean file by hand, keep the first-line banner that names the source, and keep headings, tables, links and Mermaid blocks structurally identical.

## Git branch conventions

- `main` is the integration branch. Use a topic branch and a pull request for changes; do not commit directly to `main`.
- `release` is the deployed branch: production and the shared Supabase project follow it, and only the repository owner moves it. It takes `main` by fast-forward (`git push origin <main revision>:release`), so it never holds a commit `main` lacks. An urgent fix for production goes into `main` first and then reaches `release` by fast-forward; if `main` holds work that must not ship yet, the fix may go to `release` through a pull request based on it; then merge `release` back into `main` at once, so the next fast-forward still works. Never cherry-pick a migration onto `release` ahead of an earlier one that `main` has.
- Name new branches `<type>/<short-description>`, using the commit types below and lowercase letters, digits, and hyphens within each segment. Examples: `fix/booking-timezone` and `docs/branch-conventions`. Do not use the `codex/` prefix. Follow an explicit user-provided branch name when given.
- Keep each branch focused on one feature, fix, or documentation task. When implementing an OpenSpec change, reuse its change name as the description where practical, such as `feat/connect-google-calendars`.
- Start new, independent work from the latest `origin/main` after fetching. Continue an existing task on its existing branch; use another base only when the task explicitly depends on it.
- Inspect the current branch and working tree before switching or creating branches. Preserve unrelated local changes; use a separate worktree when isolation is needed. Do not rename an existing branch just to match this convention.
- Keep shared branch history intact. Do not force-push or rebase a shared branch without explicit authorization.
- Delete a topic branch after its pull request is merged and its work is no longer needed. Do not delete branches with unmerged work or active worktrees.

## Git workflow and pull requests

The four-person team uses GitHub Flow, starting from an issue: issue -> `main` -> short-lived working branch -> pull request -> review and checks -> merge -> branch deletion. Keep `main` ready to deploy as application code is added; use working branches for incomplete work.

- Before starting work or opening an issue, check whether the work is already tracked or under way: search open and closed issues (`gh issue list --state all --search "<words>"`) and open pull requests (`gh pr list --search "<words>"`). Reuse a matching open issue instead of opening a duplicate. When a closed issue or merged pull request already covers the work, confirm the problem remains before reopening the issue or opening a new one.
- Start every piece of work from an issue, so the team can see who is doing what and two people do not do the same work. Assign yourself when you start (`gh issue edit <N> --add-assignee @me`). If someone else holds the issue or has a pull request open for it, ask them before taking it over.
- Link every pull request to its issue with `Closes #N` or `Part of #N`. Only a hotfix, an urgent fix for a broken `main` or deployment, may go without an issue, and its description says it is a hotfix.
- Create each working branch from the latest `main` and give it one bounded purpose, named as described in the branch conventions above.
- Keep PRs small and separate unrelated changes. Describe the resulting behavior, rationale, and validation, including any checks that could not run. Reflect new changes on `main` regularly and resolve conflicts before merging.
- Write the PR description with the sections of [`.github/pull_request_template.md`](.github/pull_request_template.md). GitHub fills it in on the web, but `gh pr create --body` does not, so agents copy its sections themselves.
- Open issues for bugs, document or specification mismatches, feature ideas and planned tasks with the forms in `.github/ISSUE_TEMPLATE/`; blank issues are disabled. Issues track ideas and work. The requirements of a substantial behavior change live in its OpenSpec change, and the tracking issue links to that change, or to the pull request that adds it, instead of restating them.
- Group related issues that land as separate pull requests, often by different people, under an epic. An epic is a parent issue opened with the Epic form and titled with an `(epic)` suffix; it states the shared goal and lists the planned pieces. The organization has no Epic issue type, so the form and the title mark it. Add each piece as a sub-issue (`gh issue create --parent <N>`, or **Create sub-issue** on the epic), and keep one level: a sub-issue is not itself an epic. Do not open an epic for work that one pull request covers.
- A pull request closes its own sub-issue with `Closes #N` and never closes the epic. Close the epic when its last sub-issue closes, or say in it why the remaining ones were dropped. When an OpenSpec change is split this way, its tracking issue is the epic and the pull request that archives the change closes it.
- All changes to `main` go through a PR. Require approval from at least one teammate other than the author and passing relevant CI checks before merging.
- Branch protection on `main` requires one approval (a new push dismisses earlier approvals), resolved review conversations, and the `application` and `documentation` checks on a branch that is up to date with `main`. Administrators can bypass it.
- Use **Squash and merge** by default so each PR becomes one logical commit on `main`. Use the commit-message format below for the PR title and final squash message, and preserve useful Lore decision context in the final message.
- Use **Rebase and merge** as an exception when the PR's individual commits are already meaningful, independently reviewable, and worth retaining. Ordinary PRs do not need merge commits.
- GitHub deletes the remote branch when its PR merges. Delete the local branch and start the next task from the latest `main`, especially after a squash merge. Coordinate with teammates before rewriting history on shared branches.

Use this workflow without a permanent `develop` branch. The one other long-lived branch is `release`, which only records what is deployed (see [Git branch conventions](#git-branch-conventions)); `main` stays where work lands. Reconsider Git Flow if the project needs concurrent supported versions.

References: [GitHub Flow](https://docs.github.com/en/get-started/using-github/github-flow) and [PR merge methods](https://docs.github.com/en/pull-requests/reference/pull-request-merges).

## Commit messages

Use Conventional Commit types with the Lore Commit Protocol. Start every commit message with `type(scope): intent`; the scope is optional. Keep the intent concise, use an imperative verb, and explain why the change is needed.

Types:

- `feat`: new functionality.
- `fix`: bug correction.
- `docs`: documentation.
- `refactor`: code restructuring without behavior changes.
- `test`: tests.
- `build`: dependencies or build tooling.
- `ci`: CI configuration.
- `chore`: other maintenance.
- `perf`: performance improvements.
- `revert`: reversing a commit.

Use a short scope naming the affected area, such as `supabase`, `product`, or `git`. Example: `docs(supabase): align schema guidance with pg-delta`.

Add an optional body for rationale and git-native Lore trailers when they provide decision context:

```text
Constraint: <external constraint that shaped the decision>
Rejected: <alternative considered> | <reason for rejection>
Confidence: <low|medium|high>
Scope-risk: <narrow|moderate|broad>
Directive: <forward-looking warning for future modifiers>
Tested: <what was verified>
Not-tested: <known gaps in verification>
```

Use `Rejected:` to record alternatives future modifiers should not revisit and `Directive:` for warnings. Include only trailers that add useful context.

## AI usage records

Each task is one branch, and each task reports the Claude Code and Codex tokens and agent working time spent on it.

- One-time setup per clone: `git config core.hooksPath .githooks`. The pre-commit hook then runs `node scripts/ai-usage.mjs record --stage` on every commit, which reads the local Claude Code and Codex logs (CLI and desktop app) and updates `ai-usage/<branch>/<git user.email>.json`. It stores token counts and agent time only, never prompts.
- Usage is attributed by the working directory and by which branch that worktree had checked out at the time, so run agents inside the repository (or its worktrees). Start every new task's session on its own new branch: a session opened on another task's branch or worktree is counted toward that task. When working on several tasks in parallel, create the branch and worktree first (`git worktree add -b feat/new ../new`) and start the session there. The post-checkout hook logs every branch switch and `git worktree add` to `.git/ai-usage-branches.log`, so usage in worktrees that were later removed still counts; set up the hooks before creating task worktrees. Cloud sessions (Claude Code on the web, Codex cloud) leave no local logs and are not recorded.
- Usage after the last commit is picked up by the next commit. Commit once more before asking for review if agents ran since.
- Do not edit `ai-usage/` files by hand. `node scripts/ai-usage.mjs report [branch]` prints the table; the `AI usage` workflow posts it as a comment on each pull request.

## Shared skills

Project skills live in `.agents/skills/`. Read the matching `SKILL.md` before working in its area:

- `supabase`: Supabase CLI, Auth, database, Storage, Realtime, and Edge Functions. Start documentation lookups from the index at [supabase.com/llms.txt](https://supabase.com/llms.txt); each listed page can be fetched as Markdown.
- `supabase-postgres-best-practices`: Postgres schema, queries, indexes, and RLS.
- `shadcn`: shadcn/ui components and configuration, if the team adopts shadcn/ui.
- `motion`: animation with Motion and CSS (best practices, docs search, CSS springs, performance audits), installed by the Motion AI Kit (`npx motion-ai`, project scope, Claude Code and Codex). Claude Code reads its copy in `.claude/skills/motion/` and has the `motion-reviewer` agent in `.claude/agents/`. Both agents get Motion's hosted MCP servers (`motion`, `motion-plus`) from `.mcp.json` and `.codex/config.toml`; Motion+ features need each person to sign in from their agent. Re-run the installer to update; it overwrites these files.
- `openspec-*`: generated core workflows for exploring, proposing, applying, and archiving behavior changes.
- `agent-ready-batch`: turns open issues into pull requests. It checks open issues against `origin/main` with read-only subagents and proposes relabels and closes, groups the `agent-ready` issues that are similar or depend on each other, and starts one Claude Code session per group in that group's own worktree from `origin/main`, on this machine or on another over SSH, so the AI usage record lands on that group's branch. Each session implements, tests, opens the pull request and has a reviewer subagent check it. When asked, the skill also merges the batch's pull requests in a conflict-aware order and verifies main afterwards. Claude Code reaches it through the `.claude/skills/agent-ready-batch` link. Label an issue `agent-ready` when a coding agent can do it from the repository alone, and `needs-human` when it needs a team decision, real-device or console work, research or review.
- `browser-qa`: a full local QA pass that a Claude Code or Codex session runs on its own before and after merges. In a fresh worktree of `origin/main` it resets the local stack, runs pgTAP, the integration and Playwright suites (rerunning failures once to tell flakes apart), then walks the testing-baseline flows in a real browser against `npm run qa:stack`, which starts the browser tests' services and stand-ins with a control page that signs in test hosts. It writes a dated report under the ignored `output/` folder and drafts bug issues, which it opens only after the user confirms. It lists what it cannot cover: real devices and messengers, real Google, AgentMail and paid-model judgment. Claude Code reaches it through the `.claude/skills/browser-qa` link; Codex reads `.agents/skills/browser-qa/SKILL.md`.
- `qa-reset`: wipes every account and all app data on the shared project `anelszynxtvxoxqvzgqt` so a QA round starts from an empty database. It shows a dry run of what would go, and on an explicit request in the conversation wipes every `app` table except `email_receivers` and all Auth users in one transaction, then checks that they are empty. It changes data only, never schema, and cannot reach calendar events or messages already sent. Claude Code reaches it through the `.claude/skills/qa-reset` link; Codex reads `.agents/skills/qa-reset/SKILL.md`.

## Supabase schema changes

This repository uses **pg-delta**, enabled by `[experimental.pgdelta]` in `supabase/config.toml`. Keep the desired schema in `supabase/schemas/` and commit generated migrations in `supabase/migrations/`.

1. Edit the SQL files under `supabase/schemas/` for tables, RLS policies, grants, functions, and triggers. pg-delta orders dependencies automatically; do not configure `[db.migrations].schema_paths`.
2. Generate a migration without applying it: `supabase db schema declarative sync --name <short_snake_case_name> --no-apply`. The local stack does not need to be stopped. This compares declarative files against migration history; direct changes in Studio or the SQL editor are not captured. `supabase db diff` compares live database state and does not read declarative files.
3. Review every generated SQL file in `supabase/migrations/`, including operation order, grants, and destructive changes. pg-delta remains pre-1.0. Keep data backfills and unsupported schema changes in separate versioned migrations created with `supabase migration new <name>`; keep seed data in seed files.
4. Run `supabase start`, then `supabase db reset --local` to verify that the full migration chain rebuilds the disposable local database. Reset deletes local data. Run relevant app and database tests when schema behavior changes.
5. Commit the schema files, generated migration, and any `config.toml` change together. Treat existing migrations as history; make a new migration for later changes.

Only deploy migrations to a remote Supabase project after the team has linked and identified the intended environment. Review the pending migrations with `supabase db push --remote --dry-run` before `supabase db push --remote` (Supabase CLI 3 pushes to the local database unless `--remote` is given).

Team environments: each teammate develops against their own personal Supabase project and local `eve dev`; the shared project `anelszynxtvxoxqvzgqt` receives migrations only from CI on a push to `release` and is never edited through Studio. Generating a migration needs Docker, so a teammate with Docker generates it inside the same pull request. See [environments and collaboration](documentations/technical_specification/03_provider_setup.md#environments-and-collaboration) for the full structure and the trigger for adding a release environment.

References: [Diff engines](https://supabase.com/docs/guides/local-development/diff-engines) and [Declarative database schemas](https://supabase.com/docs/guides/local-development/declarative-database-schemas).
