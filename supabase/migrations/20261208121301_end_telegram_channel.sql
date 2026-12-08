-- remove-telegram-channel (#653): Telegram is no longer a channel. Before the
-- next migration drops 'telegram' from the channel checks, the Telegram outbox
-- rows (and the Telegram-only edit_markup and callback_answer rows), receipts,
-- unlinked-sender texts, usage days, guest and host bindings and link attempts
-- are deleted, with the Telegram button and typing jobs. The shared project was
-- wiped on 2026-12-04, so this only clears local and personal databases.
-- Receipt jobs that named a deleted Telegram receipt find nothing and finish.

DELETE FROM "app"."imessage_outbox"
WHERE "channel" = 'telegram' OR "kind" IN ('edit_markup', 'callback_answer');

DELETE FROM "app"."jobs" WHERE "kind" IN ('telegram_buttons', 'telegram_typing');

DELETE FROM "app"."imessage_receipts" WHERE "channel" = 'telegram';

DELETE FROM "app"."unlinked_sender_texts" WHERE "channel" = 'telegram';

DELETE FROM "app"."channel_usage_days" WHERE "channel" = 'telegram';

DELETE FROM "app"."requester_imessage_bindings" WHERE "channel" = 'telegram';

DELETE FROM "app"."imessage_bindings" WHERE "channel" = 'telegram';

DELETE FROM "app"."imessage_links" WHERE "channel" = 'telegram';
