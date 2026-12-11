SET local check_function_bodies = off;

ALTER TABLE "app"."agent_sessions"
  DROP CONSTRAINT "agent_sessions_principal_type_check";

ALTER TABLE "app"."discussions"
  DROP CONSTRAINT "discussions_audience_check";

ALTER TABLE "app"."discussions"
  DROP CONSTRAINT "discussions_principal_type_check";

ALTER TABLE "app"."email_replies"
  DROP CONSTRAINT "email_replies_final_cleared";

ALTER TABLE "app"."email_replies"
  DROP CONSTRAINT "email_replies_kind_check";

CREATE TABLE "app"."email_meeting_agreements" (
  "meeting_id"          uuid                     NOT NULL,
  "offer_id"            uuid                     NOT NULL,
  "person_id"           uuid                     NOT NULL,
  "provider_message_id" text                     NOT NULL,
  "created_at"          timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "email_meeting_agreements_pkey" PRIMARY KEY (offer_id, person_id),
  CONSTRAINT "email_meeting_agreements_provider_message_id_check" CHECK (((char_length(provider_message_id) >= 1) AND (char_length(provider_message_id) <= 1000)))
);

ALTER TABLE "app"."email_meeting_agreements"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "app"."email_meeting_inputs" (
  "input_id"            uuid                     NOT NULL,
  "meeting_id"          uuid                     NOT NULL,
  "person_id"           uuid                     NOT NULL,
  "receipt_id"          uuid,
  "provider_message_id" text                     NOT NULL,
  "created_at"          timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "email_meeting_inputs_message_key" UNIQUE (meeting_id, provider_message_id),
  CONSTRAINT "email_meeting_inputs_pkey" PRIMARY KEY (input_id),
  CONSTRAINT "email_meeting_inputs_provider_message_id_check" CHECK (((char_length(provider_message_id) >= 1) AND (char_length(provider_message_id) <= 1000)))
);

ALTER TABLE "app"."email_meeting_inputs"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "app"."email_meeting_offers" (
  "id"         uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "meeting_id" uuid                     NOT NULL,
  "starts_at"  timestamp with time zone NOT NULL,
  "ends_at"    timestamp with time zone NOT NULL,
  "source"     text                     NOT NULL,
  "position"   integer                  NOT NULL,
  "state"      text                     NOT NULL DEFAULT 'open'::text,
  "offered_at" timestamp with time zone,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "email_meeting_offers_id_meeting_key" UNIQUE (id, meeting_id),
  CONSTRAINT "email_meeting_offers_order" CHECK ((starts_at < ends_at)),
  CONSTRAINT "email_meeting_offers_pkey" PRIMARY KEY (id),
  CONSTRAINT "email_meeting_offers_position_check" CHECK (("position" >= 1)),
  CONSTRAINT "email_meeting_offers_position_key" UNIQUE (meeting_id, "position"),
  CONSTRAINT "email_meeting_offers_source_check" CHECK ((source = ANY (ARRAY['evaluation'::text, 'attendee'::text, 'host'::text]))),
  CONSTRAINT "email_meeting_offers_state_check" CHECK ((state = ANY (ARRAY['open'::text, 'gone'::text, 'booked'::text])))
);

ALTER TABLE "app"."email_meeting_offers"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "app"."email_meeting_people" (
  "id"                 uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "meeting_id"         uuid                     NOT NULL,
  "role"               text                     NOT NULL,
  "address_hash"       text                     NOT NULL,
  "address_ciphertext" text                     NOT NULL,
  "name_ciphertext"    text,
  "sealed_key_id"      text                     NOT NULL,
  "label"              text                     NOT NULL,
  "timezone"           text,
  "present"            boolean                  NOT NULL DEFAULT true,
  "joined_at"          timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"         timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "email_meeting_people_address_hash_check" CHECK ((address_hash ~ '^[0-9a-f]{64}$'::text)),
  CONSTRAINT "email_meeting_people_address_key" UNIQUE (meeting_id, address_hash),
  CONSTRAINT "email_meeting_people_label_check" CHECK (((char_length(label) >= 1) AND (char_length(label) <= 40))),
  CONSTRAINT "email_meeting_people_label_key" UNIQUE (meeting_id, label),
  CONSTRAINT "email_meeting_people_pkey" PRIMARY KEY (id),
  CONSTRAINT "email_meeting_people_present" CHECK (((role = 'copied'::text) OR present)),
  CONSTRAINT "email_meeting_people_role_check" CHECK ((role = ANY (ARRAY['host'::text, 'attendee'::text, 'copied'::text]))),
  CONSTRAINT "email_meeting_people_timezone_check" CHECK (((char_length(timezone) >= 1) AND (char_length(timezone) <= 64)))
);

ALTER TABLE "app"."email_meeting_people"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "app"."email_meetings" (
  "id"                      uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "host_account_id"         uuid                     NOT NULL,
  "inbox_id"                text                     NOT NULL,
  "thread_id"               text                     NOT NULL,
  "state"                   text                     NOT NULL DEFAULT 'offering'::text,
  "language"                text                     NOT NULL DEFAULT 'en'::text,
  "subject_ciphertext"      text,
  "sealed_key_id"           text                     NOT NULL,
  "duration_minutes"        integer                  NOT NULL,
  "range_start"             date                     NOT NULL,
  "range_end"               date                     NOT NULL,
  "timezone"                text                     NOT NULL,
  "location_mode"           text,
  "place"                   text,
  "check_first"             boolean                  NOT NULL DEFAULT false,
  "latest_message_id"       text                     NOT NULL,
  "settled_offer_id"        uuid,
  "calendar_id"             text,
  "event_id"                text,
  "event_evidence"          jsonb,
  "event_attempt"           integer                  NOT NULL DEFAULT 0,
  "booking_attempt"         uuid,
  "booking_started_at"      timestamp with time zone,
  "booked_start"            timestamp with time zone,
  "booked_end"              timestamp with time zone,
  "people_limit_noticed_at" timestamp with time zone,
  "created_at"              timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at"              timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at"              timestamp with time zone NOT NULL DEFAULT (now() + '14 days'::interval),
  "booked_at"               timestamp with time zone,
  "ended_at"                timestamp with time zone,
  CONSTRAINT "email_meetings_booked_order" CHECK (((booked_start IS NULL) OR (booked_start < booked_end))),
  CONSTRAINT "email_meetings_booked" CHECK ((((booked_at IS NOT NULL) = ((event_id IS NOT NULL) AND (booked_start IS NOT NULL) AND (booked_end IS
    NOT NULL))) AND ((state <> 'booked'::text) OR (booked_at IS NOT NULL)))),
  CONSTRAINT "email_meetings_duration_minutes_check" CHECK (((duration_minutes >= 5) AND (duration_minutes <= 480))),
  CONSTRAINT "email_meetings_ended" CHECK (((state = ANY (ARRAY['stopped'::text, 'expired'::text, 'cancelled'::text])) = (ended_at IS NOT NULL))),
  CONSTRAINT "email_meetings_event_attempt_check" CHECK (((event_attempt >= 0) AND (event_attempt <= 31))),
  CONSTRAINT "email_meetings_event_evidence_check" CHECK ((jsonb_typeof(event_evidence) = 'object'::text)),
  CONSTRAINT "email_meetings_event_id_check" CHECK ((event_id ~ '^[0-9a-v]{5,}$'::text)),
  CONSTRAINT "email_meetings_inbox_id_check" CHECK (((char_length(inbox_id) >= 1) AND (char_length(inbox_id) <= 320))),
  CONSTRAINT "email_meetings_language_check" CHECK ((language = ANY (ARRAY['en'::text, 'ko'::text]))),
  CONSTRAINT "email_meetings_latest_message_id_check" CHECK (((char_length(latest_message_id) >= 1) AND (char_length(latest_message_id) <= 1000))),
  CONSTRAINT "email_meetings_location_mode_check" CHECK ((location_mode = ANY (ARRAY['online'::text, 'in_person'::text]))),
  CONSTRAINT "email_meetings_pkey" PRIMARY KEY (id),
  CONSTRAINT "email_meetings_place_check" CHECK (((char_length(place) >= 1) AND (char_length(place) <= 200))),
  CONSTRAINT "email_meetings_range" CHECK (((range_start <= range_end) AND ((range_end - range_start) <= 60))),
  CONSTRAINT "email_meetings_settled" CHECK (((state = ANY (ARRAY['booking'::text, 'booked'::text])) <= (settled_offer_id IS NOT NULL))),
  CONSTRAINT "email_meetings_state_check"
    CHECK ((state = ANY (ARRAY['offering'::text, 'awaiting_host'::text, 'booking'::text, 'booked'::text, 'stopped'::text, 'expired'::text, 'cancelled'::text]))),
  CONSTRAINT "email_meetings_thread_id_check" CHECK (((char_length(thread_id) >= 1) AND (char_length(thread_id) <= 1000))),
  CONSTRAINT "email_meetings_thread_key" UNIQUE (inbox_id, thread_id),
  CONSTRAINT "email_meetings_timezone_check" CHECK (((char_length(timezone) >= 1) AND (char_length(timezone) <= 64)))
);

ALTER TABLE "app"."email_meetings"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "app"."email_replies"
  ADD COLUMN "email_meeting_id" uuid;

ALTER TABLE "app"."email_replies"
  ADD COLUMN "recipients_ciphertext" text;

ALTER TABLE "app"."email_replies"
  ADD COLUMN "recipients_key_id" text;

ALTER TABLE "app"."google_identities"
  ADD COLUMN "email_hash" text;

CREATE OR REPLACE FUNCTION app.cleanup_email_records (
  row_limit integer
)
  RETURNS integer
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  removed integer := 0;
  step integer;
  ids uuid[];
BEGIN
  UPDATE app.email_links
  SET state = 'voided', ended_at = now(), code_ciphertext = NULL, code_key_id = NULL
  WHERE state = 'pending' AND expires_at <= now();

  DELETE FROM app.email_replies
  WHERE id IN (
    SELECT id FROM app.email_replies WHERE created_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.email_links
  WHERE id IN (
    SELECT l.id FROM app.email_links l JOIN app.requests r ON r.id = l.request_id
    WHERE r.created_at < now() - interval '30 days'
    LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.email_threads
  WHERE id IN (
    SELECT t.id FROM app.email_threads t JOIN app.requests r ON r.id = t.request_id
    WHERE r.created_at < now() - interval '30 days'
    LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  ids := array(
    SELECT id FROM app.email_meetings
    WHERE ended_at < now() - interval '30 days'
       OR (state = 'booked' AND booked_end < now() - interval '30 days')
    ORDER BY id
    LIMIT row_limit
  );
  IF cardinality(ids) > 0 THEN
    PERFORM app.delete_discussion_records(array(
      SELECT d.id FROM app.discussions d WHERE d.principal_type = 'email_meeting' AND d.principal_id = ANY (ids)
    ));
    DELETE FROM app.email_meetings WHERE id = ANY (ids);
    GET DIAGNOSTICS step = ROW_COUNT;
    removed := removed + step;
  END IF;

  DELETE FROM app.email_receipts
  WHERE id IN (
    SELECT id FROM app.email_receipts WHERE received_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  RETURN removed;
END;
$function$;

ALTER TABLE "app"."agent_sessions"
  ADD CONSTRAINT "agent_sessions_principal_type_check"
    CHECK ((principal_type = ANY (ARRAY['host_account'::text, 'requester_request'::text, 'public_intake'::text, 'kakaotalk_group'::text, 'email_meeting'::text])));

ALTER TABLE "app"."discussions"
  ADD CONSTRAINT "discussions_audience_check"
    CHECK ((audience = ANY (ARRAY['host_setup'::text, 'host_review'::text, 'public_intake'::text, 'requester'::text, 'group_chat'::text, 'email_meeting'::text])));

ALTER TABLE "app"."discussions"
  ADD CONSTRAINT "discussions_principal_type_check"
    CHECK ((principal_type = ANY (ARRAY['host_account'::text, 'requester_request'::text, 'public_intake'::text, 'kakaotalk_group'::text, 'email_meeting'::text])));

ALTER TABLE "app"."email_meeting_inputs"
  ADD CONSTRAINT "email_meeting_inputs_input_id_fkey" FOREIGN KEY (input_id) REFERENCES app.conversation_inputs(id) ON DELETE CASCADE;

ALTER TABLE "app"."email_meeting_inputs"
  ADD CONSTRAINT "email_meeting_inputs_receipt_id_fkey" FOREIGN KEY (receipt_id) REFERENCES app.email_receipts(id) ON DELETE SET NULL;

ALTER TABLE "app"."email_meeting_agreements"
  ADD CONSTRAINT "email_meeting_agreements_offer_fkey" FOREIGN KEY (offer_id, meeting_id) REFERENCES app.email_meeting_offers(id, meeting_id) ON DELETE CASCADE;

ALTER TABLE "app"."email_meeting_agreements"
  ADD CONSTRAINT "email_meeting_agreements_person_id_fkey" FOREIGN KEY (person_id) REFERENCES app.email_meeting_people(id) ON DELETE CASCADE;

ALTER TABLE "app"."email_meeting_inputs"
  ADD CONSTRAINT "email_meeting_inputs_person_id_fkey" FOREIGN KEY (person_id) REFERENCES app.email_meeting_people(id) ON DELETE CASCADE;

ALTER TABLE "app"."email_meetings"
  ADD CONSTRAINT "email_meetings_host_account_id_fkey" FOREIGN KEY (host_account_id) REFERENCES app.host_accounts(id) ON DELETE CASCADE;

ALTER TABLE "app"."email_meeting_agreements"
  ADD CONSTRAINT "email_meeting_agreements_meeting_id_fkey" FOREIGN KEY (meeting_id) REFERENCES app.email_meetings(id) ON DELETE CASCADE;

ALTER TABLE "app"."email_meeting_inputs"
  ADD CONSTRAINT "email_meeting_inputs_meeting_id_fkey" FOREIGN KEY (meeting_id) REFERENCES app.email_meetings(id) ON DELETE CASCADE;

ALTER TABLE "app"."email_meeting_offers"
  ADD CONSTRAINT "email_meeting_offers_meeting_id_fkey" FOREIGN KEY (meeting_id) REFERENCES app.email_meetings(id) ON DELETE CASCADE;

ALTER TABLE "app"."email_meeting_people"
  ADD CONSTRAINT "email_meeting_people_meeting_id_fkey" FOREIGN KEY (meeting_id) REFERENCES app.email_meetings(id) ON DELETE CASCADE;

ALTER TABLE "app"."email_replies"
  ADD CONSTRAINT "email_replies_email_meeting_id_fkey" FOREIGN KEY (email_meeting_id) REFERENCES app.email_meetings(id) ON DELETE CASCADE;

ALTER TABLE "app"."email_replies"
  ADD CONSTRAINT "email_replies_final_cleared" CHECK (((completed_at IS NULL) OR ((text IS NULL) AND (secret_ciphertext IS NULL) AND (recipients_ciphertext IS NULL))));

ALTER TABLE "app"."email_replies"
  ADD CONSTRAINT "email_replies_kind_check"
    CHECK
    ((kind = ANY (ARRAY['turn'::text, 'link_confirmation'::text, 'start_refusal'::text, 'closed'::text, 'too_long'::text, 'unprocessed'::text, 'notice'::text,
    'delegation_refusal'::text, 'booked'::text, 'offers'::text, 'stopped'::text, 'expired'::text, 'cancelled'::text])));

ALTER TABLE "app"."email_replies"
  ADD CONSTRAINT "email_replies_meeting_kinds"
    CHECK ((((kind = ANY (ARRAY['booked'::text, 'offers'::text, 'stopped'::text, 'expired'::text, 'cancelled'::text])) <= (email_meeting_id IS
    NOT NULL)) AND ((kind <> 'delegation_refusal'::text) OR ((request_id IS NULL) AND (email_meeting_id IS NULL) AND (binding_id IS NULL))) AND
    ((email_meeting_id IS NULL) OR (kind = ANY (ARRAY['turn'::text, 'booked'::text, 'offers'::text, 'stopped'::text, 'expired'::text, 'cancelled'::text])))));

ALTER TABLE "app"."email_replies"
  ADD CONSTRAINT "email_replies_meeting_recipients" CHECK (((completed_at IS
    NOT NULL) OR ((email_meeting_id IS NULL) AND (kind <> 'delegation_refusal'::text)) OR (recipients_ciphertext IS
    NOT NULL) OR ((kind = 'turn'::text) AND (state = 'waiting'::text))));

ALTER TABLE "app"."email_replies"
  ADD CONSTRAINT "email_replies_one_subject" CHECK (((request_id IS NULL) OR (email_meeting_id IS NULL)));

ALTER TABLE "app"."email_replies"
  ADD CONSTRAINT "email_replies_sealed_recipients" CHECK (((recipients_ciphertext IS NULL) = (recipients_key_id IS NULL)));

ALTER TABLE "app"."google_identities"
  ADD CONSTRAINT "google_identities_email_hash_check" CHECK ((email_hash ~ '^[0-9a-f]{64}$'::text));

CREATE INDEX email_meeting_agreements_meeting_idx ON app.email_meeting_agreements USING btree (meeting_id);

CREATE INDEX email_meeting_agreements_person_idx ON app.email_meeting_agreements USING btree (person_id);

CREATE INDEX email_meeting_inputs_person_idx ON app.email_meeting_inputs USING btree (person_id);

CREATE INDEX email_meeting_inputs_receipt_idx ON app.email_meeting_inputs USING btree (receipt_id);

CREATE UNIQUE INDEX email_meeting_offers_time_key ON app.email_meeting_offers USING btree (meeting_id, starts_at, ends_at)
  WHERE (state <> 'gone'::text);

CREATE UNIQUE INDEX email_meeting_people_host_key ON app.email_meeting_people USING btree (meeting_id)
  WHERE (ROLE = 'host'::text);

CREATE INDEX email_meetings_booked_end_idx ON app.email_meetings USING btree (booked_end)
  WHERE (state = 'booked'::text);

CREATE INDEX email_meetings_ended_idx ON app.email_meetings USING btree (ended_at)
  WHERE (ended_at IS NOT NULL);

CREATE INDEX email_meetings_host_idx ON app.email_meetings USING btree (host_account_id, created_at DESC);

CREATE INDEX email_replies_meeting_idx ON app.email_replies USING btree (email_meeting_id)
  WHERE (email_meeting_id IS NOT NULL);

CREATE INDEX google_identities_email_hash_idx ON app.google_identities USING btree (email_hash)
  WHERE (email_hash IS NOT NULL);
