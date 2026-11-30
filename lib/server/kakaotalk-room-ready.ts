import type { Transaction } from "./database";
import { publishJob } from "./jobs";

// The job that, once a host can take requests, creates their waiting room
// meetings (group-chat-scheduling design 3a, "When members can answer"). Setup
// confirmation publishes it for a host who has a room start waiting for them;
// its handler is createRoomReadyHandler in kakaotalk-room-meetings.ts. This
// module holds only the publisher, so setup imports nothing of the room flow.
export const ROOM_READY_JOB = "kakaotalk_room_ready";

export async function publishRoomMeetingsReady(tx: Transaction, hostAccountId: string) {
  const [waiting] = await tx`
    select 1 from app.kakaotalk_room_meetings where host_account_id = ${hostAccountId} and group_meeting_id is null limit 1
  `;
  return waiting ? publishJob(tx, { kind: ROOM_READY_JOB, payload: { hostAccountId } }) : null;
}
