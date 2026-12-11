-- Who wrote each input of an email meeting's conversation (host-email-cc
-- design 5): one row per accepted message, keyed by its conversation input.
-- The email_meeting.* tools read the author of the session's current input
-- from here, never from the model, so a copied person cannot agree for an
-- attendee and an attendee cannot settle. receipt_id is the receipt the
-- message came in (null after the receipt's deletion); provider_message_id is
-- kept so an agreement can name its message.
CREATE TABLE "app"."email_meeting_inputs" (
  "input_id" uuid PRIMARY KEY REFERENCES "app"."conversation_inputs" ("id") ON DELETE CASCADE,
  "meeting_id" uuid NOT NULL REFERENCES "app"."email_meetings" ("id") ON DELETE CASCADE,
  "person_id" uuid NOT NULL REFERENCES "app"."email_meeting_people" ("id") ON DELETE CASCADE,
  "receipt_id" uuid REFERENCES "app"."email_receipts" ("id") ON DELETE SET NULL,
  "provider_message_id" text NOT NULL CHECK (char_length("provider_message_id") BETWEEN 1 AND 1000),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "email_meeting_inputs_message_key" UNIQUE ("meeting_id", "provider_message_id")
);

CREATE INDEX "email_meeting_inputs_person_idx" ON "app"."email_meeting_inputs" ("person_id");
CREATE INDEX "email_meeting_inputs_receipt_idx" ON "app"."email_meeting_inputs" ("receipt_id");

ALTER TABLE "app"."email_meeting_inputs" ENABLE ROW LEVEL SECURITY;
