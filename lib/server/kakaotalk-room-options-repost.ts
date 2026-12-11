import type { Queryable } from "./database";
import { postRoomOptions, readOptions } from "./group-close";
import { readGroup } from "./group-meetings";
import { OPTIONS_SHOWN } from "./group-options";
import type { JobHandler } from "./jobs";
import { ROOM_CHOICE_JOB } from "./kakaotalk-room-meetings";
import { lockRoom, ROOM_LINE_KEY, type RoomPostKeys, roomBindingOf } from "./kakaotalk-room-posts";
import { tokenKeyFromEnvironment } from "./token-encryption";

// The operator's repost of a room meeting's options (group-chat-scheduling
// design 29): when the relay could not deliver the options line, a final
// failure clears its sealed text and its dedupe key blocks a second post, so
// the organizer never sees the numbers to confirm. `fmat-admin kakaotalk
// repost-options` queues this job; the worker, which holds the token key,
// builds the line again from live data and posts it under a key of its own.
// It posts only to a binding that is live (not ended, not detached) whose
// meeting is closed with stored options, with no confirmation or cancel of the
// organizer in flight, and whose latest options line failed with none
// delivered or on its way since: never for a meeting still collecting, being
// booked, booked or cancelled.

export const ROOM_OPTIONS_REPOST_JOB = "kakaotalk_room_options_repost";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function repostKeysFromEnvironment(): RoomPostKeys {
  const tokenKey = tokenKeyFromEnvironment();
  return { tokenKey, tokenKeys: [tokenKey] };
}

// The binding's latest failed options line (an original or a repost), when no
// options line was accepted or may have arrived after it and none is still on
// its way; else null. fmat-admin's check (room-options-admin.ts) asks the same.
export async function failedOptionsLine(q: Queryable, bindingId: string) {
  const lines = () => q`
    recipient_hash = (
        select g.room_hash from app.kakaotalk_room_meetings r join app.kakaotalk_groups g on g.id = r.group_id where r.id = ${bindingId}
      )
      and kind = 'notice' and dedupe_key like ${`${ROOM_LINE_KEY}${bindingId}:options:%`}
  `;
  const [failed] = await q<{ id: string; created_at: Date }[]>`
    select id, created_at from app.imessage_outbox where ${lines()} and state = 'failed' order by created_at desc, id desc limit 1
  `;
  if (!failed) return null;
  const [since] = await q`
    select 1 from app.imessage_outbox where ${lines()}
      and (state in ('waiting', 'queued', 'dispatching') or (state in ('accepted', 'uncertain') and created_at > ${failed.created_at}))
    limit 1
  `;
  return since ? null : failed.id;
}

// Whether the organizer's confirmation or cancel is still to run or running.
async function choiceInFlight(q: Queryable, groupMeetingId: string) {
  const [row] = await q`
    select 1 from app.jobs where kind = ${ROOM_CHOICE_JOB} and state in ('pending', 'running') and payload ->> 'groupMeetingId' = ${groupMeetingId} limit 1
  `;
  return row !== undefined;
}

export function createRoomOptionsRepostHandler(load: () => RoomPostKeys = repostKeysFromEnvironment): JobHandler {
  return async (tx, job) => {
    const bindingId = typeof job.payload.bindingId === "string" && UUID.test(job.payload.bindingId) ? job.payload.bindingId.toLowerCase() : null;
    if (!bindingId) return { posted: false };
    const [seen] = await tx<{ group_id: string; group_meeting_id: string | null }[]>`
      select group_id, group_meeting_id from app.kakaotalk_room_meetings where id = ${bindingId}
    `;
    if (!seen?.group_meeting_id) return { posted: false };
    // The room's group row, then its binding, then the meeting: the order the
    // room's commands lock them in (kakaotalk-room-posts.ts).
    if (!(await lockRoom(tx, seen.group_id))) return { posted: false };
    const binding = await roomBindingOf(tx, seen.group_meeting_id, { lock: true });
    if (!binding || binding.id !== bindingId || binding.detached) return { posted: false };
    const group = await readGroup(tx, seen.group_meeting_id, { lock: true });
    if (group?.state !== "closed") return { posted: false };
    if (await choiceInFlight(tx, group.id)) return { posted: false };
    if (!(await failedOptionsLine(tx, bindingId))) return { posted: false };
    const stored = await readOptions(tx, group.id);
    if (stored.length === 0) return { posted: false };
    // Every option the room was shown so far, from 1: the organizer may confirm
    // any of them (notice_shown counts the options shown, more included).
    const to = Math.min(group.notice_shown > 0 ? group.notice_shown : OPTIONS_SHOWN, stored.length);
    const posted = await postRoomOptions(tx, load(), group, 1, to, { key: `${bindingId}:options:1-${to}:repost:${job.id}` });
    return { posted, shown: to };
  };
}
