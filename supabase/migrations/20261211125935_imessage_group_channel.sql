ALTER TABLE "app"."kakaotalk_groups"
  ADD COLUMN "channel" text NOT NULL DEFAULT 'kakaotalk'::text;

ALTER TABLE "app"."kakaotalk_groups"
  ADD CONSTRAINT "kakaotalk_groups_channel" CHECK ((channel = ANY (ARRAY['kakaotalk'::text, 'imessage'::text])));
