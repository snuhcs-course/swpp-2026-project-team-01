-- The KakaoTalk relay's health (host-kakaotalk-channel design 7, D7), run every
-- minute by pg_cron and by the relay routes before a claim: returns why the relay
-- is down ('silent' after five minutes with no heartbeat, 'listener_disabled' or
-- 'accessibility_disabled' from the last heartbeat), or null when it is up. A
-- relay that never reported is 'silent' and nothing is recorded. Going down
-- records down_since, the cause and an alert; staying down records another alert
-- once the last one is an hour old. Each alert also publishes one ops_alert job
-- (#702), deduped by the alert's time, whose handler posts the cause to the
-- team's Slack channel, as does each message given up past its retry window;
-- the jobs are produced for production where the worker is configured in
-- Vault, as publish_request_expiry decides. The operator snapshot
-- lists the down state.
-- It also ends every relay lease past its expiry first: such a message may have
-- gone out, so it becomes uncertain and is never sent again (design 5), even
-- while the relay makes no further call, and every message whose retry window
-- passed (design 10 of host-kakaotalk-mac-relay).
CREATE FUNCTION "app"."check_kakaotalk_relay"()
RETURNS text
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  beat app.kakaotalk_relay_heartbeats%ROWTYPE;
  cause text;
  environment text;
BEGIN
  UPDATE app.imessage_outbox
  SET state = 'uncertain', failure_category = 'lease_expired', lease_token_hash = NULL, lease_expires_at = NULL,
      recipient_ciphertext = NULL, text_ciphertext = NULL, completed_at = now(), updated_at = now()
  WHERE channel = 'kakaotalk' AND state = 'dispatching' AND lease_expires_at <= now();

  -- A message the relay could not start, past its 24-hour retry window
  -- (KAKAOTALK_RETRY_HOURS; host-kakaotalk-mac-relay design 10), ends and loses
  -- its sealed values even while no claim runs. A leave is left to the next
  -- claim, which also tells the room's host.
  -- Each one given up this way publishes one ops_alert job (#702) by its ID.
  environment := CASE
    WHEN EXISTS (
      SELECT 1 FROM vault.decrypted_secrets WHERE name = 'worker_url' AND coalesce(decrypted_secret, '') <> ''
    ) THEN 'production'
    ELSE 'local'
  END;
  WITH given_up AS (
    UPDATE app.imessage_outbox
    SET state = 'failed', failure_category = 'retry_expired', recipient_ciphertext = NULL, text_ciphertext = NULL,
        completed_at = now(), updated_at = now()
    WHERE channel = 'kakaotalk' AND state = 'queued' AND kind NOT IN ('nudge', 'leave_room')
      AND failure_category = 'not_started' AND created_at <= now() - interval '24 hours'
    RETURNING id
  )
  INSERT INTO app.jobs (kind, payload, dedupe_key, producer_environment, max_attempts)
  SELECT 'ops_alert', jsonb_build_object('event', 'kakaotalk_given_up', 'id', id), 'kakaotalk_given_up:' || id, environment, 3
  FROM given_up
  ON CONFLICT (kind, dedupe_key) DO NOTHING;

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
    INSERT INTO app.jobs (kind, payload, dedupe_key, producer_environment, max_attempts)
    VALUES (
      'ops_alert',
      jsonb_build_object('event', 'kakaotalk_relay_down', 'cause', cause),
      'kakaotalk_relay_down:' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      environment,
      3
    )
    ON CONFLICT (kind, dedupe_key) DO NOTHING;
    RAISE WARNING 'kakaotalk relay down: %', cause;
  ELSIF beat.down_cause IS DISTINCT FROM cause THEN
    UPDATE app.kakaotalk_relay_heartbeats SET down_cause = cause WHERE relay = 'relay';
  END IF;

  RETURN cause;
END;
$$;
