SET local check_function_bodies = off;

ALTER TABLE "app"."requests"
  DROP CONSTRAINT "requests_identified_contact";

CREATE TABLE "app"."kakaotalk_identities" (
  "user_hash"       text                     NOT NULL,
  "host_account_id" uuid                     NOT NULL,
  "kind"            text                     NOT NULL,
  "binding_id"      uuid,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "kakaotalk_identities_binding_id_key" UNIQUE (binding_id),
  CONSTRAINT "kakaotalk_identities_kind_check" CHECK ((kind = ANY (ARRAY['linked'::text, 'claimed'::text]))),
  CONSTRAINT "kakaotalk_identities_linked" CHECK (((kind = 'linked'::text) = (binding_id IS NOT NULL))),
  CONSTRAINT "kakaotalk_identities_pkey" PRIMARY KEY (user_hash),
  CONSTRAINT "kakaotalk_identities_user_hash_check" CHECK ((user_hash ~ '^[0-9a-f]{64}$'::text))
);

ALTER TABLE "app"."kakaotalk_identities"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "app"."kakaotalk_room_meetings" (
  "id"                        uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "group_id"                  uuid                     NOT NULL,
  "organizer_hash"            text,
  "organizer_name_ciphertext" text,
  "sealed_key_id"             text,
  "purpose"                   text,
  "duration_minutes"          integer,
  "range_start"               date,
  "range_end"                 date,
  "participant_limit"         integer,
  "host_account_id"           uuid,
  "claim_hash"                text,
  "claim_ciphertext"          text,
  "claimed_at"                timestamp with time zone,
  "expires_at"                timestamp with time zone,
  "group_meeting_id"          uuid,
  "bound_at"                  timestamp with time zone,
  "detached_at"               timestamp with time zone,
  "ended_at"                  timestamp with time zone,
  "created_at"                timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"                timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "kakaotalk_room_meetings_binding" CHECK (((group_meeting_id IS NULL) OR ((bound_at IS
    NOT NULL) AND (expires_at IS NULL) AND (organizer_hash IS NULL) AND (organizer_name_ciphertext IS NULL) AND (claim_ciphertext IS NULL) AND (purpose IS NULL) AND
    (duration_minutes IS NULL) AND (range_start IS NULL) AND (range_end IS NULL) AND (participant_limit IS NULL)))),
  CONSTRAINT "kakaotalk_room_meetings_claim_hash_check" CHECK ((claim_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "kakaotalk_room_meetings_claim_hash_key" UNIQUE (claim_hash),
  CONSTRAINT "kakaotalk_room_meetings_claimed" CHECK (((claimed_at IS NULL) OR ((host_account_id IS NOT NULL) AND (claim_hash IS NOT NULL) AND (claim_ciphertext IS NULL)))),
  CONSTRAINT "kakaotalk_room_meetings_duration_minutes_check" CHECK (((duration_minutes >= 5) AND (duration_minutes <= 480))),
  CONSTRAINT "kakaotalk_room_meetings_group_meeting_id_key" UNIQUE (group_meeting_id),
  CONSTRAINT "kakaotalk_room_meetings_organizer_hash_check" CHECK ((organizer_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "kakaotalk_room_meetings_participant_limit_check" CHECK (((participant_limit >= 1) AND (participant_limit <= 20))),
  CONSTRAINT "kakaotalk_room_meetings_pkey" PRIMARY KEY (id),
  CONSTRAINT "kakaotalk_room_meetings_purpose_check" CHECK (((char_length(purpose) >= 1) AND (char_length(purpose) <= 200))),
  CONSTRAINT "kakaotalk_room_meetings_range"
    CHECK ((((range_start IS NULL) = (range_end IS NULL)) AND ((range_start IS NULL) OR ((range_start <= range_end) AND ((range_end - range_start) <= 30))))),
  CONSTRAINT "kakaotalk_room_meetings_sealed" CHECK ((((claim_ciphertext IS NULL) OR (claim_hash IS
    NOT NULL)) AND (((organizer_name_ciphertext IS NULL) AND (claim_ciphertext IS NULL)) OR (sealed_key_id IS NOT NULL)))),
  CONSTRAINT "kakaotalk_room_meetings_start" CHECK (((group_meeting_id IS NOT NULL) OR ((organizer_hash IS NOT NULL) AND (expires_at IS
    NOT NULL) AND (bound_at IS NULL) AND (detached_at IS NULL) AND (ended_at IS NULL)))),
  CONSTRAINT "kakaotalk_room_meetings_terms" CHECK (((group_meeting_id IS NOT NULL) OR ((host_account_id IS NULL) AND (claim_hash IS NULL)) OR ((purpose IS
    NOT NULL) AND (duration_minutes IS NOT NULL) AND (range_start IS NOT NULL) AND (participant_limit IS NOT NULL))))
);

ALTER TABLE "app"."kakaotalk_room_meetings"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "app"."group_meetings"
  ADD COLUMN "organizer_hash" text;

ALTER TABLE "app"."kakaotalk_groups"
  ADD COLUMN "member_count" integer;

ALTER TABLE "app"."kakaotalk_groups"
  ADD COLUMN "member_count_at" timestamp WITH time zone;

ALTER TABLE "app"."kakaotalk_groups"
  ADD COLUMN "open_chat" boolean;

ALTER TABLE "app"."requests"
  ADD COLUMN "edit_token_hash" text;

CREATE OR REPLACE FUNCTION app.check_kakaotalk_identity_binding()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  IF NEW.binding_id IS NOT NULL THEN
    PERFORM 1 FROM app.imessage_bindings
    WHERE id = NEW.binding_id AND channel = 'kakaotalk' AND state = 'active'
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A linked KakaoTalk identity needs an active KakaoTalk binding.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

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
END;
$function$;

CREATE OR REPLACE FUNCTION app.end_kakaotalk_linked_identity()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  DELETE FROM app.kakaotalk_identities WHERE binding_id = NEW.id;
  RETURN NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION app.keep_spent_claim()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  IF OLD.claimed_at IS NOT NULL AND (
    NEW.claimed_at IS DISTINCT FROM OLD.claimed_at
    OR NEW.host_account_id IS DISTINCT FROM OLD.host_account_id
    OR NEW.claim_hash IS DISTINCT FROM OLD.claim_hash
  ) THEN
    RAISE EXCEPTION 'The claim link was already used.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

ALTER TABLE "app"."group_meetings"
  ADD CONSTRAINT "group_meetings_organizer_hash_check" CHECK ((organizer_hash ~ '^[0-9a-f]{64}$'::text));

ALTER TABLE "app"."imessage_bindings"
  ADD CONSTRAINT "imessage_bindings_id_host_key" UNIQUE (id, host_account_id);

ALTER TABLE "app"."kakaotalk_groups"
  ADD CONSTRAINT "kakaotalk_groups_member_count_check" CHECK (((member_count >= 1) AND (member_count <= 10000)));

ALTER TABLE "app"."kakaotalk_groups"
  ADD CONSTRAINT "kakaotalk_groups_member_count" CHECK (((member_count IS NULL) = (member_count_at IS NULL)));

ALTER TABLE "app"."kakaotalk_identities"
  ADD CONSTRAINT "kakaotalk_identities_binding_host_fkey" FOREIGN KEY (binding_id, host_account_id) REFERENCES app.imessage_bindings(id, host_account_id) ON DELETE CASCADE;

ALTER TABLE "app"."kakaotalk_identities"
  ADD CONSTRAINT "kakaotalk_identities_host_account_id_fkey" FOREIGN KEY (host_account_id) REFERENCES app.host_accounts(id) ON DELETE CASCADE;

ALTER TABLE "app"."kakaotalk_room_meetings"
  ADD CONSTRAINT "kakaotalk_room_meetings_group_id_fkey" FOREIGN KEY (group_id) REFERENCES app.kakaotalk_groups(id) ON DELETE CASCADE;

ALTER TABLE "app"."kakaotalk_room_meetings"
  ADD CONSTRAINT "kakaotalk_room_meetings_group_meeting_id_fkey" FOREIGN KEY (group_meeting_id) REFERENCES app.group_meetings(id) ON DELETE CASCADE;

ALTER TABLE "app"."kakaotalk_room_meetings"
  ADD CONSTRAINT "kakaotalk_room_meetings_host_account_id_fkey" FOREIGN KEY (host_account_id) REFERENCES app.host_accounts(id) ON DELETE CASCADE;

ALTER TABLE "app"."requests"
  ADD CONSTRAINT "requests_edit_token_hash_check" CHECK ((edit_token_hash ~ '^[0-9a-f]{64}$'::text));

ALTER TABLE "app"."requests"
  ADD CONSTRAINT "requests_edit_token_hash_key" UNIQUE (edit_token_hash);

ALTER TABLE "app"."requests"
  ADD CONSTRAINT "requests_identified_contact" CHECK (((state = 'draft'::text) OR ((requester_name IS NOT NULL) AND (is_sample OR (contact_email IS NOT NULL) OR (edit_token_hash IS
    NOT NULL)))));

ALTER TABLE "app"."requests"
  ADD CONSTRAINT "requests_painted" CHECK (((edit_token_hash IS NULL) OR ((group_meeting_id IS NOT NULL) AND (contact_email IS NULL) AND (NOT is_sample))));

CREATE INDEX group_meetings_organizer_idx ON app.group_meetings USING btree (organizer_hash)
  WHERE (organizer_hash IS NOT NULL);

CREATE UNIQUE INDEX kakaotalk_identities_claimed_host_key ON app.kakaotalk_identities USING btree (host_account_id)
  WHERE (kind = 'claimed'::text);

CREATE INDEX kakaotalk_room_meetings_expiry_idx ON app.kakaotalk_room_meetings USING btree (expires_at)
  WHERE (group_meeting_id IS NULL);

CREATE UNIQUE INDEX kakaotalk_room_meetings_live_group_key ON app.kakaotalk_room_meetings USING btree (group_id)
  WHERE (ended_at IS NULL);

CREATE INDEX kakaotalk_room_meetings_organizer_idx ON app.kakaotalk_room_meetings USING btree (organizer_hash)
  WHERE (organizer_hash IS NOT NULL);

CREATE INDEX kakaotalk_room_meetings_waiting_host_idx ON app.kakaotalk_room_meetings USING btree (host_account_id)
  WHERE (group_meeting_id IS NULL);

CREATE TRIGGER imessage_bindings_end_kakaotalk_identity
  AFTER UPDATE OF state ON app.imessage_bindings
  FOR EACH ROW
  WHEN ((new.state <> 'active'::text))
  EXECUTE FUNCTION app.end_kakaotalk_linked_identity();

CREATE TRIGGER kakaotalk_identities_active_binding
  BEFORE INSERT OR UPDATE OF binding_id, host_account_id ON app.kakaotalk_identities
  FOR EACH ROW
  EXECUTE FUNCTION app.check_kakaotalk_identity_binding();

CREATE TRIGGER kakaotalk_room_meetings_claim_once
  BEFORE UPDATE OF claimed_at, host_account_id, claim_hash ON app.kakaotalk_room_meetings
  FOR EACH ROW
  EXECUTE FUNCTION app.keep_spent_claim();

REVOKE ALL ON FUNCTION "app"."check_kakaotalk_identity_binding"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "app"."check_kakaotalk_identity_binding"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "app"."check_kakaotalk_identity_binding"() TO "postgres";

REVOKE ALL ON FUNCTION "app"."end_kakaotalk_linked_identity"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "app"."end_kakaotalk_linked_identity"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "app"."end_kakaotalk_linked_identity"() TO "postgres";

REVOKE ALL ON FUNCTION "app"."keep_spent_claim"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "app"."keep_spent_claim"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "app"."keep_spent_claim"() TO "postgres";
