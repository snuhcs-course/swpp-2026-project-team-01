-- A room start's claim link is spent once (group-chat-scheduling design 3a,
-- D14): after the claim, its claiming account, claim time and token hash never
-- change, so a second claim, however it is written, makes no one else the host.
CREATE FUNCTION "app"."keep_spent_claim"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.claimed_at IS NOT NULL AND (
    NEW.claimed_at IS DISTINCT FROM OLD.claimed_at
    OR NEW.host_account_id IS DISTINCT FROM OLD.host_account_id
    OR NEW.claim_hash IS DISTINCT FROM OLD.claim_hash
  ) THEN
    RAISE EXCEPTION 'The claim link was already used.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
