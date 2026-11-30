SET local check_function_bodies = off;

CREATE TABLE "app"."unlinked_sender_texts" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "channel"         text                     NOT NULL,
  "link_code_shape" text                     NOT NULL,
  "outcome"         text                     NOT NULL,
  "text_ciphertext" text                     NOT NULL,
  "key_id"          text                     NOT NULL,
  "received_at"     timestamp with time zone NOT NULL DEFAULT now(),
  "expires_at"      timestamp with time zone NOT NULL DEFAULT (now() + '7 days'::interval),
  CONSTRAINT "unlinked_sender_texts_channel_check" CHECK ((channel = ANY (ARRAY['imessage'::text, 'whatsapp'::text, 'telegram'::text, 'kakaotalk'::text, 'sms'::text]))),
  CONSTRAINT "unlinked_sender_texts_key_id_check" CHECK ((key_id ~ '^[0-9a-f]{16}$'::text)),
  CONSTRAINT "unlinked_sender_texts_link_code_shape_check" CHECK ((link_code_shape = ANY (ARRAY['code'::text, 'unparsed'::text, 'prefix_only'::text, 'none'::text]))),
  CONSTRAINT "unlinked_sender_texts_outcome_check" CHECK ((outcome = ANY (ARRAY['unlinked_reply'::text, 'ignored'::text, 'link_refused'::text]))),
  CONSTRAINT "unlinked_sender_texts_pkey" PRIMARY KEY (id),
  CONSTRAINT "unlinked_sender_texts_text_ciphertext_check" CHECK (((char_length(text_ciphertext) >= 1) AND (char_length(text_ciphertext) <= 20000)))
);

ALTER TABLE "app"."unlinked_sender_texts"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION app.cleanup_imessage_records (
  row_limit integer
)
  RETURNS integer
  LANGUAGE plpgsql
  SET search_path TO ''
  AS $function$
DECLARE
  removed integer := 0;
  step integer;
BEGIN
  UPDATE app.imessage_links
  SET state = 'expired', ended_at = now(), code_ciphertext = NULL, phone_ciphertext = NULL,
      sender_ciphertext = NULL, space_ciphertext = NULL, fallback_code_hash = NULL
  WHERE (state = 'pending' AND expires_at <= now()) OR (state = 'received' AND confirm_by <= now());

  UPDATE app.requester_imessage_bindings
  SET state = 'ended', ended_at = now(), sender_ciphertext = NULL, space_ciphertext = NULL
  WHERE state = 'active' AND created_at <= now() - interval '30 days';

  DELETE FROM app.imessage_outbox
  WHERE id IN (
    SELECT id FROM app.imessage_outbox WHERE created_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.imessage_receipts
  WHERE id IN (
    SELECT id FROM app.imessage_receipts WHERE received_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.imessage_bindings
  WHERE id IN (
    SELECT id FROM app.imessage_bindings WHERE state = 'unlinked' AND ended_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.requester_imessage_bindings
  WHERE id IN (
    SELECT id FROM app.requester_imessage_bindings WHERE state <> 'active' AND ended_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.imessage_links
  WHERE id IN (
    SELECT id FROM app.imessage_links WHERE ended_at < now() - interval '30 days' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.sms_consents
  WHERE id IN (
    SELECT id FROM app.sms_consents WHERE ended_at < now() - interval '4 years' LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  DELETE FROM app.unlinked_sender_texts
  WHERE id IN (
    SELECT id FROM app.unlinked_sender_texts WHERE expires_at <= now() LIMIT row_limit
  );
  GET DIAGNOSTICS step = ROW_COUNT;
  removed := removed + step;

  RETURN removed;
END;
$function$;

CREATE INDEX unlinked_sender_texts_expires_idx ON app.unlinked_sender_texts USING btree (expires_at);
