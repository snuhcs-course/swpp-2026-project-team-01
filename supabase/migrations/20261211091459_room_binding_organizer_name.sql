-- A room binding keeps its organizer's sealed KakaoTalk name while it is live
-- or detached, for the room's lines that name who confirms (group-chat-scheduling
-- design 27); the name goes when the binding ends.
ALTER TABLE "app"."kakaotalk_room_meetings"
  DROP CONSTRAINT "kakaotalk_room_meetings_binding";

ALTER TABLE "app"."kakaotalk_room_meetings"
  ADD CONSTRAINT "kakaotalk_room_meetings_binding" CHECK (((group_meeting_id IS NULL) OR ((bound_at IS
    NOT NULL) AND (expires_at IS NULL) AND (organizer_hash IS NULL) AND ((ended_at IS NULL) OR (organizer_name_ciphertext IS NULL)) AND (claim_ciphertext IS NULL) AND
    (purpose IS NULL) AND (duration_minutes IS NULL) AND (range_start IS NULL) AND (range_end IS NULL) AND (participant_limit IS NULL))));
