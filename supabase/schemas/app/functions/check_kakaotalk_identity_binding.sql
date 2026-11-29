-- A linked KakaoTalk identity names an active KakaoTalk binding
-- (group-chat-scheduling design 2): the composite foreign key makes it its
-- account's binding; this makes it a live KakaoTalk one when the identity is
-- written. The binding row is share-locked until the writer commits, so an
-- unlink that ends it waits, and its trigger then removes the identity.
CREATE FUNCTION "app"."check_kakaotalk_identity_binding"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.binding_id IS NOT NULL THEN
    PERFORM 1 FROM app.imessage_bindings
    WHERE id = NEW.binding_id AND channel = 'kakaotalk' AND state = 'active'
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'A linked KakaoTalk identity needs an active KakaoTalk binding.' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
