CREATE TRIGGER "kakaotalk_identities_active_binding"
BEFORE INSERT OR UPDATE OF "binding_id", "host_account_id" ON "app"."kakaotalk_identities"
FOR EACH ROW
EXECUTE FUNCTION "app"."check_kakaotalk_identity_binding"();
