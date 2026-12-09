ALTER TABLE "app"."group_meeting_options"
  ADD COLUMN "travel_checked" boolean NOT NULL DEFAULT false;

ALTER TABLE "app"."group_meetings"
  ADD COLUMN "place" text;

ALTER TABLE "app"."group_meetings"
  ADD CONSTRAINT "group_meetings_place_check" CHECK (((char_length(place) >= 1) AND (char_length(place) <= 100)));
