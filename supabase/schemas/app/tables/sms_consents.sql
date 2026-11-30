-- Proof that a person opted in to SMS (sms-channel design 4, D15). A link
-- attempt carries the consent text version and time, but attempts are deleted
-- 30 days after they end, so each SMS binding writes one row here in its own
-- transaction and closes it when the binding ends. role says whether the
-- binding is a host's (app.imessage_bindings) or a guest's
-- (app.requester_imessage_bindings); binding_id names it without a foreign key,
-- because the binding is deleted 30 days after it ends and this row stays.
-- ended_reason is why it ended: unlinked, opted_out (an SMS opt-out keyword),
-- replaced (another channel or binding took its place, or the guest binding
-- moved to a revised request), failed (a report that the number cannot receive
-- SMS) or ended (the guest binding's request ended, or the binding was deleted
-- with its account or request). app.close_sms_consent closes the row whenever
-- its binding ends, so no row stays open after its binding. The row holds the sender's keyed hash, never
-- the number. app.cleanup_imessage_records deletes it four years after it ended.
CREATE TABLE "app"."sms_consents" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "sender_hash" text NOT NULL CHECK ("sender_hash" ~ '^[0-9a-f]{64}$'),
  "role" text NOT NULL CHECK ("role" IN ('host', 'guest')),
  "binding_id" uuid NOT NULL,
  "consent_version" text NOT NULL CHECK (char_length("consent_version") BETWEEN 1 AND 40),
  "consented_at" timestamptz NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "ended_at" timestamptz,
  "ended_reason" text CHECK ("ended_reason" IN ('unlinked', 'opted_out', 'replaced', 'failed', 'ended')),
  CONSTRAINT "sms_consents_binding_key" UNIQUE ("role", "binding_id"),
  CONSTRAINT "sms_consents_ended" CHECK (("ended_at" IS NULL) = ("ended_reason" IS NULL))
);

-- Opt-out ends every open consent of a sender, host and guest alike.
CREATE INDEX "sms_consents_open_sender_idx" ON "app"."sms_consents" ("sender_hash") WHERE "ended_at" IS NULL;

CREATE INDEX "sms_consents_ended_idx" ON "app"."sms_consents" ("ended_at") WHERE "ended_at" IS NOT NULL;

ALTER TABLE "app"."sms_consents" ENABLE ROW LEVEL SECURITY;
