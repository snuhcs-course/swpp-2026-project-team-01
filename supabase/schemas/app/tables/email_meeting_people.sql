-- The people of an email meeting (host-email-cc design 3): one row per address.
-- role: host (the delegating host), attendee (must agree and is invited) or
-- copied (receives replies; not needed and not invited). address_hash is the
-- keyed hash of the lowercased address, the same as
-- google_identities.email_hash; the address and display name are sealed under
-- sealed_key_id (context email_meeting_person:{id}). label is what the model
-- sees instead of the address (Host, Attendee 1, Copied 1). present says
-- whether the latest accepted message still named the person; the host and
-- attendees stay present. Only an accepted message adds or marks rows.
CREATE TABLE "app"."email_meeting_people" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "meeting_id" uuid NOT NULL REFERENCES "app"."email_meetings" ("id") ON DELETE CASCADE,
  "role" text NOT NULL CHECK ("role" IN ('host', 'attendee', 'copied')),
  "address_hash" text NOT NULL CHECK ("address_hash" ~ '^[0-9a-f]{64}$'),
  "address_ciphertext" text NOT NULL,
  "name_ciphertext" text,
  "sealed_key_id" text NOT NULL,
  "label" text NOT NULL CHECK (char_length("label") BETWEEN 1 AND 40),
  "timezone" text CHECK (char_length("timezone") BETWEEN 1 AND 64),
  "present" boolean NOT NULL DEFAULT true,
  "joined_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "email_meeting_people_address_key" UNIQUE ("meeting_id", "address_hash"),
  CONSTRAINT "email_meeting_people_label_key" UNIQUE ("meeting_id", "label"),
  CONSTRAINT "email_meeting_people_present" CHECK ("role" = 'copied' OR "present")
);

-- One host per meeting.
CREATE UNIQUE INDEX "email_meeting_people_host_key" ON "app"."email_meeting_people" ("meeting_id") WHERE "role" = 'host';

ALTER TABLE "app"."email_meeting_people" ENABLE ROW LEVEL SECURITY;
