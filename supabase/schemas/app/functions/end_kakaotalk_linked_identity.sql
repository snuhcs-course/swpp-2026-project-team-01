-- A linked KakaoTalk identity ends with its binding (group-chat-scheduling
-- design 2): every write that ends a binding (unlinking, stop, a new link that
-- replaces it, a blocked bot) removes the identity it gave, without each path
-- naming it. Deleting the binding removes it by the foreign key.
CREATE FUNCTION "app"."end_kakaotalk_linked_identity"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  DELETE FROM app.kakaotalk_identities WHERE binding_id = NEW.id;
  RETURN NULL;
END;
$$;
