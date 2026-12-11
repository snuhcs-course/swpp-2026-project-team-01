-- The email channel's retention (requester-email-channel design 9, D4), run
-- every 15 minutes by pg_cron: it voids expired pending link codes (clearing
-- their sealed copy), and deletes receipts and replies older than 30 days,
-- whatever their state, and the bindings and links of requests created more than
-- 30 days ago, at most row_limit rows of each per run. It also deletes an email
-- meeting (host-email-cc design 6) 30 days after it stopped, expired or was
-- cancelled, or 30 days after its booked event ended, with its people (and
-- their sealed addresses), offers, agreements, inputs and replies by cascade;
-- its discussion, sessions and inputs go through app.delete_discussion_records. Returns the number of rows deleted.
CREATE FUNCTION "app"."cleanup_email_records"("row_limit" integer)
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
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
$$;
