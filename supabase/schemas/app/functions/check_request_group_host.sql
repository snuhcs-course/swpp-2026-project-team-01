-- A group participant's request has a host exactly when its group meeting has
-- one (group-chat-scheduling design 12): a meeting with no host has
-- participations with no host, and a hosted meeting's participations are its
-- host's. requests_host_or_group lets only a group participant have no host;
-- this ties that to the meeting itself. A meeting's host never changes, and
-- the foreign key already holds the meeting row while the request is written.
CREATE FUNCTION "app"."check_request_group_host"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  meeting_host uuid;
BEGIN
  IF NEW.group_meeting_id IS NOT NULL THEN
    SELECT g.host_account_id INTO meeting_host FROM app.group_meetings g WHERE g.id = NEW.group_meeting_id;
    IF FOUND AND (meeting_host IS NULL) <> (NEW.host_account_id IS NULL) THEN
      RAISE EXCEPTION 'A group participant has a host exactly when its group meeting has one.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
