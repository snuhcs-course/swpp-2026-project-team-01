import { parseArgs } from "node:util";
import { ROOM_OPTIONS_REPOST_JOB } from "./kakaotalk-room-options-repost";
import { ROOM_CHOICE_JOB } from "./kakaotalk-room-meetings";
import { ROOM_LINE_KEY } from "./kakaotalk-room-posts";
import {
  type AdminDependencies,
  type AdminTarget,
  AdminUsageError,
  boundedText,
  confirmChange,
  ENVIRONMENT_OPTIONS,
  environmentName,
  identifier,
  onlyOptions,
  parseTarget,
  type Row,
  runIn,
  sqlLiteral,
} from "./operator-shared";

// fmat-admin's repost of a KakaoTalk room meeting's options
// (group-chat-scheduling design 29). The CLI has no token key, so it cannot
// seal a line itself: it checks the binding through SQL, shows what it found
// as states and counts, never a message's text or recipient, and after the
// typed confirmation queues one kakaotalk_room_options_repost job for the
// worker of that environment, which builds and seals the line from live data.

export const ROOM_OPTIONS_USAGE = `  npm run admin -- kakaotalk repost-options --binding <id> --operator <name> (--local | --project <ref>) [--yes]`;

export type RoomOptionsRequest = {
  readonly binding: string;
  readonly operator: string;
  readonly target: AdminTarget;
  readonly yes: boolean;
};

const OPTIONS = {
  binding: { type: "string" },
  local: { type: "boolean" },
  operator: { type: "string" },
  project: { type: "string" },
  yes: { type: "boolean" },
} as const;

export function parseRoomOptionsArguments(argv: readonly string[]): RoomOptionsRequest {
  let parsed;

  try {
    parsed = parseArgs({ allowPositionals: true, args: [...argv], options: OPTIONS, strict: true });
  } catch (error) {
    throw new AdminUsageError((error as Error).message);
  }

  const { positionals, values } = parsed;

  if (positionals[0] !== "kakaotalk" || positionals.length !== 2 || positionals[1] !== "repost-options") {
    throw new AdminUsageError("Name one kakaotalk command: repost-options.");
  }

  const target = parseTarget(values);
  onlyOptions(values, [...ENVIRONMENT_OPTIONS, "binding", "yes"]);

  return {
    binding: identifier(values.binding, "binding"),
    operator: boundedText(values.operator, "operator", 100),
    target,
    yes: Boolean(values.yes),
  };
}

// The worker that claims the job: the production worker for a hosted project,
// `npm run jobs:dev` for the local stack (as recover booking does).
function producerFor(target: AdminTarget) {
  return target.kind === "local" ? "local" : "production";
}

// The binding's options lines in the outbox (originals and reposts).
const OPTIONS_LINE = (x: string) =>
  `${x}.recipient_hash = g.room_hash and ${x}.kind = 'notice' and ${x}.dedupe_key like ${sqlLiteral(ROOM_LINE_KEY)} || r.id::text || ':options:%'`;
const REPOST = (x: string) => `position(':repost:' in ${x}.dedupe_key) > 0`;

// What the binding is now: its state, its meeting's, how many options are
// stored and shown, its options lines by outbox state (counts only, originals
// and reposts apart), its latest failed options line and whether any was
// delivered or is on its way since (as failedOptionsLine in
// kakaotalk-room-options-repost.ts asks), whether the organizer's
// confirmation or cancel is in flight, and whether a repost is queued.
export function roomOptionsCheckSql(request: RoomOptionsRequest) {
  const counts = (repost: boolean) =>
    [
      ["accepted", "x.state = 'accepted'"],
      ["failed", "x.state = 'failed'"],
      ["pending", "x.state in ('waiting', 'queued', 'dispatching')"],
      ["other", "x.state not in ('accepted', 'failed', 'waiting', 'queued', 'dispatching')"],
    ]
      .map(([name, test]) => `count(*) filter (where ${repost ? "" : "not "}${REPOST("x")} and ${test})::int as ${repost ? "repost" : "lines"}_${name}`)
      .join(",\n    ");

  return `select r.id::text as binding_id,
  r.ended_at is not null as ended,
  r.detached_at is not null as detached,
  g.left_at is not null as room_left,
  m.state as meeting_state,
  m.notice_shown,
  (select count(*)::int from app.group_meeting_options o where o.group_meeting_id = m.id) as options,
  l.*,
  f.id::text as failed_id,
  substring(f.dedupe_key from ':(options:[0-9]+-[0-9]+)') as failed_range,
  coalesce(${REPOST("f")}, false) as failed_repost,
  exists (select 1 from app.imessage_outbox x where ${OPTIONS_LINE("x")}
    and (x.state in ('waiting', 'queued', 'dispatching') or (x.state in ('accepted', 'uncertain') and x.created_at > f.created_at))) as delivered_since,
  exists (select 1 from app.jobs j where j.kind = ${sqlLiteral(ROOM_CHOICE_JOB)} and j.state in ('pending', 'running') and j.payload ->> 'groupMeetingId' = m.id::text) as choice_in_flight,
  exists (select 1 from app.jobs j where j.kind = ${sqlLiteral(ROOM_OPTIONS_REPOST_JOB)} and j.state in ('pending', 'running') and j.payload ->> 'bindingId' = r.id::text) as repost_queued
from app.kakaotalk_room_meetings r
join app.kakaotalk_groups g on g.id = r.group_id
left join app.group_meetings m on m.id = r.group_meeting_id
cross join lateral (
  select ${counts(false)},
    ${counts(true)}
  from app.imessage_outbox x where ${OPTIONS_LINE("x")}
) l
left join lateral (
  select x.id, x.dedupe_key, x.created_at from app.imessage_outbox x where ${OPTIONS_LINE("x")} and x.state = 'failed'
  order by x.created_at desc, x.id desc limit 1
) f on true
where r.id = ${sqlLiteral(request.binding)}::uuid`;
}

// Queues the job only while the binding still qualifies, checked again in the
// same statement, once per failed line: its dedupe key names the line. No row
// means it no longer qualifies or that failure's repost was queued already.
export function roomOptionsRepostSql(request: RoomOptionsRequest) {
  return `insert into app.jobs (kind, payload, dedupe_key, producer_environment)
select ${sqlLiteral(ROOM_OPTIONS_REPOST_JOB)},
  jsonb_build_object('bindingId', c.binding_id, 'operator', ${sqlLiteral(request.operator)}),
  'room-options-repost:' || c.binding_id || ':' || c.failed_id,
  ${sqlLiteral(producerFor(request.target))}
from (${roomOptionsCheckSql(request)}) c
where not c.ended and not c.detached and not c.room_left and c.meeting_state = 'closed' and c.options > 0
  and not c.choice_in_flight and c.failed_id is not null and not c.delivered_since and not c.repost_queued
on conflict (kind, dedupe_key) do nothing
returning id::text as job_id`;
}

// Why a binding as found cannot be reposted to, or null when it can.
export function roomOptionsRefusal(row: Row | undefined) {
  if (!row) return "no room binding matches that ID.";
  if (row.ended === true) return "the binding has ended; its room is no longer told about the meeting.";
  if (row.detached === true) return "the room was detached from the meeting; nothing is posted there.";
  if (row.room_left === true) return "the account left that room.";
  if (row.meeting_state !== "closed") return `the meeting is ${String(row.meeting_state ?? "missing")}; only a closed meeting's options are reposted.`;
  if (Number(row.options) === 0) return "the meeting has no stored options.";
  if (row.choice_in_flight === true) return "the organizer's confirmation or cancel is in flight; wait for it.";
  if (!row.failed_id) return "no options line of that binding failed.";
  if (row.delivered_since === true) return "an options line was delivered, or is on its way, since the last failed one.";
  if (row.repost_queued === true) return "a repost for that binding is already queued or running.";
  return null;
}

// Runs one kakaotalk invocation: 0 done, 1 refused or failed, 2 usage error.
export async function runRoomOptionsAdmin(argv: readonly string[], deps: AdminDependencies, usage: string): Promise<number> {
  let request: RoomOptionsRequest;

  try {
    request = parseRoomOptionsArguments(argv);
  } catch (error) {
    deps.stderr(`fmat-admin: ${(error as Error).message}`);
    deps.stderr(usage);
    return 2;
  }

  let found: Row | undefined;

  try {
    [found] = await runIn(request.target, roomOptionsCheckSql(request), deps);
  } catch (error) {
    deps.stderr(`fmat-admin: ${(error as Error).message}`);
    return 1;
  }

  if (found) {
    deps.stdout(`Binding ${String(found.binding_id)}: ${found.ended === true ? "ended" : found.detached === true ? "detached" : "live"}${found.room_left === true ? ", room left" : ""}`);
    deps.stdout(`Meeting: ${String(found.meeting_state ?? "none")}, ${Number(found.options ?? 0)} options stored, ${Number(found.notice_shown ?? 0)} shown${found.choice_in_flight === true ? ", a confirmation or cancel in flight" : ""}`);
    deps.stdout(`Options lines: ${Number(found.lines_accepted)} accepted, ${Number(found.lines_failed)} failed, ${Number(found.lines_pending)} pending, ${Number(found.lines_other)} other`);
    deps.stdout(`Reposted lines: ${Number(found.repost_accepted)} accepted, ${Number(found.repost_failed)} failed, ${Number(found.repost_pending)} pending, ${Number(found.repost_other)} other`);
    deps.stdout(
      found.failed_id
        ? `Last failed: ${String(found.failed_range)}${found.failed_repost === true ? " (a repost)" : ""}, ${found.delivered_since === true ? "an options line delivered or on its way since" : "nothing delivered since"}`
        : "Last failed: none",
    );
  }

  const refusal = roomOptionsRefusal(found);

  if (refusal) {
    deps.stderr(`fmat-admin: ${refusal}`);
    return 1;
  }

  const confirmed = await confirmChange(deps, {
    action: "repost room options for binding",
    environment: environmentName(request.target),
    subject: request.binding,
    yes: request.yes,
  });

  if (!confirmed) return 1;

  let row: Row | undefined;

  try {
    [row] = await runIn(request.target, roomOptionsRepostSql(request), deps);
  } catch (error) {
    deps.stderr(`fmat-admin: ${(error as Error).message}`);
    return 1;
  }

  if (!row) {
    let now: Row | undefined;

    try {
      [now] = await runIn(request.target, roomOptionsCheckSql(request), deps);
    } catch {
      now = found;
    }

    deps.stderr(`fmat-admin: nothing was queued: ${roomOptionsRefusal(now) ?? "a repost for that failed line was already queued."}`);
    return 1;
  }

  const jobId = String(row.job_id);
  deps.stdout(`Job ${jobId} (${ROOM_OPTIONS_REPOST_JOB}) queued for the ${producerFor(request.target)} worker.`);
  deps.stdout("Confirm its outcome once the worker ran it (read-only):");
  deps.stdout(`  select state, attempts, failure_category, outcome from app.jobs where id = '${jobId}';`);
  deps.stdout(`  select state, failure_category from app.imessage_outbox where dedupe_key like '${ROOM_LINE_KEY}${request.binding}:options:%:repost:${jobId}';`);
  deps.stdout('The job should be completed with {"posted": true}, and the line accepted once the relay posts it.');
  return 0;
}
