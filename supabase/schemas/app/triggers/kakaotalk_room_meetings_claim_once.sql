CREATE TRIGGER "kakaotalk_room_meetings_claim_once"
BEFORE UPDATE OF "claimed_at", "host_account_id", "claim_hash" ON "app"."kakaotalk_room_meetings"
FOR EACH ROW
EXECUTE FUNCTION "app"."keep_spent_claim"();
