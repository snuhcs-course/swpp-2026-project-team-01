SET local check_function_bodies = off;

CREATE OR REPLACE FUNCTION app.check_request_group_host()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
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
$function$;

CREATE TRIGGER requests_group_host
  BEFORE INSERT OR UPDATE OF host_account_id, group_meeting_id ON app.requests
  FOR EACH ROW
  EXECUTE FUNCTION app.check_request_group_host();

REVOKE ALL ON FUNCTION "app"."check_request_group_host"() FROM PUBLIC;

REVOKE ALL ON FUNCTION "app"."check_request_group_host"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "app"."check_request_group_host"() TO "postgres";
