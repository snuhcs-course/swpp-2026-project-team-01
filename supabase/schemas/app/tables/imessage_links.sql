-- Attempts to link a host's iMessage (host-imessage-channel design 4 and 6). A
-- code attempt holds the FMAT- code as its SHA-256 and sealed (context
-- imessage_link_code:{id}) so the card can show it again after a reload while it
-- is pending; when the host's message carrying it arrives, the attempt becomes
-- received with the sealed sender and conversation (context
-- imessage_link_sender:{id}) and waits for Confirm and link until confirm_by. A
-- fallback attempt holds the entered number sealed and as a keyed hash, and the
-- six-digit code only as a keyed hash; it is never shown. A confirmed attempt is
-- linked and names its binding. Ended attempts hold no sealed value.
-- A code attempt started from the iMessage start on the public page, before
-- sign-in, has no host yet: it belongs to the browser whose HttpOnly cookie
-- hashes to starter_hash, counts against its source_hash, and the Google sign-in
-- callback of that browser gives it to the signed-in host (D15).
-- channel is the platform whose message may complete the attempt
-- (host-whatsapp-channel design 6); a fallback attempt is iMessage only.
-- A code attempt started from a guest's booking page belongs to that request
-- (request_id; guest-flow-completion design 1); confirming it creates a
-- requester_imessage_bindings row, which binding_id then names. A guest may link
-- iMessage, WhatsApp, Telegram or SMS (guest-whatsapp-link design 1,
-- guest-telegram-link design 1, sms-channel D2).
-- line_number is the shared-pool number Photon assigned when an iMessage code
-- attempt registered the entered number as a project user; the screens address
-- it (imessage-number-registration design 2). The entered number is not stored.
-- A WhatsApp attempt registers the number too but keeps no line_number: its
-- screens address PHOTON_WHATSAPP_NUMBER (guest-whatsapp-link design 4).
-- sender_name_ciphertext is a Telegram sender's first name and @username, sealed
-- with the sender, for Confirm and link (host-telegram-channel design 3); the
-- trigger imessage_links_clear_sender_name clears it with the sender.
-- An SMS attempt (sms-channel design 5) carries the version of the SMS consent
-- text the person ticked and when the service received it; no other channel
-- carries one. The binding's lasting record is app.sms_consents.
CREATE TABLE "app"."imessage_links" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "host_account_id" uuid REFERENCES "app"."host_accounts" ("id") ON DELETE CASCADE,
  "request_id" uuid REFERENCES "app"."requests" ("id") ON DELETE CASCADE,
  "channel" text NOT NULL DEFAULT 'imessage' CHECK ("channel" IN ('imessage', 'whatsapp', 'telegram', 'kakaotalk', 'sms')),
  "method" text NOT NULL CHECK ("method" IN ('code', 'fallback')),
  "starter_hash" text CHECK ("starter_hash" ~ '^[0-9a-f]{64}$'),
  "source_hash" text CHECK ("source_hash" ~ '^[0-9a-f]{64}$'),
  "state" text NOT NULL DEFAULT 'pending' CHECK (
    "state" IN ('pending', 'received', 'linked', 'voided', 'expired', 'cancelled')
  ),
  "code_hash" text UNIQUE CHECK ("code_hash" ~ '^[0-9a-f]{64}$'),
  "code_ciphertext" text,
  "phone_hash" text CHECK ("phone_hash" ~ '^[0-9a-f]{64}$'),
  "phone_ciphertext" text,
  "sealed_key_id" text,
  "fallback_code_hash" text CHECK ("fallback_code_hash" ~ '^[0-9a-f]{64}$'),
  "fallback_expires_at" timestamptz,
  "sends" integer NOT NULL DEFAULT 0 CHECK ("sends" >= 0),
  "last_sent_at" timestamptz,
  "wrong_entries" integer NOT NULL DEFAULT 0 CHECK ("wrong_entries" >= 0),
  "line_number" text CHECK ("line_number" ~ '^\+[1-9][0-9]{6,14}$'),
  "sender_hash" text CHECK ("sender_hash" ~ '^[0-9a-f]{64}$'),
  "sender_ciphertext" text,
  "sender_name_ciphertext" text,
  "space_ciphertext" text,
  "sender_key_id" text,
  "received_by_receipt_id" uuid,
  "binding_id" uuid,
  "sms_consent_version" text CHECK (char_length("sms_consent_version") BETWEEN 1 AND 40),
  "sms_consent_at" timestamptz,
  "expires_at" timestamptz NOT NULL,
  "confirm_by" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "ended_at" timestamptz,
  CONSTRAINT "imessage_links_method_values" CHECK (
    ("method" = 'code' AND "code_hash" IS NOT NULL AND "phone_hash" IS NULL)
    OR ("method" = 'fallback' AND "code_hash" IS NULL AND "phone_hash" IS NOT NULL)
  ),
  CONSTRAINT "imessage_links_ended" CHECK (("state" IN ('pending', 'received')) = ("ended_at" IS NULL)),
  CONSTRAINT "imessage_links_ended_cleared" CHECK (
    "ended_at" IS NULL
    OR ("code_ciphertext" IS NULL AND "phone_ciphertext" IS NULL AND "sender_ciphertext" IS NULL
        AND "space_ciphertext" IS NULL AND "fallback_code_hash" IS NULL)
  ),
  CONSTRAINT "imessage_links_owner" CHECK (
    ("host_account_id" IS NOT NULL AND "request_id" IS NULL)
    OR ("request_id" IS NOT NULL AND "host_account_id" IS NULL AND "method" = 'code')
    OR ("host_account_id" IS NULL AND "request_id" IS NULL AND "method" = 'code' AND "starter_hash" IS NOT NULL AND "source_hash" IS NOT NULL)
  ),
  CONSTRAINT "imessage_links_fallback_channel" CHECK ("method" <> 'fallback' OR "channel" = 'imessage'),
  CONSTRAINT "imessage_links_line_number_channel" CHECK ("line_number" IS NULL OR "channel" = 'imessage'),
  CONSTRAINT "imessage_links_sender_name" CHECK ("sender_name_ciphertext" IS NULL OR "sender_ciphertext" IS NOT NULL),
  CONSTRAINT "imessage_links_sms_consent" CHECK (
    ("channel" = 'sms' AND "sms_consent_version" IS NOT NULL AND "sms_consent_at" IS NOT NULL)
    OR ("channel" <> 'sms' AND "sms_consent_version" IS NULL AND "sms_consent_at" IS NULL)
  ),
  CONSTRAINT "imessage_links_received" CHECK ("state" <> 'received' OR ("sender_hash" IS NOT NULL AND "confirm_by" IS NOT NULL))
);

CREATE UNIQUE INDEX "imessage_links_open_host_key" ON "app"."imessage_links" ("host_account_id") WHERE "state" IN ('pending', 'received');

CREATE UNIQUE INDEX "imessage_links_open_starter_key" ON "app"."imessage_links" ("starter_hash")
  WHERE "host_account_id" IS NULL AND "request_id" IS NULL AND "state" IN ('pending', 'received');

CREATE UNIQUE INDEX "imessage_links_open_request_key" ON "app"."imessage_links" ("request_id") WHERE "state" IN ('pending', 'received');

CREATE INDEX "imessage_links_request_created_idx" ON "app"."imessage_links" ("request_id", "created_at")
  WHERE "request_id" IS NOT NULL;

CREATE INDEX "imessage_links_source_created_idx" ON "app"."imessage_links" ("source_hash", "created_at")
  WHERE "source_hash" IS NOT NULL;

CREATE INDEX "imessage_links_host_created_idx" ON "app"."imessage_links" ("host_account_id", "created_at");

CREATE INDEX "imessage_links_fallback_sent_idx" ON "app"."imessage_links" ("last_sent_at") WHERE "method" = 'fallback';

ALTER TABLE "app"."imessage_links" ENABLE ROW LEVEL SECURITY;
