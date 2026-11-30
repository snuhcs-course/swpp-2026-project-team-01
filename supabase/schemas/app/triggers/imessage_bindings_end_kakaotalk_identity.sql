CREATE TRIGGER "imessage_bindings_end_kakaotalk_identity"
AFTER UPDATE OF "state" ON "app"."imessage_bindings"
FOR EACH ROW
WHEN (NEW."state" <> 'active')
EXECUTE FUNCTION "app"."end_kakaotalk_linked_identity"();
