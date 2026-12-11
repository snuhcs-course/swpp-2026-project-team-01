-- The times offered in an email meeting (host-email-cc design 4). source says
-- where a time came from: the feasibility evaluation's spread order
-- (evaluation, position its rank), an attendee's suggestion that fit the
-- host's calendars (attendee), or a time the host named (host). state: open,
-- gone (a recheck found it busy, or it passed), booked (the meeting's event).
CREATE TABLE "app"."email_meeting_offers" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "meeting_id" uuid NOT NULL REFERENCES "app"."email_meetings" ("id") ON DELETE CASCADE,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "source" text NOT NULL CHECK ("source" IN ('evaluation', 'attendee', 'host')),
  "position" integer NOT NULL CHECK ("position" >= 1),
  "state" text NOT NULL DEFAULT 'open' CHECK ("state" IN ('open', 'gone', 'booked')),
  "offered_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "email_meeting_offers_order" CHECK ("starts_at" < "ends_at"),
  CONSTRAINT "email_meeting_offers_position_key" UNIQUE ("meeting_id", "position"),
  -- What an agreement's foreign key names, so an agreement's offer is in its meeting.
  CONSTRAINT "email_meeting_offers_id_meeting_key" UNIQUE ("id", "meeting_id")
);

-- One live offer per time.
CREATE UNIQUE INDEX "email_meeting_offers_time_key" ON "app"."email_meeting_offers" ("meeting_id", "starts_at", "ends_at")
  WHERE "state" <> 'gone';

ALTER TABLE "app"."email_meeting_offers" ENABLE ROW LEVEL SECURITY;
