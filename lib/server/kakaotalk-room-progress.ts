import { ROOM_LINES } from "./channel-texts";
import type { Queryable, Transaction } from "./database";
import { doneCount, groupUrl, openGroupToken, readGroup, seatedCount } from "./group-meetings";
import { type JobHandler, publishJob } from "./jobs";
import { postRoomLine, ROOM_LINE_KEY, type RoomPostKeys, roomBindingOf, roomOrganizerName } from "./kakaotalk-room-posts";
import { roomMeetingsEnabled } from "./kakaotalk-room-switch";
import { appOriginsFromEnvironment } from "./same-origin";
import { tokenKeyFromEnvironment } from "./token-encryption";

// The room's progress lines (group-chat-scheduling D16, design 4, task 4.1).
// When members of a bound meeting finish, the room gets one short line with
// the done count against the set number and the link, naming no one, at most
// once every 30 minutes: the first finish after a line schedules the next one
// 30 minutes later, and every finish until then shares it, so a burst of
// finishes gives one line with the count it reached. When the done count
// reaches the number with painted answers among them, which never close a
// meeting on their own, the room is told at once that everyone has answered,
// and the organizer or the host closes it.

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
// meeting locked; nothing for a meeting with no live room. now is the clock
// the next line is scheduled by.
export async function roomMemberFinished(tx: Transaction, groupMeetingId: string, now: () => number = Date.now) {
  if (!roomMeetingsEnabled()) return null;
  const binding = await roomBindingOf(tx, groupMeetingId);
  if (!binding || binding.detached) return null;
  const [group] = await tx<{ state: string; participant_limit: number }[]>`
    select state, participant_limit from app.group_meetings where id = ${groupMeetingId}
  `;
  if (group?.state !== "collecting") return null;
  const done = await doneCount(tx, groupMeetingId);
  if (done >= group.participant_limit && (await seatedCount(tx, groupMeetingId)) < group.participant_limit) {
    await publishJob(tx, { dedupeKey: `everyone:${binding.id}`, kind: ROOM_PROGRESS_JOB, payload: { bindingId: binding.id, groupMeetingId, line: "everyone" } });
    return "everyone";
  }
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

// kakaotalk_room_progress: posts the line its finish scheduled, if the room is
// still bound and the meeting still collects. A done-count line that is not
// posted is still recorded, suppressed, so the next finish schedules the next.
export function createRoomProgressHandler(load: () => RoomProgressDependencies = progressDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const { bindingId, groupMeetingId, line, sequence } = job.payload as Record<string, unknown>;
    if (typeof bindingId !== "string" || typeof groupMeetingId !== "string") return { posted: false };
    const deps = load();
    const binding = await roomBindingOf(tx, groupMeetingId);
    const group = await readGroup(tx, groupMeetingId);
    const live = binding?.id === bindingId && !binding.detached && group?.state === "collecting";
    if (line === "everyone") {
      return { posted: live && group ? await postRoomLine(tx, deps, binding!.group_id, `${bindingId}:everyone`, ROOM_LINES.everyoneAnswered(await roomOrganizerName(tx, deps, bindingId))) : false };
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
