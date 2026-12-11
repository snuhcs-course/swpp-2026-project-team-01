-- A guest can link KakaoTalk from the host's shared page (guest-kakaotalk-start):
-- a request's binding may now be a KakaoTalk 1:1 chat.
ALTER TABLE "app"."requester_imessage_bindings" DROP CONSTRAINT "requester_imessage_bindings_channel_check";

ALTER TABLE "app"."requester_imessage_bindings"
  ADD CONSTRAINT "requester_imessage_bindings_channel_check" CHECK ((channel = ANY (ARRAY['imessage'::text, 'whatsapp'::text, 'sms'::text, 'kakaotalk'::text])));
