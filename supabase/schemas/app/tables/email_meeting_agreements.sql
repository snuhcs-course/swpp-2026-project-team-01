-- An attendee's agreement to one offer (host-email-cc design 5), recorded only
-- from that attendee's own accepted message. provider_message_id is the
-- AgentMail message it came from: a provider ID rather than a receipt
-- reference, so the agreement outlives the receipt's 30-day deletion.
CREATE TABLE "app"."email_meeting_agreements" (
  "meeting_id" uuid NOT NULL REFERENCES "app"."email_meetings" ("id") ON DELETE CASCADE,
  "offer_id" uuid NOT NULL,
  "person_id" uuid NOT NULL REFERENCES "app"."email_meeting_people" ("id") ON DELETE CASCADE,
  "provider_message_id" text NOT NULL CHECK (char_length("provider_message_id") BETWEEN 1 AND 1000),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("offer_id", "person_id"),
  CONSTRAINT "email_meeting_agreements_offer_fkey" FOREIGN KEY ("offer_id", "meeting_id")
    REFERENCES "app"."email_meeting_offers" ("id", "meeting_id") ON DELETE CASCADE
);

CREATE INDEX "email_meeting_agreements_meeting_idx" ON "app"."email_meeting_agreements" ("meeting_id");
CREATE INDEX "email_meeting_agreements_person_idx" ON "app"."email_meeting_agreements" ("person_id");

ALTER TABLE "app"."email_meeting_agreements" ENABLE ROW LEVEL SECURITY;
