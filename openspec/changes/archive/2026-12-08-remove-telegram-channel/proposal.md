# Proposal

Tracking issue: #653

## Why

On 2026-12-04 the owner dropped Telegram from Find Me a Time ([decision log](../../../../documentations/technical_specification/08_decision_log.md#telegram-channel-dropped)). The product's messengers are iMessage on Apple devices, SMS through the SMS Gate gateway phone on every other device, WhatsApp and KakaoTalk. SMS now reaches non-Apple phones without an app or an account, which was the reason Telegram was added. Production still offers Telegram on the host link screens, the guest booking page and the agent connect page, and still serves its webhook, so a person can link a channel the team no longer supports.

## What Changes

- **Offered nowhere.** `telegram` leaves `MESSAGING_CHANNELS`, `GUEST_CHANNELS` and the per-device order. Android gets SMS, then WhatsApp; iPhone, iPad and Mac get iMessage, then WhatsApp and SMS; other computers get SMS, then iMessage and WhatsApp. KakaoTalk stays "Use KakaoTalk instead". The host link card and link step, the landing's `/?flow=telegram` start, the guest's **Get updates in Telegram**, the agent connect page and the privacy policy drop Telegram.
- **No Telegram code path.** The `/telegram/webhook` route, the Bot API transport and client, the Telegram receipt handling (button taps and blocked-bot updates), inline decision buttons and their retirement job, `edit_markup` and `callback_answer` outbox rows, chat spacing, the typing-refresh job, Thyme's cat stickers, the Telegram texts, `npm run telegram:webhook` and the `TELEGRAM_*` environment variables are removed with their tests. WhatsApp's own reply buttons stay.
- **Records.** A data migration deletes every Telegram link attempt, host and guest binding, receipt, unlinked-sender text, usage day, outbox row and Telegram job. The schema migration then drops `telegram` from every `channel` check and from `channel_usage`, and drops the outbox's `buttons` column, its index and the `edit_markup` and `callback_answer` kinds. The shared project was wiped on 2026-12-04, so no real binding is lost. `sender_name_ciphertext` stays for KakaoTalk.
- **Specs.** The `host-telegram-channel` and `guest-telegram-channel` capabilities are removed. Other capabilities drop Telegram from their channel lists. Open changes whose deltas targeted the removed capabilities (`sms-channel`, `thyme-mood-cats`) drop those deltas and their Telegram mentions.

## Impact

- Code: `lib/contracts/messaging-channel.ts`, `lib/contracts/requester-imessage.ts`, `lib/server/` (outbox, receipts, links, commands, notices, jobs, texts), `agent/channels/`, `agent/instructions/`, `apps/web/` link screens and booking cards, `vercel.ts`, `package.json`, `.env.example`.
- Database: two migrations, `supabase/schemas/app/` channel checks and the outbox table.
- Operations: after the deploy, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` and `TELEGRAM_WEBHOOK_SECRET` can be removed from Vercel, and the bot's webhook deleted with BotFather or `deleteWebhook`. Until then Telegram's retries to the removed route get `404`.
- Documentation: the one-pager, PRD, user experience and technical documents drop Telegram, `03_provider_setup.md` loses its Telegram section, and the decision log records the decision.
