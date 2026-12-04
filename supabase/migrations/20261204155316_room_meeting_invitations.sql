DROP INDEX "app"."requests_group_email_idx";

ALTER TABLE "app"."email_deliveries"
  DROP CONSTRAINT "email_deliveries_kind_check";

ALTER TABLE "app"."requests"
  DROP CONSTRAINT "requests_painted";

ALTER TABLE "app"."email_deliveries"
  ADD CONSTRAINT "email_deliveries_kind_check"
    CHECK
    ((kind = ANY (ARRAY['request_creation'::text, 'link_resend'::text, 'agreement_receipt'::text, 'booking_confirmation'::text, 'status_new_version'::text, 'status_declined'::text,
    'status_expired'::text,
    'status_pending'::text,
    'status_cancelled'::text,
    'booking_cancelled'::text,
    'status_change_dropped'::text,
    'account_deletion_scheduled'::text, 'account_deletion_cancelled'::text, 'account_deletion_completed'::text, 'host_account_closed'::text, 'group_invitation'::text])));

ALTER TABLE "app"."requests"
  ADD CONSTRAINT "requests_painted" CHECK (((edit_token_hash IS NULL) OR ((group_meeting_id IS NOT NULL) AND (contact_confirmed_email IS NULL) AND (NOT is_sample))));

CREATE UNIQUE INDEX requests_group_email_idx ON app.requests USING btree (group_meeting_id, lower(contact_email))
  WHERE ((group_meeting_id IS NOT NULL) AND (contact_email IS NOT NULL) AND (closed_at IS NULL) AND (edit_token_hash IS NULL));
