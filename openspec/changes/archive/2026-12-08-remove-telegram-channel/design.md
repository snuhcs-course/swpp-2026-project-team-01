# Design

## 1. Remove, don't hide

WhatsApp is hidden behind `WHATSAPP_OFFERED` because it may come back. Telegram will not, so it is removed rather than switched off: no flag, no dormant transport, no channel value in the database. Keeping a dead channel would leave a webhook that accepts updates, a transport to maintain and tests that exercise nothing users can reach.

Rejected: a `TELEGRAM_OFFERED` flag like WhatsApp's | the owner dropped the channel, so nothing would turn it back on.

## 2. Delete Telegram records, then tighten the checks

The checks cannot drop `telegram` while a row still has it, so a hand-written data migration runs first and deletes Telegram rows from `imessage_outbox` (with every `edit_markup` and `callback_answer` row), `jobs` (`telegram_buttons`, `telegram_typing`), `imessage_receipts`, `unlinked_sender_texts`, `channel_usage_days`, `requester_imessage_bindings`, `imessage_bindings` and `imessage_links`. Deleting rather than ending bindings is required because an ended binding still carries its channel. The shared project was wiped on 2026-12-04, so this only affects local and personal databases. The pg-delta migration generated from `supabase/schemas/` then replaces the checks and drops the outbox `buttons` column.

Rejected: keeping `telegram` in the checks for history | nothing reads those rows, and usage history of a removed channel is not needed.

## 3. Shared machinery that only Telegram used

Some outbox and transport features existed only for Telegram: inline keyboards stored on the row, their retirement job, `edit_markup` and `callback_answer` rows, per-chat spacing, the typing-refresh job, cat stickers, the blocked-bot rejection and the rate-limit requeue. These go with the channel. Anything another channel still uses stays: WhatsApp's sealed reply buttons, the KakaoTalk relay's sender names (`sender_name_ciphertext` and its clearing trigger) and SMS delivery reports.

## 4. Specs

The two Telegram capabilities are removed requirement by requirement. Their device-order and one-channel rules already exist without Telegram in `host-whatsapp-channel`, which the open `sms-channel` change brings up to date for SMS. Other capabilities only drop Telegram from their lists. The open `sms-channel` and `thyme-mood-cats` changes had deltas for the removed capabilities; those deltas are deleted so the changes can still be archived, and their remaining Telegram mentions are dropped.

## 5. Android while SMS is down

Telegram used to be Android's channel when SMS was down or unconfigured and WhatsApp was hidden. Without it, the fallback that shows any configured channel would have offered Android iMessage, which it cannot use. Android now falls back to any configured channel except iMessage (in practice KakaoTalk), and shows iMessage only when it is the deployment's one channel, as in a local setup.
