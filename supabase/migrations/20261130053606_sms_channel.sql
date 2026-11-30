SET local check_function_bodies = off;

ALTER TABLE "app"."channel_usage_days"
  DROP CONSTRAINT "channel_usage_days_channel_check";

ALTER TABLE "app"."imessage_bindings"
  DROP CONSTRAINT "imessage_bindings_channel_check";

ALTER TABLE "app"."imessage_links"
  DROP CONSTRAINT "imessage_links_channel_check";

ALTER TABLE "app"."imessage_outbox"
  DROP CONSTRAINT "imessage_outbox_channel_check";

ALTER TABLE "app"."imessage_receipts"
  DROP CONSTRAINT "imessage_receipts_channel_check";

ALTER TABLE "app"."requester_imessage_bindings"
  DROP CONSTRAINT "requester_imessage_bindings_channel_check";

CREATE TABLE "app"."sms_consents" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "sender_hash"     text                     NOT NULL,
  "role"            text                     NOT NULL,
  "binding_id"      uuid                     NOT NULL,
  "consent_version" text                     NOT NULL,
  "consented_at"    timestamp with time zone NOT NULL,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  "ended_at"        timestamp with time zone,
  "ended_reason"    text,
  CONSTRAINT "sms_consents_binding_key" UNIQUE ("role", binding_id),
  CONSTRAINT "sms_consents_consent_version_check" CHECK (((char_length(consent_version) >= 1) AND (char_length(consent_version) <= 40))),
  CONSTRAINT "sms_consents_ended_reason_check" CHECK ((ended_reason = ANY (ARRAY['unlinked'::text, 'opted_out'::text, 'replaced'::text, 'failed'::text, 'ended'::text]))),
  CONSTRAINT "sms_consents_ended" CHECK (((ended_at IS NULL) = (ended_reason IS NULL))),
  CONSTRAINT "sms_consents_pkey" PRIMARY KEY (id),
  CONSTRAINT "sms_consents_role_check" CHECK ((role = ANY (ARRAY['host'::text, 'guest'::text]))),
  CONSTRAINT "sms_consents_sender_hash_check" CHECK ((sender_hash ~ '^[0-9a-f]{64}$'::text))
);

ALTER TABLE "app"."sms_consents"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "app"."sms_gateway_health" (
  "gateway"      text                     NOT NULL DEFAULT 'gateway'::text,
  "last_seen_at" timestamp with time zone NOT NULL DEFAULT now(),
  "device_id"    text                     NOT NULL,
  CONSTRAINT "sms_gateway_health_device_id_check" CHECK (((char_length(device_id) >= 1) AND (char_length(device_id) <= 100))),
  CONSTRAINT "sms_gateway_health_gateway_check" CHECK ((gateway = 'gateway'::text)),
  CONSTRAINT "sms_gateway_health_pkey" PRIMARY KEY (gateway)
);

ALTER TABLE "app"."sms_gateway_health"
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE "app"."imessage_links"
  ADD COLUMN "sms_consent_version" text;

ALTER TABLE "app"."imessage_links"
  ADD COLUMN "sms_consent_at" timestamp WITH time zone;

ALTER TABLE "app"."imessage_outbox"
  ADD COLUMN "delivered_at" timestamp WITH time zone;

ALTER TABLE "app"."imessage_outbox"
  ADD COLUMN "delivery_failure" text;

CREATE OR REPLACE FUNCTION app.cleanup_imessage_records (
  row_limit integer
)
  RETURNS integer
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  removed integer := 0;
  step integer;
BEGIN
  UPDATE app.imessage_links
  SET state = 'expired', ended_at = now(), code_ciphertext = NULL, phone_ciphertext = NULL,
      sender_ciphertext = NULL, space_ciphertext = NULL, fallback_code_hash = NULL
  WHERE (state = 'pending' AND expires_at <= now()) OR (state = 'received' AND confirm_by <= now());

  UPDATE app.requester_imessage_bindings
  SET state = 'ended', ended_at = now(), sender_ciphertext = NULL, space_ciphertext = NULL
  WHERE state = 'active' AND created_at <= now() - interval '30 days';

  DELETE FROM app.imessage_outbox
  WHERE id IN (
    SELECT id FROM app.imessage_outbox WHERE created_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.imessage_receipts
  WHERE id IN (
    SELECT id FROM app.imessage_receipts WHERE received_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.imessage_bindings
  WHERE id IN (
    SELECT id FROM app.imessage_bindings WHERE state = 'unlinked' AND ended_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.requester_imessage_bindings
  WHERE id IN (
    SELECT id FROM app.requester_imessage_bindings WHERE state <> 'active' AND ended_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.imessage_links
  WHERE id IN (
    SELECT id FROM app.imessage_links WHERE ended_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.sms_consents
  WHERE id IN (
    SELECT id FROM app.sms_consents WHERE ended_at < now() - interval '4 years' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  RETURN removed;
END;
$function$;

CREATE OR REPLACE FUNCTION app.close_sms_consent()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.channel = 'sms' THEN
      UPDATE app.sms_consents
      SET ended_at = now(), ended_reason = 'ended'
      WHERE role = TG_ARGV[0] AND binding_id = OLD.id AND ended_at IS NULL;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.channel = 'sms' AND OLD.state = 'active' AND NEW.state <> 'active' THEN
    UPDATE app.sms_consents
    SET ended_at = now(),
        ended_reason = CASE NEW.state WHEN 'unlinked' THEN 'unlinked' WHEN 'moved' THEN 'replaced' ELSE 'ended' END
    WHERE role = TG_ARGV[0] AND binding_id = NEW.id AND ended_at IS NULL;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION app.operator_channel_usage_report (
  p_period text,
  p_count  integer,
  p_until  date
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
DECLARE
  span integer;
  max_count integer;
  last_start date;
  first_start date;
BEGIN
  IF p_period IS NULL OR p_period NOT IN ('day', 'week') THEN
    RAISE EXCEPTION 'period must be day or week' USING ERRCODE = '22023';
  END IF;

  span := CASE p_period WHEN 'day' THEN 1 ELSE 7 END;
  max_count := CASE p_period WHEN 'day' THEN 90 ELSE 52 END;

  IF p_count IS NULL OR p_count NOT BETWEEN 1 AND max_count THEN
    RAISE EXCEPTION 'period count out of range' USING ERRCODE = '22023';
  END IF;

  last_start := coalesce(p_until, (now() AT TIME ZONE 'UTC')::date);
  IF p_period = 'week' THEN
    last_start := date_trunc('week', last_start::timestamp)::date;
  END IF;
  first_start := last_start - span * (p_count - 1);

  RETURN (
    WITH starts AS (
      SELECT (first_start + span * i) AS start FROM generate_series(0, p_count - 1) AS i
    ),
    channels AS (
      SELECT name, ord FROM unnest(array['imessage', 'whatsapp', 'telegram', 'kakaotalk', 'sms']) WITH ORDINALITY AS c (name, ord)
    ),
    cells AS (
      SELECT c.name, c.ord, s.start,
             count(u.day)::int AS recorded_days,
             coalesce(max(u.active_hosts), 0) AS active_hosts,
             coalesce(sum(u.inbound_messages), 0)::int AS inbound_messages,
             coalesce(sum(u.guest_links), 0)::int AS guest_links,
             coalesce(sum(u.guest_bookings), 0)::int AS guest_bookings
      FROM channels c
      CROSS JOIN starts s
      LEFT JOIN app.channel_usage_days u ON u.channel = c.name AND u.day >= s.start AND u.day < s.start + span
      GROUP BY c.name, c.ord, s.start
    )
    SELECT jsonb_build_object(
      'version', 1,
      'observedAt', now(),
      'period', p_period,
      'from', first_start,
      'to', last_start + span - 1,
      'recordedFrom', (SELECT min(day) FROM app.channel_usage_days),
      'lastRecordedAt', (SELECT max(recorded_at) FROM app.channel_usage_days),
      'channels', (
        SELECT jsonb_agg(jsonb_build_object('name', x.name, 'periods', x.periods) ORDER BY x.ord)
        FROM (
          SELECT name, ord,
                 jsonb_agg(
                   jsonb_build_object(
                     'start', start,
                     'recordedDays', recorded_days,
                     'activeHosts', active_hosts,
                     'inboundMessages', inbound_messages,
                     'guestLinks', guest_links,
                     'guestBookings', guest_bookings
                   )
                   ORDER BY start
                 ) AS periods
          FROM cells
          GROUP BY name, ord
        ) x
      ),
      'notes', jsonb_build_array(
        'activeHosts: hosts with an active host binding at any time in the day; for a week, the highest day',
        'guestLinks: requests whose guest linked the channel; a request does not record the channel a conversation started in',
        'guestBookings: original bookings confirmed on requests whose guest linked the channel',
        'counted hourly for the last 7 UTC days; a day is final after that, and a host or request deleted before then is not counted',
        'a period with fewer recorded days than its length was not fully counted; its zeros are not measurements'
      )
    )
  );
END;
$function$;

CREATE OR REPLACE FUNCTION app.record_channel_usage_day (
  p_day date
)
  RETURNS void
  LANGUAGE sql
  SET search_path TO ''
  AS $function$
  WITH bounds AS (
    SELECT p_day::timestamp AT TIME ZONE 'UTC' AS day_start, (p_day + 1)::timestamp AT TIME ZONE 'UTC' AS day_end
  ),
  channels AS (
    SELECT unnest(array['imessage', 'whatsapp', 'telegram', 'kakaotalk', 'sms']) AS channel
  )
  INSERT INTO app.channel_usage_days AS u (day, channel, active_hosts, inbound_messages, guest_links, guest_bookings, recorded_at)
  SELECT
    p_day,
    c.channel,
    (
      SELECT count(DISTINCT b.host_account_id)::int
      FROM app.imessage_bindings b
      WHERE b.channel = c.channel AND b.linked_at < w.day_end AND (b.ended_at IS NULL OR b.ended_at >= w.day_start)
    ),
    (
      SELECT count(*)::int
      FROM app.imessage_receipts r
      WHERE r.channel = c.channel AND r.received_at >= w.day_start AND r.received_at < w.day_end
    ),
    (
      SELECT count(DISTINCT g.request_id)::int
      FROM app.requester_imessage_bindings g
      JOIN app.requests q ON q.id = g.request_id
      WHERE g.channel = c.channel AND NOT q.is_sample AND g.created_at >= w.day_start AND g.created_at < w.day_end
        AND NOT EXISTS (
          SELECT 1 FROM app.requester_imessage_bindings m WHERE m.moved_to_request_id = g.request_id AND m.channel = g.channel
        )
    ),
    (
      SELECT count(*)::int
      FROM app.bookings k
      JOIN app.requests q ON q.id = k.request_id
      WHERE k.replaces_booking_id IS NULL AND NOT q.is_sample AND k.confirmed_at >= w.day_start AND k.confirmed_at < w.day_end
        AND EXISTS (SELECT 1 FROM app.requester_imessage_bindings g WHERE g.request_id = k.request_id AND g.channel = c.channel)
    ),
    now()
  FROM channels c
  CROSS JOIN bounds w
  ON CONFLICT (day, channel) DO UPDATE
  SET active_hosts = excluded.active_hosts,
      inbound_messages = excluded.inbound_messages,
      guest_links = excluded.guest_links,
      guest_bookings = excluded.guest_bookings,
      recorded_at = excluded.recorded_at;
$function$;

ALTER TABLE "app"."channel_usage_days"
  ADD CONSTRAINT "channel_usage_days_channel_check" CHECK ((channel = ANY (ARRAY['imessage'::text, 'whatsapp'::text, 'telegram'::text, 'kakaotalk'::text, 'sms'::text])));

ALTER TABLE "app"."imessage_bindings"
  ADD CONSTRAINT "imessage_bindings_channel_check" CHECK ((channel = ANY (ARRAY['imessage'::text, 'whatsapp'::text, 'telegram'::text, 'kakaotalk'::text, 'sms'::text])));

ALTER TABLE "app"."imessage_links"
  ADD CONSTRAINT "imessage_links_channel_check" CHECK ((channel = ANY (ARRAY['imessage'::text, 'whatsapp'::text, 'telegram'::text, 'kakaotalk'::text, 'sms'::text])));

ALTER TABLE "app"."imessage_links"
  ADD CONSTRAINT "imessage_links_sms_consent_version_check" CHECK (((char_length(sms_consent_version) >= 1) AND (char_length(sms_consent_version) <= 40)));

ALTER TABLE "app"."imessage_links"
  ADD CONSTRAINT "imessage_links_sms_consent" CHECK ((((channel = 'sms'::text) AND (sms_consent_version IS NOT NULL) AND (sms_consent_at IS
    NOT NULL)) OR ((channel <> 'sms'::text) AND (sms_consent_version IS NULL) AND (sms_consent_at IS NULL))));

ALTER TABLE "app"."imessage_outbox"
  ADD CONSTRAINT "imessage_outbox_channel_check" CHECK ((channel = ANY (ARRAY['imessage'::text, 'whatsapp'::text, 'telegram'::text, 'kakaotalk'::text, 'sms'::text])));

ALTER TABLE "app"."imessage_outbox"
  ADD CONSTRAINT "imessage_outbox_delivery_failure_check" CHECK (((char_length(delivery_failure) >= 1) AND (char_length(delivery_failure) <= 200)));

ALTER TABLE "app"."imessage_outbox"
  ADD CONSTRAINT "imessage_outbox_delivery"
    CHECK ((((delivered_at IS NULL) AND (delivery_failure IS NULL)) OR ((channel = 'sms'::text) AND (state = ANY (ARRAY['accepted'::text, 'uncertain'::text])))));

ALTER TABLE "app"."imessage_outbox"
  ADD CONSTRAINT "imessage_outbox_sms_kinds"
    CHECK
    (((channel <> 'sms'::text) OR (kind <> ALL (ARRAY['fallback_code'::text, 'schedule_image'::text, 'contact_card'::text, 'signal'::text, 'template'::text, 'edit_markup'::text,
    'callback_answer'::text, 'nudge'::text, 'leave_room'::text]))));

ALTER TABLE "app"."imessage_receipts"
  ADD CONSTRAINT "imessage_receipts_channel_check" CHECK ((channel = ANY (ARRAY['imessage'::text, 'whatsapp'::text, 'telegram'::text, 'kakaotalk'::text, 'sms'::text])));

ALTER TABLE "app"."requester_imessage_bindings"
  ADD CONSTRAINT "requester_imessage_bindings_channel_check" CHECK ((channel = ANY (ARRAY['imessage'::text, 'whatsapp'::text, 'telegram'::text, 'sms'::text])));

CREATE INDEX sms_consents_ended_idx ON app.sms_consents USING btree (ended_at)
  WHERE (ended_at IS NOT NULL);

CREATE INDEX sms_consents_open_sender_idx ON app.sms_consents USING btree (sender_hash)
  WHERE (ended_at IS NULL);

CREATE TRIGGER imessage_bindings_close_sms_consent
  AFTER DELETE OR UPDATE OF state ON app.imessage_bindings
  FOR EACH ROW
  EXECUTE FUNCTION app.close_sms_consent('host');

CREATE TRIGGER requester_imessage_bindings_close_sms_consent
  AFTER DELETE OR UPDATE OF state ON app.requester_imessage_bindings
  FOR EACH ROW
  EXECUTE FUNCTION app.close_sms_consent('guest');

REVOKE ALL ON FUNCTION "app"."close_sms_consent"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "app"."close_sms_consent"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "app"."close_sms_consent"() TO "postgres";
