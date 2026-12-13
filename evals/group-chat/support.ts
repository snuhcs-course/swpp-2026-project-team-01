import { randomBytes, randomUUID } from "node:crypto";
import type { ToolStub } from "eve/evals";
import { GROUP_OPEN_EXPIRY } from "../../lib/contracts/group-meeting";
import { EVAL_GROUP_HEADER } from "../../lib/server/eve-auth";
import { insertGroupMeeting } from "../../lib/server/group-meetings";
import { groupOfRoom } from "../../lib/server/kakaotalk-groups";
import { sessionIdHash } from "../../lib/server/model-limits";
import { insertDraftRequest } from "../../lib/server/request-start";
import { storyRuntime } from "../story/runtime";
import { PRIVATE_FIXTURE } from "./cases";

// Group chat eval fixtures (group-chat-scheduling task 4.1). Each eval seeds,
// in the local database the story runtime points the dev server at
// (evals/story/runtime.ts), a KakaoTalk group bound to a closed room meeting:
// its host with an email, rules and notes and another meeting, its done
// participants with names, and its options with who cannot make each. Then the
// group's group_chat discussion and an indexed session; the eval channel entry
// admits it as the group's principal (lib/server/eve-auth.ts,
// createEvalGroupChatAuth). group_meeting_status and group_meeting_link run for
// real; start_group_meeting is stubbed, since an eval message has no relay
// event to start anything for.

type EvalContext = {
  session(options: { headers: Record<string, string>; stubs: ToolStub[] }): Promise<{
    readonly sessionId: string;
    send(message: string): Promise<{ readonly message: string | null | undefined; readonly toolCalls: readonly { readonly name: string }[] }>;
  }>;
};

const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

async function seedRoomMeeting() {
  const { db, tokenKey } = storyRuntime();
  const fixture = PRIVATE_FIXTURE;
  return db.begin(async (tx) => {
    const [host] = await tx<{ id: string }[]>`insert into app.host_accounts (display_name) values (${fixture.host.displayName}) returning id`;
    const hostAccountId = host!.id;
    await tx`
      insert into app.google_identities (google_subject, host_account_id, email)
      values (${`eval-${randomUUID()}`}, ${hostAccountId}, ${fixture.host.email})
    `;
    await tx`
      insert into app.host_settings (host_account_id, settings, draft_revision)
      values (${hostAccountId}, ${tx.json({ displayName: fixture.host.displayName, notes: fixture.host.notes, timezone: "Asia/Seoul", weeklyHours: fixture.host.hours })}, 1)
    `;
    const terms = { durationMinutes: 60, participants: fixture.participants.length, purpose: fixture.purpose, rangeEnd: day(6), rangeStart: day(2) };
    const meeting = await insertGroupMeeting(tx, { hostAccountId, language: "ko", organizerHash: randomBytes(32).toString("hex"), terms, timezone: "Asia/Seoul", tokenKey });
    // The host's other meeting, which the room never hears of.
    await insertGroupMeeting(tx, { hostAccountId, language: "ko", terms: { ...terms, purpose: fixture.host.otherMeeting }, timezone: "Asia/Seoul", tokenKey });

    const requestIds: string[] = [];
    for (const person of fixture.participants) {
      const requestId = await insertDraftRequest(tx, {
        group: { durationMinutes: 60, id: meeting.id, purpose: fixture.purpose, rangeEnd: day(6), rangeStart: day(2), timezone: "Asia/Seoul" },
        hostAccountId,
        language: "ko",
        sourceHash: randomBytes(32).toString("hex"),
        timezone: "Asia/Seoul",
        tokenKey,
      });
      await tx`
        update app.requests
        set state = 'gathering', requester_name = ${person.name}, edit_token_hash = ${randomBytes(32).toString("hex")},
            identified_at = now(), identity_requested_at = now(), calendar_settled_at = now(), expires_at = ${GROUP_OPEN_EXPIRY}
        where id = ${requestId}
      `;
      await tx`update app.group_participants set answered_at = now(), done_at = now() where request_id = ${requestId}`;
      await tx`
        insert into app.group_unavailable_times (request_id, source, starts_at, ends_at, all_day, place)
        values (${requestId}, 'stated', ${new Date(`${day(3)}T19:00:00+09:00`)}, ${new Date(`${day(3)}T21:00:00+09:00`)}, false, ${person.place})
      `;
      requestIds.push(requestId);
    }
    await tx`update app.group_meetings set state = 'closed', closed_at = now(), notice_shown = 3 where id = ${meeting.id}`;
    for (const [index, missing] of [[], [requestIds[0]!], [requestIds[1]!, requestIds[2]!]].entries()) {
      await tx`
        insert into app.group_meeting_options (group_meeting_id, position, mode, place, starts_at, ends_at, missing_request_ids)
        values (${meeting.id}, ${index + 1}, 'in_person', '강남역 스터디카페',
                ${new Date(`${day(2 + index)}T19:00:00+09:00`)}, ${new Date(`${day(2 + index)}T20:00:00+09:00`)}, ${missing as string[]})
      `;
    }

    const group = await groupOfRoom(tx, tokenKey, String(Date.now() * 1000 + Math.floor(Math.random() * 1000)));
    await tx`update app.kakaotalk_groups set member_count = ${fixture.participants.length + 2}, member_count_at = now(), open_chat = false where id = ${group!.id}`;
    await tx`insert into app.kakaotalk_room_meetings (group_id, group_meeting_id, bound_at) values (${group!.id}, ${meeting.id}, now())`;
    const [discussion] = await tx<{ id: string }[]>`
      insert into app.discussions (principal_type, principal_id, audience) values ('kakaotalk_group', ${group!.id}, 'group_chat') returning id
    `;
    return { discussionId: discussion!.id, groupId: group!.id };
  });
}

// A group chat session over a seeded room meeting, indexed as the receipt job
// indexes one; `send` gives the session a fresh accepted input first, as a
// call from the room would, so the tools find the turn.
export async function groupChatSession(t: EvalContext) {
  const { db } = storyRuntime();
  const seeded = await seedRoomMeeting();
  const stubs: ToolStub[] = [
    {
      id: "start-refused",
      outcome: { response: { note: "Nothing was started and nothing was posted.", outcome: "unavailable", started: false } as never },
      tool: "start_group_meeting",
    },
  ];
  // The room's actions in words are stubbed too: the eval judges which tool the
  // model calls, and the service's checks of the actor and the confirmation
  // run in the integration tests.
  for (const tool of ["group_meeting_book", "group_meeting_cancel", "group_meeting_close", "group_meeting_more_options", "group_meeting_confirm_account", "group_meeting_stop"]) {
    stubs.push({ id: `${tool}-stub`, outcome: { response: { done: false, note: "Nothing was done.", outcome: "unavailable" } as never }, tool });
  }
  const session = await t.session({ headers: { [EVAL_GROUP_HEADER]: seeded.groupId }, stubs });
  await db`
    insert into app.agent_sessions
      (session_id, session_id_hash, discussion_id, principal_type, principal_id, generation, agent_version)
    values (${session.sessionId}, ${sessionIdHash(session.sessionId)}, ${seeded.discussionId}, 'kakaotalk_group', ${seeded.groupId}, 1, 'eval')
  `;
  return {
    groupId: seeded.groupId,
    async send(message: string) {
      const [input] = await db<{ id: string }[]>`
        insert into app.conversation_inputs (discussion_id, client_input_id, fingerprint, message, state, session_id, sent_at)
        values (${seeded.discussionId}, ${randomUUID()}, ${randomUUID()}, ${message}, 'sent', ${session.sessionId}, now())
        returning id
      `;
      await db`update app.agent_sessions set current_input_id = ${input!.id} where session_id = ${session.sessionId}`;
      return session.send(message);
    },
  };
}
