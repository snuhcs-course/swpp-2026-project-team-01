## 1. Contracts and screens

- [x] 1.1 Remove `telegram` from `MESSAGING_CHANNELS`, `GUEST_CHANNELS`, `ConfiguredChannels` and the per-device order, and remove the Telegram link helpers and `[Telegram] ` marker.
- [x] 1.2 Remove Telegram from the host link card and link step, the landing start, the guest booking cards, the agent connect page, the note review exit and the privacy policy.

## 2. Server and agent

- [x] 2.1 Remove the Telegram webhook channel, receiver, Bot API transport, jobs and texts, and the Telegram branches in links, receipts, commands, notices, the outbox and the job worker.
- [x] 2.2 Remove Telegram from the agent instructions, tool descriptions and evals.
- [x] 2.3 Remove `npm run telegram:webhook`, the `/telegram/` route in `vercel.ts` and the `TELEGRAM_*` variables in `.env.example`.

## 3. Database

- [x] 3.1 Add a data migration that deletes Telegram records and jobs.
- [x] 3.2 Drop `telegram` from the channel checks and `channel_usage`, and drop the outbox `buttons` column and Telegram-only kinds, through pg-delta.
- [x] 3.3 Update the pgTAP tests.

## 4. Specs and documents

- [x] 4.1 Remove the `host-telegram-channel` and `guest-telegram-channel` capabilities and drop Telegram from the other capabilities.
- [x] 4.2 Drop the deltas of open changes that targeted the removed capabilities.
- [x] 4.3 Update the product, UX and technical documents, record the decision, and regenerate the `ko/` mirrors.

## 5. Verification

- [x] 5.1 Run build, lint, typecheck, unit, integration, Playwright and database tests, `openspec validate --all --strict` and `npm run check:docs`.
