import { ROOM_LINES } from "./channel-texts";
import type { Queryable, Transaction } from "./database";
import { closeGroup, doneCount, groupUrl, openGroupToken, readGroup } from "./group-meetings";
import { type JobHandler, publishJob } from "./jobs";
import { postRoomLine, ROOM_LINE_KEY, type RoomPostKeys, roomBindingOf } from "./kakaotalk-room-posts";
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import { appOriginsFromEnvironment } from "./same-origin";
import { tokenKeyFromEnvironment } from "./token-encryption";

// The room's progress lines (group-chat-scheduling D16, design 4, task 4.1).
// When members of a bound meeting finish, the room gets one short line with
// the done count against the set number and the link, naming no one, at most
// once every 30 minutes: the first finish after a line schedules the next one
// 30 minutes later, and every finish until then shares it, so a burst of
// finishes gives one line with the count it reached. When the done count
// reaches the number with painted answers among them, the meeting closes at
// once, as the organizer's 'Thyme 마감' would, and the close posts the options
// (design 28): painted answers take no seat, so the Google answers alone
// never reached it.

export const ROOM_PROGRESS_JOB = "kakaotalk_room_progress";
export const PROGRESS_INTERVAL_MINUTES = 30;

// The done-count lines a binding has had, posted or not: the next line's number.
async function linesSoFar(q: Queryable, bindingId: string) {
  // The room's own lines, by its recipient hash.
  const [row] = await q<{ count: number }[]>`
    select count(*)::int as count from app.imessage_outbox
    where recipient_hash = (
        select g.room_hash from app.kakaotalk_room_meetings r join app.kakaotalk_groups g on g.id = r.group_id where r.id = ${bindingId}
      )
      and kind = 'notice' and dedupe_key like ${`${ROOM_LINE_KEY}${bindingId}:done:%`}
  `;
  return row?.count ?? 0;
}

// Called in the transaction where a member of a meeting becomes done, with the
// meeting locked. Once the done count reaches the number the meeting closes,
// as the last seated answer closes it, whatever its room: "closed". Otherwise
// a meeting with a live room schedules its next done-count line. now is the
// clock that line is scheduled by.
export async function roomMemberFinished(tx: Transaction, groupMeetingId: string, now: () => number = Date.now) {
  const [group] = await tx<{ state: string; participant_limit: number }[]>`
    select state, participant_limit from app.group_meetings where id = ${groupMeetingId}
  `;
  if (group?.state !== "collecting") return null;
  // Everyone answered: the meeting closes, and the close posts the options.
  // Outside room meetings every done member is seated, and the caller closed it.
  if ((await doneCount(tx, groupMeetingId)) >= group.participant_limit) return (await closeGroup(tx, groupMeetingId)) ? "closed" : null;
  if (!roomMeetingsEnabled()) return null;
  const binding = await roomBindingOf(tx, groupMeetingId);
  if (!binding || binding.detached) return null;
  const sequence = await linesSoFar(tx, binding.id);
  await publishJob(tx, {
    dedupeKey: `progress:${binding.id}:${sequence}`,
    kind: ROOM_PROGRESS_JOB,
    payload: { bindingId: binding.id, groupMeetingId, line: "done", sequence },
    runAfter: new Date(now() + PROGRESS_INTERVAL_MINUTES * 60_000),
  });
  return "scheduled";
}

export type RoomProgressDependencies = RoomPostKeys & { readonly origin: string };

function progressDependenciesFromEnvironment(): RoomProgressDependencies {
  const tokenKey = tokenKeyFromEnvironment();
  return { origin: appOriginsFromEnvironment().appOrigin, tokenKey, tokenKeys: [tokenKey] };
}

// kakaotalk_room_progress: posts the done-count line its finish scheduled, if
// the room is still bound and the meeting still collects. A done-count line that is not
// posted is still recorded, suppressed, so the next finish schedules the next.
export function createRoomProgressHandler(load: () => RoomProgressDependencies = progressDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const { bindingId, groupMeetingId, line, sequence } = job.payload as Record<string, unknown>;
    if (typeof bindingId !== "string" || typeof groupMeetingId !== "string") return { posted: false };
    const deps = load();
    const binding = await roomBindingOf(tx, groupMeetingId);
    const group = await readGroup(tx, groupMeetingId);
    const live = binding?.id === bindingId && !binding.detached && group?.state === "collecting";
    // An "everyone" line queued before design 28 posts nothing; it closes the
    // meeting instead, as a finish now does, if it still collects with the done
    // count at the number. The meeting is locked first, as every finish locks it.
    if (line === "everyone") {
      const locked = await readGroup(tx, groupMeetingId, { lock: true });
      const full = locked?.state === "collecting" && (await doneCount(tx, locked.id)) >= locked.participant_limit;
      return { closed: full ? await closeGroup(tx, groupMeetingId) : false, posted: false };
    }
    if (typeof sequence !== "number" || !group) return { posted: false };
    const [room] = await tx<{ group_id: string }[]>`select group_id from app.kakaotalk_room_meetings where id = ${bindingId}`;
    if (!room) return { posted: false };
    const done = await doneCount(tx, group.id);
    const text = ROOM_LINES.doneCount(done, group.participant_limit, groupUrl(deps.origin, openGroupToken(deps.tokenKeys, group)));
    // Everyone done is the other line's to tell.
    const post = live && done > 0 && done < group.participant_limit;
    return { posted: await postRoomLine(tx, deps, room.group_id, `${bindingId}:done:${sequence}`, text, post ? {} : { suppressedAs: "not_bound" }) && post };
  };
}
