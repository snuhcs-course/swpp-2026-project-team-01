CREATE TRIGGER "imessage_bindings_close_sms_consent"
AFTER UPDATE OF "state" OR DELETE ON "app"."imessage_bindings"
FOR EACH ROW
EXECUTE FUNCTION "app"."close_sms_consent"('host');

CREATE TRIGGER "requester_imessage_bindings_close_sms_consent"
AFTER UPDATE OF "state" OR DELETE ON "app"."requester_imessage_bindings"
FOR EACH ROW
EXECUTE FUNCTION "app"."close_sms_consent"('guest');
