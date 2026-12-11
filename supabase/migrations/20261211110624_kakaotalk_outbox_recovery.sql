SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION app.check_kakaotalk_relay()
  RETURNS text
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  beat app.kakaotalk_relay_heartbeats%ROWTYPE;
  cause text;
BEGIN
  UPDATE app.imessage_outbox
  SET state = 'uncertain', failure_category = 'lease_expired', lease_token_hash = NULL, lease_expires_at = NULL,
      recipient_ciphertext = NULL, text_ciphertext = NULL, completed_at = now(), updated_at = now()
  WHERE channel = 'kakaotalk' AND state = 'dispatching' AND lease_expires_at <= now();

  -- A message the relay could not start, past its 24-hour retry window
  -- (KAKAOTALK_RETRY_HOURS; host-kakaotalk-mac-relay design 10), ends and loses
  -- its sealed values even while no claim runs. A leave is left to the next
  -- claim, which also tells the room's host.
  UPDATE app.imessage_outbox
  SET state = 'failed', failure_category = 'retry_expired', recipient_ciphertext = NULL, text_ciphertext = NULL,
      completed_at = now(), updated_at = now()
  WHERE channel = 'kakaotalk' AND state = 'queued' AND kind NOT IN ('nudge', 'leave_room')
    AND failure_category = 'not_started' AND created_at <= now() - interval '24 hours';

  SELECT * INTO beat FROM app.kakaotalk_relay_heartbeats WHERE relay = 'relay' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'silent';
  END IF;

  cause := CASE
    WHEN beat.received_at <= now() - interval '5 minutes' THEN 'silent'
    WHEN NOT beat.listener_enabled THEN 'listener_disabled'
    WHEN NOT beat.accessibility_enabled THEN 'accessibility_disabled'
  END;

  IF cause IS NULL THEN
    RETURN NULL;
  END IF;

  IF beat.down_since IS NULL OR beat.down_alerted_at IS NULL OR beat.down_alerted_at <= now() - interval '1 hour' THEN
    UPDATE app.kakaotalk_relay_heartbeats
    SET down_since = coalesce(down_since, now()), down_cause = cause, down_alerted_at = now(), down_alerts = down_alerts + 1
    WHERE relay = 'relay';
    RAISE WARNING 'kakaotalk relay down: %', cause;
  ELSIF beat.down_cause IS DISTINCT FROM cause THEN
    UPDATE app.kakaotalk_relay_heartbeats SET down_cause = cause WHERE relay = 'relay';
  END IF;

  RETURN cause;
END;
$function$;

CREATE OR REPLACE FUNCTION app.operator_diagnostics_snapshot (
  sample_limit integer
)
  RETURNS jsonb
  LANGUAGE plpgsql
  STABLE
  SET search_path TO ''
  AS $function$
DECLARE
  n integer;
BEGIN
  IF sample_limit IS NULL OR sample_limit NOT BETWEEN 1 AND 20 THEN
    RAISE EXCEPTION 'sample limit must be between 1 and 20' USING ERRCODE = '22023';
  END IF;

  n := sample_limit;

  RETURN jsonb_build_object(
    'version', 1,
    'observedAt', now(),
    'categories', jsonb_build_array(
      app.diagnostics_category('jobs_exhausted',
        $s$SELECT id::text AS id, updated_at AS at FROM app.jobs WHERE state = 'exhausted'$s$, n),
      app.diagnostics_category('jobs_lease_expired',
        $s$SELECT id::text AS id, lease_expires_at AS at FROM app.jobs WHERE state = 'running' AND lease_expires_at <= now()$s$, n),
      app.diagnostics_category('jobs_overdue',
        $s$SELECT id::text AS id, run_after AS at FROM app.jobs WHERE state = 'pending' AND run_after < now() - interval '5 minutes'$s$, n),
      app.diagnostics_category('bookings_uncertain',
        $s$SELECT id::text AS id, dispatched_at AS at FROM app.bookings WHERE state = 'dispatching'$s$, n),
      app.diagnostics_category('bookings_reserved_stale',
        $s$SELECT id::text AS id, created_at AS at FROM app.bookings WHERE state = 'reserved' AND created_at < now() - interval '15 minutes'$s$, n),
      app.diagnostics_category('email_deliveries_uncertain',
        $s$SELECT id::text AS id, completed_at AS at FROM app.email_deliveries WHERE state = 'uncertain'$s$, n),
      app.diagnostics_category('email_replies_uncertain',
        $s$SELECT id::text AS id, completed_at AS at FROM app.email_replies WHERE state = 'uncertain'$s$, n),
      app.diagnostics_category('imessage_uncertain',
        $s$SELECT id::text AS id, completed_at AS at FROM app.imessage_outbox WHERE state IN ('uncertain', 'failed')$s$, n),
      app.diagnostics_category('sessions_failed',
        $s$SELECT session_id_hash AS id, updated_at AS at FROM app.agent_sessions WHERE state = 'failed'$s$, n),
      app.diagnostics_category('inputs_unanswered',
        $s$SELECT id::text AS id, accepted_at AS at FROM app.conversation_inputs WHERE state <> 'completed' AND accepted_at < now() - interval '10 minutes'$s$, n),
      -- The KakaoTalk relay's down alert (host-kakaotalk-channel design 7): its cause since it went down.
      app.diagnostics_category('kakaotalk_relay_down',
        $s$SELECT down_cause AS id, down_since AS at FROM app.kakaotalk_relay_heartbeats WHERE down_since IS NOT NULL$s$, n),
      -- A KakaoTalk message the Mac relay found in another room (host-kakaotalk-mac-relay design 5).
      app.diagnostics_category('kakaotalk_wrong_room',
        $s$SELECT id::text AS id, completed_at AS at FROM app.imessage_outbox WHERE failure_category = 'relay_wrong_room'$s$, n),
      -- A KakaoTalk message the relay could not start past its short requeues, still in the long
      -- retry (host-kakaotalk-mac-relay design 10; claim_attempts above KAKAOTALK_REQUEUES, 3).
      app.diagnostics_category('kakaotalk_retrying',
        $s$SELECT id::text AS id, created_at AS at FROM app.imessage_outbox
           WHERE channel = 'kakaotalk' AND state = 'queued' AND kind <> 'nudge'
             AND failure_category = 'not_started' AND claim_attempts > 3$s$, n),
      -- A KakaoTalk chat whose last three messages handed out (claimed at least once; nudges aside) all ended without
      -- landing, the latest within a day (design 10; KAKAOTALK_FAILING_STREAK): its latest row.
      app.diagnostics_category('kakaotalk_chat_failing',
        $s$SELECT l.id::text AS id, l.completed_at AS at FROM (
             SELECT DISTINCT ON (recipient_hash) id, recipient_hash, completed_at FROM app.imessage_outbox
             WHERE channel = 'kakaotalk' AND kind <> 'nudge' AND state IN ('accepted', 'failed', 'uncertain')
               AND claim_attempts > 0 AND completed_at > now() - interval '1 day'
             ORDER BY recipient_hash, completed_at DESC, id DESC
           ) l
           WHERE (
             SELECT count(*) FROM (
               SELECT r.state FROM app.imessage_outbox r
               WHERE r.channel = 'kakaotalk' AND r.kind <> 'nudge' AND r.recipient_hash = l.recipient_hash
                 AND r.state IN ('accepted', 'failed', 'uncertain') AND r.claim_attempts > 0
               ORDER BY r.completed_at DESC, r.id DESC
               LIMIT 3
             ) last_three
             WHERE last_three.state <> 'accepted'
           ) = 3$s$, n),
      -- The SMS gateway phone silent past the default staleness threshold (sms-channel D16):
      -- SMS is not offered and its sends wait until a heartbeat arrives.
      app.diagnostics_category('sms_gateway_stale',
        $s$SELECT gateway AS id, last_seen_at AS at FROM app.sms_gateway_health WHERE last_seen_at < now() - interval '30 minutes'$s$, n)
    ),
    'notMeasured', jsonb_build_array(
      'authorization_denials: see diagnostics rejections (best effort, application commands only)',
      'stale_actions: see diagnostics rejections (best effort, application commands only)',
      'provider_readiness',
      'recipient_delivery'
    )
  );
END;
$function$;
