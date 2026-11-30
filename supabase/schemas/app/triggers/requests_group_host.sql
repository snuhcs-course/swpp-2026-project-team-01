CREATE TRIGGER "requests_group_host"
BEFORE INSERT OR UPDATE OF "host_account_id", "group_meeting_id" ON "app"."requests"
FOR EACH ROW
EXECUTE FUNCTION "app"."check_request_group_host"();
