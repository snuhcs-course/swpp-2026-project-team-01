-- Closes the SMS consent record of a binding that ends (sms-channel design 4,
-- D15), whatever ended it: an unlink, an opt-out, the guest binding's request
-- being booked, withdrawn or 30 days old, a move to a revised request, or the
-- deletion of the binding with its account or request. Code that knows a more
-- precise reason (opted_out, replaced, failed) closes the record first, in the
-- same transaction, and this leaves it as written. Otherwise the reason follows
-- the binding: unlinked stays unlinked, moved is replaced, and an ended or
-- deleted binding is ended. TG_ARGV[0] is the record's role, host or guest.
CREATE FUNCTION "app"."close_sms_consent"()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.channel = 'sms' THEN
      UPDATE app.sms_consents
      SET ended_at = now(), ended_reason = 'ended'
      WHERE role = TG_ARGV[0] AND binding_id = OLD.id AND ended_at IS NULL;
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.channel = 'sms' AND OLD.state = 'active' AND NEW.state <> 'active' THEN
    UPDATE app.sms_consents
    SET ended_at = now(),
        ended_reason = CASE NEW.state WHEN 'unlinked' THEN 'unlinked' WHEN 'moved' THEN 'replaced' ELSE 'ended' END
    WHERE role = TG_ARGV[0] AND binding_id = NEW.id AND ended_at IS NULL;
  END IF;
  RETURN NEW;
END;
$$;
