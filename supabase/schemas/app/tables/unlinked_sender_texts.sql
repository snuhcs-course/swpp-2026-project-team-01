-- The text of a direct message from a sender whose messenger is not linked to a
-- Find Me a Time account (#587; link-on-code design 7), kept so the operator can
-- fix linking problems: a text or command receipt from a sender with no active,
-- usable binding and no guest binding, answered with the unlinked reply
-- (unlinked_reply), or not answered because one was sent within the day
-- (ignored), or carrying a code that was refused (link_refused). Group
-- conversations, linked hosts' and guests' messages are never kept.
-- link_code_shape is what the text carried toward a link code (lib/server/
-- link-code.ts). The receipt job writes a row only while LINK_TEXT_PUBLIC_KEY is
-- configured, sealing the text to that operator public key (context
-- unlinked_sender_text:{id}); key_id is the key's fingerprint. Only the
-- operator's private key, held outside the deployment, opens it through
-- `npm run admin -- diagnostics unlinked-texts`; the token key cannot. The row
-- holds no sender, conversation or host. app.cleanup_imessage_records deletes it
-- once expires_at passes, 7 days after it was received.
CREATE TABLE "app"."unlinked_sender_texts" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "channel" text NOT NULL CHECK ("channel" IN ('imessage', 'whatsapp', 'telegram', 'kakaotalk', 'sms')),
  "link_code_shape" text NOT NULL CHECK ("link_code_shape" IN ('code', 'unparsed', 'prefix_only', 'none')),
  "outcome" text NOT NULL CHECK ("outcome" IN ('unlinked_reply', 'ignored', 'link_refused')),
  "text_ciphertext" text NOT NULL CHECK (char_length("text_ciphertext") BETWEEN 1 AND 20000),
  "key_id" text NOT NULL CHECK ("key_id" ~ '^[0-9a-f]{16}$'),
  "received_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL DEFAULT now() + interval '7 days'
);

CREATE INDEX "unlinked_sender_texts_expires_idx" ON "app"."unlinked_sender_texts" ("expires_at");

ALTER TABLE "app"."unlinked_sender_texts" ENABLE ROW LEVEL SECURITY;
