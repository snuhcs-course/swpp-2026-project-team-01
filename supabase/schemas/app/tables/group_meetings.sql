-- A group meeting (group-scheduling design 1 and 2): one host, the terms the
-- host gave in their linked conversation (purpose, length, a date range of
-- local dates with range_end inclusive, the host's timezone and language) and
-- the number of participants. Whether the meeting is online or in person, and
-- where, is decided at the host's choice. The shared link is a sealed token
-- like the booking link: lookup uses link_hash, the SHA-256 of the token; the
-- token is sealed with AES-256-GCM under link_key_id (context
-- group_meeting_link:{id}) so it can be sent to the host again.
-- States:
--   collecting  the link admits participants
--   closed      full or closed by the host; the options are in
--               group_meeting_options and the host chooses one
--   booking     the host chose an option; its event is being written
--   booked      the event exists (event_id in calendar_id)
--   cancelled   closed with nobody left in it: every done participant
--               withdrew or their request expired before a booking
-- notice_shown is how many options the host has been shown so far.
-- event_id is derived from the group ID (its 32 hex digits) and event_attempt,
-- so a repeated choice cannot create a second event. event_attempt rises only
-- when Google holds that ID as a deleted event, which can never be written
-- again. choice_attempt names the reservation being booked and
-- choice_started_at when it began: only its own caller undoes it, and another
-- caller only once it is old enough that no write can still be in flight.
-- organizer_hash is set for a meeting started from a KakaoTalk group
-- (group-chat-scheduling design 2): the caller's user ID hash, copied from
-- the room start (kakaotalk_room_meetings), the only sender whose room
-- commands close, cancel or confirm it. It is null for a meeting created in
-- the host's own conversation.
-- A meeting with no host (group-chat-scheduling design 12) is started from a
-- KakaoTalk group by a caller who is not a recognized host who can take
-- requests: host_account_id is null and organizer_hash is required
-- (group_meetings_hostless_organizer). Its options come from its
-- participants' answers alone, and its organizer's confirmation books it with
-- no calendar event (group_meetings_hostless_event), so booked_at alone marks
-- it booked (group_meetings_booked). app.cleanup_retained_records deletes it
-- 30 days after its range ends, since no account deletion removes it.
-- place is where a room meeting's members will meet, as its call wrote it
-- (group-chat-scheduling design 24), cleaned as its purpose is; null when the
-- call named none and for every meeting created in a host's conversation. A
-- meeting with no host and a place is searched in person at it.
CREATE TABLE "app"."group_meetings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "host_account_id" uuid REFERENCES "app"."host_accounts" ("id") ON DELETE CASCADE,
  "state" text NOT NULL DEFAULT 'collecting' CHECK ("state" IN ('collecting', 'closed', 'booking', 'booked', 'cancelled')),
  "purpose" text NOT NULL CHECK (char_length("purpose") BETWEEN 1 AND 200),
  "duration_minutes" integer NOT NULL CHECK ("duration_minutes" BETWEEN 5 AND 480),
  "range_start" date NOT NULL,
  "range_end" date NOT NULL,
  "timezone" text NOT NULL CHECK (char_length("timezone") BETWEEN 1 AND 64),
  "language" text NOT NULL CHECK ("language" IN ('en', 'ko')),
  "participant_limit" integer NOT NULL CHECK ("participant_limit" BETWEEN 1 AND 20),
  "link_hash" text NOT NULL UNIQUE,
  "link_ciphertext" text NOT NULL,
  "link_key_id" text NOT NULL,
  "notice_shown" integer NOT NULL DEFAULT 0 CHECK ("notice_shown" >= 0),
  "chosen_position" integer,
  "calendar_id" text,
  "event_id" text CHECK ("event_id" ~ '^[0-9a-v]{5,}$'),
  "event_evidence" jsonb CHECK (jsonb_typeof("event_evidence") = 'object'),
  "event_attempt" integer NOT NULL DEFAULT 0 CHECK ("event_attempt" BETWEEN 0 AND 31),
  "choice_attempt" uuid,
  "choice_started_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  "closed_at" timestamptz,
  "booked_at" timestamptz,
  "organizer_hash" text CHECK ("organizer_hash" ~ '^[0-9a-f]{64}$'),
  "place" text CHECK (char_length("place") BETWEEN 1 AND 100),
  CONSTRAINT "group_meetings_range" CHECK ("range_start" <= "range_end" AND "range_end" - "range_start" <= 30),
  CONSTRAINT "group_meetings_closed" CHECK (("state" = 'collecting') = ("closed_at" IS NULL)),
  CONSTRAINT "group_meetings_chosen" CHECK (("state" IN ('booking', 'booked')) = ("chosen_position" IS NOT NULL)),
  CONSTRAINT "group_meetings_booked" CHECK (("state" = 'booked') = ("booked_at" IS NOT NULL AND ("event_id" IS NOT NULL OR "host_account_id" IS NULL))),
  CONSTRAINT "group_meetings_hostless_organizer" CHECK ("host_account_id" IS NOT NULL OR "organizer_hash" IS NOT NULL),
  CONSTRAINT "group_meetings_hostless_event" CHECK (
    "host_account_id" IS NOT NULL
    OR ("calendar_id" IS NULL AND "event_id" IS NULL AND "event_evidence" IS NULL AND "choice_attempt" IS NULL AND "choice_started_at" IS NULL)
  )
);

CREATE INDEX "group_meetings_host_idx" ON "app"."group_meetings" ("host_account_id", "created_at" DESC);

-- A caller's room meetings, for the starts in 24 hours per caller.
CREATE INDEX "group_meetings_organizer_idx" ON "app"."group_meetings" ("organizer_hash") WHERE "organizer_hash" IS NOT NULL;

ALTER TABLE "app"."group_meetings" ENABLE ROW LEVEL SECURITY;
