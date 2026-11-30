SET local check_function_bodies = off;

ALTER TABLE "app"."group_meeting_options"
  DROP CONSTRAINT "group_meeting_options_mode_check";

ALTER TABLE "app"."group_meetings"
  DROP CONSTRAINT "group_meetings_booked";

ALTER TABLE "app"."request_creations"
  ADD COLUMN "organizer_hash" text;

ALTER TABLE "app"."group_meetings"
  ALTER COLUMN "host_account_id" DROP NOT NULL;

ALTER TABLE "app"."request_creations"
  ALTER COLUMN "host_account_id" DROP NOT NULL;

ALTER TABLE "app"."requester_oauth_transactions"
  ALTER COLUMN "host_account_id" DROP NOT NULL;

ALTER TABLE "app"."requests"
  ALTER COLUMN "host_account_id" DROP NOT NULL;

CREATE OR REPLACE FUNCTION app.cleanup_retained_records (
  row_limit integer
)
  RETURNS TABLE (
    rule    text,
    deleted integer
  )
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  removed integer;
BEGIN
  IF row_limit IS NULL OR row_limit < 1 THEN
    RAISE EXCEPTION 'row limit must be positive' USING ERRCODE = '22023';
  END IF;

  -- Expire private content in bounded batches, retaining a content-free
  -- tombstone so replaying an earlier capture cannot recreate it.
  UPDATE app.host_assistant_context SET content = '{}'::jsonb,
    forgotten_at = now(), confirmed = false, revision = revision + 1, updated_at = now()
  WHERE (host_account_id, scope_key, kind, entry_key) IN (
    SELECT host_account_id, scope_key, kind, entry_key FROM app.host_assistant_context
    WHERE (expires_at <= now() OR (NOT confirmed AND kind <> 'capture' AND created_at < now() - interval '1 day'))
      AND forgotten_at IS NULL
    ORDER BY expires_at LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'host_assistant_context'; deleted := removed; RETURN NEXT;

  DELETE FROM app.host_assistant_context WHERE (host_account_id, scope_key, kind, entry_key) IN (
    SELECT host_account_id, scope_key, kind, entry_key FROM app.host_assistant_context
    WHERE kind = 'capture' AND created_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'host_assistant_captures'; deleted := removed; RETURN NEXT;

  rule := 'closed_requests';
  deleted := app.delete_request_records(array(
    SELECT r.id FROM app.requests r
    WHERE r.closed_at < now() - interval '90 days'
      -- A booking whose write may exist keeps its record until reconciled.
      AND NOT EXISTS (SELECT 1 FROM app.bookings b WHERE b.request_id = r.id AND b.state = 'dispatching')
      -- A request a guest account owns is its history while the account exists;
      -- deleting the account removes the match, and the 90 days apply again.
      AND NOT EXISTS (
        SELECT 1 FROM app.requester_host_profiles p
        JOIN app.host_accounts a ON a.id = p.host_account_id
        WHERE p.request_id = r.id AND a.deleted_at IS NULL
      )
    ORDER BY r.closed_at
    LIMIT least(row_limit, 100)
  ));
  RETURN NEXT;

  DELETE FROM app.jobs WHERE id IN (
    SELECT j.id FROM app.jobs j
    WHERE j.state = 'completed' AND coalesce(j.completed_at, j.updated_at) < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'completed_jobs'; deleted := removed; RETURN NEXT;

  DELETE FROM app.jobs WHERE id IN (
    SELECT j.id FROM app.jobs j WHERE j.state = 'exhausted' AND j.updated_at < now() - interval '90 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'exhausted_jobs'; deleted := removed; RETURN NEXT;

  DELETE FROM app.command_outcomes WHERE ctid IN (
    SELECT c.ctid FROM app.command_outcomes c WHERE c.created_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'command_outcomes'; deleted := removed; RETURN NEXT;

  DELETE FROM app.link_resend_attempts WHERE id IN (
    SELECT a.id FROM app.link_resend_attempts a WHERE a.created_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'link_resend_attempts'; deleted := removed; RETURN NEXT;

  DELETE FROM app.link_resend_issuances WHERE id IN (
    SELECT i.id FROM app.link_resend_issuances i WHERE i.created_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'link_resend_issuances'; deleted := removed; RETURN NEXT;

  DELETE FROM app.admission_windows WHERE ctid IN (
    SELECT w.ctid FROM app.admission_windows w WHERE w.window_start < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'admission_windows'; deleted := removed; RETURN NEXT;

  DELETE FROM app.agent_protocol_attempts WHERE id IN (
    SELECT p.id FROM app.agent_protocol_attempts p WHERE p.created_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'agent_protocol_attempts'; deleted := removed; RETURN NEXT;

  DELETE FROM app.model_reservations WHERE id IN (
    SELECT m.id FROM app.model_reservations m WHERE m.created_at < now() - interval '90 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'model_reservations'; deleted := removed; RETURN NEXT;

  DELETE FROM app.operator_actions WHERE id IN (
    SELECT o.id FROM app.operator_actions o WHERE o.created_at < now() - interval '1 year' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'operator_actions'; deleted := removed; RETURN NEXT;

  DELETE FROM app.operator_operations WHERE id IN (
    SELECT o.id FROM app.operator_operations o WHERE o.created_at < now() - interval '1 year' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'operator_operations'; deleted := removed; RETURN NEXT;

  -- Account emails have no request to cascade from (self-service-account-
  -- deletion D5).
  DELETE FROM app.email_deliveries WHERE id IN (
    SELECT e.id FROM app.email_deliveries e
    WHERE e.request_id IS NULL
      AND e.kind IN ('account_deletion_scheduled', 'account_deletion_cancelled', 'account_deletion_completed', 'host_account_closed')
      AND e.completed_at < now() - interval '30 days'
    LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'account_emails'; deleted := removed; RETURN NEXT;

  DELETE FROM app.kakaotalk_room_meetings WHERE id IN (
    SELECT m.id FROM app.kakaotalk_room_meetings m WHERE m.ended_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'kakaotalk_room_bindings'; deleted := removed; RETURN NEXT;

  -- A meeting with no host: its requests first, with everything under them
  -- (at most 100 a run, as for closed requests), then the meetings left with
  -- none, which takes their options and room binding with them.
  PERFORM app.delete_request_records(array(
    SELECT r.id FROM app.requests r JOIN app.group_meetings g ON g.id = r.group_meeting_id
    WHERE g.host_account_id IS NULL AND g.range_end < (now() - interval '30 days')::date
    ORDER BY g.range_end, r.id
    LIMIT least(row_limit, 100)
  ));
  DELETE FROM app.group_meetings WHERE id IN (
    SELECT g.id FROM app.group_meetings g
    WHERE g.host_account_id IS NULL AND g.range_end < (now() - interval '30 days')::date
      AND NOT EXISTS (SELECT 1 FROM app.requests r WHERE r.group_meeting_id = g.id)
    LIMIT row_limit
  );
  GET DIAGNOSTICS removed = ROW_COUNT;
  rule := 'hostless_group_meetings'; deleted := removed; RETURN NEXT;
END;
$function$;

ALTER TABLE "app"."group_meeting_options"
  ADD CONSTRAINT "group_meeting_options_mode_check" CHECK ((mode = ANY (ARRAY['in_person'::text, 'online'::text, 'unplaced'::text])));

ALTER TABLE "app"."group_meetings"
  ADD CONSTRAINT "group_meetings_booked" CHECK (((state = 'booked'::text) = ((booked_at IS NOT NULL) AND ((event_id IS NOT NULL) OR (host_account_id IS NULL)))));

ALTER TABLE "app"."group_meetings"
  ADD CONSTRAINT "group_meetings_hostless_event" CHECK (((host_account_id IS
    NOT NULL) OR ((calendar_id IS NULL) AND (event_id IS NULL) AND (event_evidence IS NULL) AND (choice_attempt IS NULL) AND (choice_started_at IS NULL))));

ALTER TABLE "app"."group_meetings"
  ADD CONSTRAINT "group_meetings_hostless_organizer" CHECK (((host_account_id IS NOT NULL) OR (organizer_hash IS NOT NULL)));

ALTER TABLE "app"."request_creations"
  ADD CONSTRAINT "request_creations_host_or_organizer" CHECK (((host_account_id IS NOT NULL) OR (organizer_hash IS NOT NULL)));

ALTER TABLE "app"."request_creations"
  ADD CONSTRAINT "request_creations_organizer_hash_check" CHECK ((organizer_hash ~ '^[0-9a-f]{64}$'::text));

ALTER TABLE "app"."requester_oauth_transactions"
  ADD CONSTRAINT "requester_oauth_transactions_host" CHECK (((host_account_id IS NOT NULL) OR (purpose = 'request'::text)));

ALTER TABLE "app"."requests"
  ADD CONSTRAINT "requests_host_or_group" CHECK (((host_account_id IS NOT NULL) OR ((group_meeting_id IS NOT NULL) AND (NOT is_sample))));
