-- Replies the product inbox sends into a thread (requester-email-channel design
-- 6 and 7, D8). The id is the AgentMail Idempotency-Key. A turn reply waits for
-- the turn that served its input, then freezes the turn's final text; fixed
-- replies are frozen when recorded; a notice keeps its template parameters and
-- seals the booking link, rendered at each send and never stored as text. dispatching commits before
-- the send; a reply found dispatching is sent again with the same key while its
-- first dispatch is under 23 hours old, otherwise it becomes uncertain. Every
-- final state clears the text and the sealed secret. (kind, dedupe_key) makes a
-- retried recording one reply. binding_id is null for a start refusal, which
-- replies to an unbound thread. reply_to_message_id is null for a status notice
-- to a request with no thread: it is sent as a new message, and its thread is
-- bound to the request (guest-flow-completion U15).
-- A reply in an email meeting's thread (host-email-cc design 7) names its
-- meeting in email_meeting_id instead of a request, and freezes its explicit
-- recipients with its text: recipients_ciphertext seals {to, cc} under
-- recipients_key_id (context email_reply_recipients:{id}), cleared with the
-- text. delegation_refusal answers a host's email that could not start a
-- meeting and names neither a request nor a meeting; booked, stopped, expired
-- and cancelled are the meeting's fixed replies, and offers gives new times
-- when a settled time no longer fit at booking.
CREATE TABLE "app"."email_replies" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "kind" text NOT NULL CHECK (
    "kind" IN ('turn', 'link_confirmation', 'start_refusal', 'closed', 'too_long', 'unprocessed', 'notice',
      'delegation_refusal', 'booked', 'offers', 'stopped', 'expired', 'cancelled')
  ),
  "dedupe_key" text NOT NULL CHECK (char_length("dedupe_key") BETWEEN 1 AND 300),
  "request_id" uuid REFERENCES "app"."requests" ("id") ON DELETE CASCADE,
  "binding_id" uuid REFERENCES "app"."email_threads" ("id") ON DELETE CASCADE,
  "email_meeting_id" uuid REFERENCES "app"."email_meetings" ("id") ON DELETE CASCADE,
  "recipients_ciphertext" text,
  "recipients_key_id" text,
  "inbox_id" text NOT NULL CHECK (char_length("inbox_id") BETWEEN 1 AND 320),
  "reply_to_message_id" text CHECK (char_length("reply_to_message_id") BETWEEN 1 AND 1000),
  "input_id" uuid REFERENCES "app"."conversation_inputs" ("id") ON DELETE SET NULL,
  "template" text,
  "language" text NOT NULL DEFAULT 'en' CHECK ("language" IN ('en', 'ko')),
  "parameters" jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof("parameters") = 'object'),
  "text" text,
  "secret_ciphertext" text,
  "secret_key_id" text,
  "state" text NOT NULL DEFAULT 'queued' CHECK (
    "state" IN ('waiting', 'queued', 'dispatching', 'accepted', 'rejected', 'uncertain', 'suppressed')
  ),
  "evidence" jsonb,
  "provider_message_id" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "first_dispatched_at" timestamptz,
  "completed_at" timestamptz,
  CONSTRAINT "email_replies_kind_dedupe_key_key" UNIQUE ("kind", "dedupe_key"),
  CONSTRAINT "email_replies_sealed_secret" CHECK (("secret_ciphertext" IS NULL) = ("secret_key_id" IS NULL)),
  CONSTRAINT "email_replies_final" CHECK (
    ("state" IN ('accepted', 'rejected', 'uncertain', 'suppressed')) = ("completed_at" IS NOT NULL)
  ),
  CONSTRAINT "email_replies_sealed_recipients" CHECK (("recipients_ciphertext" IS NULL) = ("recipients_key_id" IS NULL)),
  CONSTRAINT "email_replies_final_cleared" CHECK (
    "completed_at" IS NULL OR ("text" IS NULL AND "secret_ciphertext" IS NULL AND "recipients_ciphertext" IS NULL)
  ),
  CONSTRAINT "email_replies_one_subject" CHECK ("request_id" IS NULL OR "email_meeting_id" IS NULL),
  CONSTRAINT "email_replies_meeting_kinds" CHECK (
    ("kind" IN ('booked', 'offers', 'stopped', 'expired', 'cancelled')) <= ("email_meeting_id" IS NOT NULL)
    AND ("kind" <> 'delegation_refusal' OR ("request_id" IS NULL AND "email_meeting_id" IS NULL AND "binding_id" IS NULL))
    AND ("email_meeting_id" IS NULL OR "kind" IN ('turn', 'booked', 'offers', 'stopped', 'expired', 'cancelled'))
  ),
  CONSTRAINT "email_replies_meeting_recipients" CHECK (
    "completed_at" IS NOT NULL
    OR ("email_meeting_id" IS NULL AND "kind" <> 'delegation_refusal')
    OR "recipients_ciphertext" IS NOT NULL
    OR ("kind" = 'turn' AND "state" = 'waiting')
  ),
  CONSTRAINT "email_replies_turn_input" CHECK ("kind" <> 'turn' OR "input_id" IS NOT NULL OR "completed_at" IS NOT NULL)
);

CREATE INDEX "email_replies_input_idx" ON "app"."email_replies" ("input_id") WHERE "state" = 'waiting';

CREATE INDEX "email_replies_created_idx" ON "app"."email_replies" ("created_at");

CREATE INDEX "email_replies_meeting_idx" ON "app"."email_replies" ("email_meeting_id") WHERE "email_meeting_id" IS NOT NULL;

ALTER TABLE "app"."email_replies" ENABLE ROW LEVEL SECURITY;
