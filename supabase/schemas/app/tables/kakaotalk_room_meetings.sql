-- A KakaoTalk group's meeting (group-chat-scheduling design 1, 3, 3a and 8),
-- one row from the call that starts it to the end of its room binding, so that
-- a room holds at most one start or meeting that is not over, bound or
-- detached (kakaotalk_room_meetings_live_group_key).
-- A room start (group_meeting_id null) is what the room has before its
-- meeting exists: the caller's user ID hash as organizer_hash (as in
-- kakaotalk_identities) and their KakaoTalk name sealed (context
-- kakaotalk_room_meeting:{id}), the terms given so far (no message text), and
-- expires_at, when it lapses. host_account_id is the host it waits for: a
-- recognized caller's account, or the account that claimed it. A caller
-- recognized as no host gets a claim link: 32 random bytes, looked up by
-- claim_hash, the SHA-256 of the token, and sealed (claim_ciphertext, same
-- context) only to post it again to the caller. The claim records the
-- claiming account and claimed_at and drops the sealed copy; a claimed link
-- cannot be claimed again (trigger kakaotalk_room_meetings_claim_once). A
-- start that lapses or is cancelled is deleted.
-- When the meeting is created, the same row becomes its room binding: it
-- names the group_meetings row (whose organizer_hash takes the caller's hash),
-- bound_at is set, and the start's values are cleared, except the claim hash
-- and the claiming account, so the account that claimed the link can still
-- open it, and the organizer's KakaoTalk name, sealed as before, which the
-- room's lines name the organizer by (design 27). A binding a call opens at
-- once holds the same name; a takeover's new binding holds its own caller's.
-- detached_at is set while the room is detached (stop, /kickout) and cleared
-- when the organizer re-attaches it; the name stays while detached. ended_at
-- is set when the meeting is booked, cancelled or lapses, and the name is
-- cleared with it (kakaotalk_room_meetings_binding);
-- app.cleanup_retained_records deletes the row 30 days later.
CREATE TABLE "app"."kakaotalk_room_meetings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "group_id" uuid NOT NULL REFERENCES "app"."kakaotalk_groups" ("id") ON DELETE CASCADE,
  "organizer_hash" text CHECK ("organizer_hash" ~ '^[0-9a-f]{64}$'),
  "organizer_name_ciphertext" text,
  "sealed_key_id" text,
  "purpose" text CHECK (char_length("purpose") BETWEEN 1 AND 200),
  "duration_minutes" integer CHECK ("duration_minutes" BETWEEN 5 AND 480),
  "range_start" date,
  "range_end" date,
  "participant_limit" integer CHECK ("participant_limit" BETWEEN 1 AND 20),
  "host_account_id" uuid REFERENCES "app"."host_accounts" ("id") ON DELETE CASCADE,
  "claim_hash" text UNIQUE CHECK ("claim_hash" ~ '^[0-9a-f]{64}$'),
  "claim_ciphertext" text,
  "claimed_at" timestamptz,
  "expires_at" timestamptz,
  "group_meeting_id" uuid UNIQUE REFERENCES "app"."group_meetings" ("id") ON DELETE CASCADE,
  "bound_at" timestamptz,
  "detached_at" timestamptz,
  "ended_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "kakaotalk_room_meetings_start" CHECK (
    "group_meeting_id" IS NOT NULL
    OR ("organizer_hash" IS NOT NULL AND "expires_at" IS NOT NULL AND "bound_at" IS NULL AND "detached_at" IS NULL AND "ended_at" IS NULL)
  ),
  CONSTRAINT "kakaotalk_room_meetings_binding" CHECK (
    "group_meeting_id" IS NULL
    OR ("bound_at" IS NOT NULL AND "expires_at" IS NULL AND "organizer_hash" IS NULL
        AND ("ended_at" IS NULL OR "organizer_name_ciphertext" IS NULL)
        AND "claim_ciphertext" IS NULL AND "purpose" IS NULL AND "duration_minutes" IS NULL AND "range_start" IS NULL
        AND "range_end" IS NULL AND "participant_limit" IS NULL)
  ),
  CONSTRAINT "kakaotalk_room_meetings_range" CHECK (
    ("range_start" IS NULL) = ("range_end" IS NULL)
    AND ("range_start" IS NULL OR ("range_start" <= "range_end" AND "range_end" - "range_start" <= 30))
  ),
  CONSTRAINT "kakaotalk_room_meetings_terms" CHECK (
    "group_meeting_id" IS NOT NULL
    OR ("host_account_id" IS NULL AND "claim_hash" IS NULL)
    OR ("purpose" IS NOT NULL AND "duration_minutes" IS NOT NULL AND "range_start" IS NOT NULL AND "participant_limit" IS NOT NULL)
  ),
  CONSTRAINT "kakaotalk_room_meetings_claimed" CHECK (
    "claimed_at" IS NULL OR ("host_account_id" IS NOT NULL AND "claim_hash" IS NOT NULL AND "claim_ciphertext" IS NULL)
  ),
  CONSTRAINT "kakaotalk_room_meetings_sealed" CHECK (
    ("claim_ciphertext" IS NULL OR "claim_hash" IS NOT NULL)
    AND (("organizer_name_ciphertext" IS NULL AND "claim_ciphertext" IS NULL) OR "sealed_key_id" IS NOT NULL)
  )
);

CREATE UNIQUE INDEX "kakaotalk_room_meetings_live_group_key" ON "app"."kakaotalk_room_meetings" ("group_id") WHERE "ended_at" IS NULL;

-- A caller's starts from before meetings with no host (a binding carries no organizer).
CREATE INDEX "kakaotalk_room_meetings_organizer_idx" ON "app"."kakaotalk_room_meetings" ("organizer_hash") WHERE "organizer_hash" IS NOT NULL;

-- The starts waiting for a host who becomes ready.
CREATE INDEX "kakaotalk_room_meetings_waiting_host_idx" ON "app"."kakaotalk_room_meetings" ("host_account_id") WHERE "group_meeting_id" IS NULL;

-- The lapse sweep's due starts.
CREATE INDEX "kakaotalk_room_meetings_expiry_idx" ON "app"."kakaotalk_room_meetings" ("expires_at") WHERE "group_meeting_id" IS NULL;

ALTER TABLE "app"."kakaotalk_room_meetings" ENABLE ROW LEVEL SECURITY;
