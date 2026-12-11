-- A meeting a host delegated by copying the product inbox on an email
-- (host-email-cc design 2 and 6). One meeting per AgentMail thread. The host's
-- first message and the host's settings give the terms; offers, agreements
-- and people are in the email_meeting_* tables, and its eve conversation is
-- the email_meeting discussion whose principal is this row.
-- States:
--   offering       times are offered and attendees are answering
--   awaiting_host  every attendee agreed to one offer and the host asked to
--                  check first (check_first): only the host's settle books it
--   booking        an offer is settled; its event is being written
--   booked         the event exists (event_id in calendar_id)
--   stopped        someone on the thread stopped Thyme, or the host stopped it
--   expired        14 days passed without a booking
--   cancelled      the host cancelled the meeting or its booked event
-- event_id is the meeting's ID as 32 hex digits plus event_attempt in base 32,
-- as group_meetings derives its own, so a repeated booking cannot create a
-- second event; event_attempt rises when a recheck fails or Google holds that
-- ID as a deleted event. booking_attempt names the booking job in flight and
-- booking_started_at when it began. latest_message_id is the provider ID of the
-- latest accepted message, which every reply answers. subject and the people's
-- addresses are sealed under sealed_key_id. ended_at is when the meeting
-- stopped, expired or was cancelled; app.cleanup_email_records deletes a
-- meeting 30 days after ended_at, or 30 days after its booked event ended.
CREATE TABLE "app"."email_meetings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "host_account_id" uuid NOT NULL REFERENCES "app"."host_accounts" ("id") ON DELETE CASCADE,
  "inbox_id" text NOT NULL CHECK (char_length("inbox_id") BETWEEN 1 AND 320),
  "thread_id" text NOT NULL CHECK (char_length("thread_id") BETWEEN 1 AND 1000),
  "state" text NOT NULL DEFAULT 'offering' CHECK (
    "state" IN ('offering', 'awaiting_host', 'booking', 'booked', 'stopped', 'expired', 'cancelled')
  ),
  "language" text NOT NULL DEFAULT 'en' CHECK ("language" IN ('en', 'ko')),
  "subject_ciphertext" text,
  "sealed_key_id" text NOT NULL,
  "duration_minutes" integer NOT NULL CHECK ("duration_minutes" BETWEEN 5 AND 480),
  "range_start" date NOT NULL,
  "range_end" date NOT NULL,
  "timezone" text NOT NULL CHECK (char_length("timezone") BETWEEN 1 AND 64),
  "location_mode" text CHECK ("location_mode" IN ('online', 'in_person')),
  "place" text CHECK (char_length("place") BETWEEN 1 AND 200),
  "check_first" boolean NOT NULL DEFAULT false,
  "latest_message_id" text NOT NULL CHECK (char_length("latest_message_id") BETWEEN 1 AND 1000),
  "settled_offer_id" uuid,
  "calendar_id" text,
  "event_id" text CHECK ("event_id" ~ '^[0-9a-v]{5,}$'),
  "event_evidence" jsonb CHECK (jsonb_typeof("event_evidence") = 'object'),
  "event_attempt" integer NOT NULL DEFAULT 0 CHECK ("event_attempt" BETWEEN 0 AND 31),
  "booking_attempt" uuid,
  "booking_started_at" timestamptz,
  "booked_start" timestamptz,
  "booked_end" timestamptz,
  "people_limit_noticed_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "expires_at" timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  "booked_at" timestamptz,
  "ended_at" timestamptz,
  CONSTRAINT "email_meetings_thread_key" UNIQUE ("inbox_id", "thread_id"),
  CONSTRAINT "email_meetings_range" CHECK ("range_start" <= "range_end" AND "range_end" - "range_start" <= 60),
  CONSTRAINT "email_meetings_settled" CHECK (("state" IN ('booking', 'booked')) <= ("settled_offer_id" IS NOT NULL)),
  CONSTRAINT "email_meetings_booked" CHECK (
    ("booked_at" IS NOT NULL) = ("event_id" IS NOT NULL AND "booked_start" IS NOT NULL AND "booked_end" IS NOT NULL)
    AND ("state" <> 'booked' OR "booked_at" IS NOT NULL)
  ),
  CONSTRAINT "email_meetings_ended" CHECK (("state" IN ('stopped', 'expired', 'cancelled')) = ("ended_at" IS NOT NULL)),
  CONSTRAINT "email_meetings_booked_order" CHECK ("booked_start" IS NULL OR "booked_start" < "booked_end")
);

-- A host's meetings, for the daily limit and the Requests list.
CREATE INDEX "email_meetings_host_idx" ON "app"."email_meetings" ("host_account_id", "created_at" DESC);

-- Retention and expiry sweeps.
CREATE INDEX "email_meetings_ended_idx" ON "app"."email_meetings" ("ended_at") WHERE "ended_at" IS NOT NULL;
CREATE INDEX "email_meetings_booked_end_idx" ON "app"."email_meetings" ("booked_end") WHERE "state" = 'booked';

ALTER TABLE "app"."email_meetings" ENABLE ROW LEVEL SECURITY;
