import { randomBytes } from "node:crypto";
import type { Database } from "../../../lib/server/database";

// A group meeting bound to a KakaoTalk room, as the room's start makes it
// (group-chat-scheduling design 1): a kakaotalk_groups row and the binding row
// of kakaotalk_room_meetings that names the meeting. Nothing outside tests
// creates one yet (tasks 2.4 and 3.2), so the suites insert it directly.
export async function bindRoom(db: Database, groupMeetingId: string, options: { readonly detached?: boolean; readonly ended?: boolean } = {}) {
  const [room] = await db<{ id: string }[]>`
    insert into app.kakaotalk_groups (room_hash, room_ciphertext, sealed_key_id, member_count, member_count_at, open_chat)
    values (${randomBytes(32).toString("hex")}, 'sealed-room-id', 'test-key', 6, now(), false)
    returning id
  `;
  await db`
    insert into app.kakaotalk_room_meetings (group_id, group_meeting_id, bound_at, detached_at, ended_at)
    values (${room!.id}, ${groupMeetingId}, now(), ${options.detached ? new Date() : null}, ${options.ended ? new Date() : null})
  `;
  await db`update app.group_meetings set organizer_hash = ${randomBytes(32).toString("hex")} where id = ${groupMeetingId}`;
  return room!.id;
}
