import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { parseCookieHeader } from "@supabase/ssr";
import { z } from "zod";
import { GROUP_OPEN_EXPIRY, type RoomAnswerView, type RoomMeetingTerms, type RoomPaintedAnswer, type RoomProgress } from "../contracts/group-meeting";
import { complementSpans, MAX_ROOM_SPANS, mergeSpans, type MsSpan, ROOM_SLOT_MS } from "../contracts/room-grid";
import { type CommandDefinition, CommandError } from "./commands";
import { REQUESTER_HEADERS, requesterJson } from "./confirmation-routes";
import { database, type Database, type Queryable, type Transaction } from "./database";
import { closeGroup, doneCount, findGroupByToken, groupOfRequest, type GroupRow, MAX_GROUP_PARTICIPANTS, readGroup, seatedCount } from "./group-meetings";
import { fingerprintOf, groupRange, type GroupReviewDependencies, type ListedTime, listTimes, readParticipant } from "./group-participants";
import { admitCreation, insertDraftRequest, NETWORK_CREATION_LIMITS, openRequestBookingId } from "./request-start";
import { assertIdentified, hostAcceptsRequests, lockOpenRequest } from "./request-guard";
import type { RequesterGoogleIdentity } from "./requester-grants";
import { type AppOrigins, appOriginsFromEnvironment, crossSiteRefusal, requestAppOrigin } from "./same-origin";
import { sourceHash } from "./signup-limits";
import { type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// The participant flow of a room meeting (group-chat-scheduling task 2.5;
// design 4, D4, D15): a group meeting with a room binding, a
// kakaotalk_room_meetings row that names it. Its shared link offers two ways
// in, and the meeting is otherwise group-scheduling's.
//
// **구글로 계속하기** is group-scheduling's start and Google consent, after
// which the member's own link shows the range as a grid with their calendar's
// busy times filled in. One send (request.group.room_answer) stores those
// times, read again and matched by fingerprint as the review's confirmation
// is, with any extra times the member painted as stated ones, and makes them
// done; there is no question and no messenger step. Until the meeting closes
// they can change the times they painted; the calendar is not read again
// (group-scheduling D11). A member who continues with Google again on the
// shared link is taken back to their own answer.
//
// **구글 없이 직접 칠하기** paints the times the member can make, with a typed
// name and no sign-in. The answer is a participant request with no grant and
// no email (requests_painted), whose every unpainted time of the range is a
// stated unavailable interval, and whose device holds a random edit token in
// an HttpOnly cookie scoped to the link; only the token's SHA-256 is stored.
// The device's next send changes that answer instead of adding one, and a
// change that names an answer it does not hold is refused.
//
// Painted answers are done and in the options, but take no place
// (seatedCount): they never close the meeting, which the organizer or the host
// closes. The page shows only the done count against the set number, never
// who is done or what anyone answered. A group meeting with no room binding
// keeps group-scheduling's flow: nothing here admits it.

export const PAINT_COOKIE = "fmat_paint";
export const ROOM_ANSWER_OPERATION = "request.group.room_answer";
// A room meeting takes at most this many painted answers, as many as the
// largest meeting has places, so the link cannot be filled with names nobody
// signed for beyond the option search's size.
export const MAX_PAINTED_ANSWERS = MAX_GROUP_PARTICIPANTS;
const PAINT_COOKIE_SECONDS = 60 * 86_400;
const EDIT_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export function hashEditToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

// Two stored SHA-256 hashes compared in constant time.
function sameHash(a: string, b: string) {
  const left = Buffer.from(a, "hex");
  const right = Buffer.from(b, "hex");
  return left.length === 32 && right.length === 32 && timingSafeEqual(left, right);
}

/** Whether a group meeting was started from a KakaoTalk room: it has a room binding, live, detached or ended. */
export async function roomBound(q: Queryable, groupId: string) {
  const [row] = await q<{ bound: boolean }[]>`
    select exists (select 1 from app.kakaotalk_room_meetings where group_meeting_id = ${groupId}) as bound
  `;
  return row?.bound ?? false;
}

export async function roomTerms(q: Queryable, group: GroupRow): Promise<RoomMeetingTerms> {
  const [host] = await q<{ display_name: string | null }[]>`
    select settings ->> 'displayName' as display_name from app.host_settings where host_account_id = ${group.host_account_id}
  `;
  return {
    durationMinutes: group.duration_minutes,
    hostName: host?.display_name ?? (group.language === "ko" ? "주최자" : "Your host"),
    language: group.language,
    purpose: group.purpose,
    rangeEnd: group.range_end,
    rangeStart: group.range_start,
    timezone: group.timezone,
  };
}

// The done count against the set number. The link admits answers while the
// meeting collects and its places are not all taken.
export async function roomProgress(q: Queryable, group: Pick<GroupRow, "id" | "state" | "participant_limit">): Promise<RoomProgress> {
  return {
    done: await doneCount(q, group.id),
    open: group.state === "collecting" && (await seatedCount(q, group.id)) < group.participant_limit,
    participants: group.participant_limit,
  };
}

// ---------------------------------------------------------------------------
// Painted times

const spanInput = z.object({ end: z.iso.datetime({ offset: true }), start: z.iso.datetime({ offset: true }) }).strict();
export const roomSpansInput = z.array(spanInput).max(MAX_ROOM_SPANS);

// Spans a member painted, checked against the meeting's range: each inside it
// and on its 30-minute slots, counted from the range's first local midnight.
// Returns them merged.
export function checkedSpans(spans: readonly z.infer<typeof spanInput>[], range: { readonly start: Date; readonly end: Date }): MsSpan[] {
  const from = range.start.getTime();
  const to = range.end.getTime();
  const parsed = spans.map((span) => ({ end: Date.parse(span.end), start: Date.parse(span.start) }));
  for (const span of parsed) {
    const aligned = (span.start - from) % ROOM_SLOT_MS === 0 && (span.end - from) % ROOM_SLOT_MS === 0;
    if (!(span.start < span.end) || span.start < from || span.end > to || !aligned) throw new CommandError("invalid_input");
  }
  return mergeSpans(parsed);
}

// Replaces the request's stated unavailable times. Its calendar times, if any,
// stay as they were sent.
async function replaceStated(tx: Transaction, requestId: string, spans: readonly MsSpan[]) {
  await tx`delete from app.group_unavailable_times where request_id = ${requestId} and source = 'stated'`;
  for (const span of spans) {
    await tx`
      insert into app.group_unavailable_times (request_id, source, starts_at, ends_at, all_day)
      values (${requestId}, 'stated', ${new Date(span.start)}, ${new Date(span.end)}, false)
    `;
  }
}

async function storedTimes(q: Queryable, requestId: string) {
  const rows = await q<{ ends_at: Date; source: "calendar" | "stated"; starts_at: Date }[]>`
    select source, starts_at, ends_at from app.group_unavailable_times where request_id = ${requestId} order by starts_at
  `;
  const of = (source: string) => rows.filter((row) => row.source === source).map((row) => ({ end: row.ends_at.getTime(), start: row.starts_at.getTime() }));
  return { calendar: of("calendar"), stated: of("stated") };
}

function isoSpans(spans: readonly MsSpan[]) {
  return spans.map((span) => ({ end: new Date(span.end).toISOString(), start: new Date(span.start).toISOString() }));
}

// ---------------------------------------------------------------------------
// Signed in with Google: the member's own link

function calendarSpans(times: readonly ListedTime[]) {
  return isoSpans(mergeSpans(times.map((time) => ({ end: time.endAt, start: time.startAt }))));
}

// The grid of a room meeting's Google member, or null for any other request.
// Before they send, it reads their calendar with this request's own grant;
// once done, it shows what they sent and reads nothing.
export async function readRoomAnswerView(q: Queryable, deps: GroupReviewDependencies, requestId: string): Promise<RoomAnswerView | null> {
  const group = await groupOfRequest(q, requestId);
  const participant = group ? await readParticipant(q, requestId) : null;
  if (!group || !participant || participant.state !== "gathering" || !(await roomBound(q, group.id))) return null;
  const progress = await roomProgress(q, group);

  if (participant.done_at) {
    const stored = await storedTimes(q, requestId);
    return { busy: isoSpans(mergeSpans(stored.calendar)), calendar: "read", done: true, fingerprint: null, progress, unavailable: isoSpans(stored.stated) };
  }
  try {
    const times = await listTimes(q, deps, group, participant);
    return { busy: calendarSpans(times), calendar: "read", done: false, fingerprint: fingerprintOf(times), progress, unavailable: [] };
  } catch (error) {
    const missing = error instanceof CommandError && error.reason === "calendar_required";
    return { busy: [], calendar: missing ? "missing" : "unavailable", done: false, fingerprint: null, progress, unavailable: [] };
  }
}

export const roomAnswerInput = z
  .object({
    // The fingerprint of the busy times shown; null when changing an answer
    // already sent.
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    // The extra times painted as ones the member cannot make.
    unavailable: roomSpansInput,
  })
  .strict();

// request.group.room_answer: **이대로 보내기** on the grid, and every later
// change until the close. The first send reads the calendar again, before any
// row is locked, and must find the busy times shown (their fingerprint); a
// later one changes only the painted times. The last place taken closes the
// meeting, as the review's confirmation does.
export function roomAnswerCommand(deps: GroupReviewDependencies): CommandDefinition<z.infer<typeof roomAnswerInput>, { readonly done: true; readonly closed: boolean; readonly progress: RoomProgress }> {
  return {
    input: roomAnswerInput,
    operation: ROOM_ANSWER_OPERATION,
    async run(tx, context) {
      if (context.actor.kind !== "requester_request" || context.actor.id !== context.resourceId) throw new CommandError("forbidden");
      const seen = await groupOfRequest(tx, context.resourceId);
      const answering = seen ? await readParticipant(tx, context.resourceId) : null;
      // Only a room meeting's participant skips group-scheduling's question.
      if (!seen || !answering || !(await roomBound(tx, seen.id))) throw new CommandError("forbidden");
      if (seen.state !== "collecting") throw new CommandError("request_closed");
      let times: ListedTime[] | null = null;
      if (!answering.done_at) {
        if (!context.input.fingerprint) throw new CommandError("stale_revision", { reason: "group_review_changed" });
        times = await listTimes(tx, deps, seen, answering);
        if (fingerprintOf(times) !== context.input.fingerprint) throw new CommandError("stale_revision", { reason: "group_review_changed" });
      }

      // The group, then the request, then its answers: closeGroup's order.
      const group = await groupOfRequest(tx, context.resourceId, { lock: true });
      assertIdentified(await lockOpenRequest(tx, context.resourceId));
      const participant = await readParticipant(tx, context.resourceId, { lock: true });
      if (!group || !participant || group.state !== "collecting") throw new CommandError("request_closed");
      const painted = checkedSpans(context.input.unavailable, groupRange(group));

      const first = !participant.done_at;
      if (first) {
        if (!times) throw new CommandError("stale_revision", { reason: "group_review_changed" });
        if ((await seatedCount(tx, group.id)) >= group.participant_limit) throw new CommandError("request_closed");
        for (const time of times) {
          await tx`
            insert into app.group_unavailable_times (request_id, source, starts_at, ends_at, all_day, place)
            values (${participant.request_id}, 'calendar', ${new Date(time.startAt)}, ${new Date(time.endAt)}, ${time.allDay}, ${time.place})
          `;
        }
        await tx`
          update app.group_participants set answered_at = coalesce(answered_at, now()), done_at = now(), updated_at = now()
          where request_id = ${participant.request_id}
        `;
      } else {
        await tx`update app.group_participants set updated_at = now() where request_id = ${participant.request_id}`;
      }
      await replaceStated(tx, participant.request_id, painted);

      const closed = first && (await seatedCount(tx, group.id)) >= group.participant_limit ? await closeGroup(tx, group.id) : false;
      const now = closed ? await readGroup(tx, group.id) : group;
      return { closed, done: true, progress: await roomProgress(tx, now ?? group) };
    },
  };
}

// A member who continues with Google again on the shared link of a room
// meeting they already answered: the Google return proved the same verified
// address as their participation's confirmed contact, so it leads to their own
// answer (group-scheduling: the shared link continues a returning person's own
// request) instead of the notice that the account already joined. Null
// anywhere else; the new draft is left to expire as any unidentified draft.
export async function returningRoomParticipant(q: Queryable, keys: readonly TokenKey[], draftId: string, identity: Pick<RequesterGoogleIdentity, "email" | "emailVerified">) {
  if (!identity.email || !identity.emailVerified) return null;
  const group = await groupOfRequest(q, draftId);
  if (!group || !(await roomBound(q, group.id))) return null;
  const [own] = await q<{ id: string }[]>`
    select id from app.requests
    where group_meeting_id = ${group.id} and id <> ${draftId} and closed_at is null and state <> 'draft'
      and lower(contact_confirmed_email) = ${identity.email.toLowerCase()}
    limit 1
  `;
  return own ? openRequestBookingId(q, keys, own.id) : null;
}

/** The terms and done count of the room meeting whose participant this request is, and whether they are done; null for any other request. */
export async function roomOfRequest(q: Queryable, requestId: string) {
  const group = await groupOfRequest(q, requestId);
  if (!group || !(await roomBound(q, group.id))) return null;
  const participant = await readParticipant(q, requestId);
  return { done: Boolean(participant?.done_at), progress: await roomProgress(q, group), terms: await roomTerms(q, group) };
}

// ---------------------------------------------------------------------------
// Painted without Google: the shared link itself

/** The edit token a cookie value holds, or null for anything else. */
export function paintToken(value: string | undefined) {
  return value && EDIT_TOKEN.test(value) ? value : null;
}

export function paintTokenOf(cookieHeader: string | null) {
  return paintToken(parseCookieHeader(cookieHeader ?? "").find((cookie) => cookie.name === PAINT_COOKIE)?.value);
}

// The painted answer this device holds in the meeting, or null.
export async function readPaintedAnswer(q: Queryable, group: GroupRow, token: string | null): Promise<RoomPaintedAnswer | null> {
  if (!token) return null;
  const [row] = await q<{ id: string; requester_name: string }[]>`
    select id, requester_name from app.requests
    where group_meeting_id = ${group.id} and edit_token_hash = ${hashEditToken(token)} and closed_at is null
  `;
  if (!row) return null;
  const range = groupRange(group);
  const { stated } = await storedTimes(q, row.id);
  return { answerId: row.id, available: isoSpans(complementSpans(stated, range.start.getTime(), range.end.getTime())), name: row.requester_name };
}

export const paintInput = z
  .object({
    name: z.string().trim().min(1).max(60),
    // The times painted as ones the member can make.
    available: roomSpansInput.min(1),
    // The answer the page showed as this device's own, when changing it.
    answer: z.uuid().optional(),
  })
  .strict();

type PaintOutcome = { readonly answerId: string; readonly token: string | null; readonly progress: RoomProgress };

// Saves a painted answer under the meeting's lock. The device's own answer,
// found by its edit token, is changed; a device with none adds one, with a
// new token. Naming an answer the device does not hold changes nothing.
export async function savePaintedAnswer(
  tx: Transaction,
  options: { readonly groupId: string; readonly input: z.infer<typeof paintInput>; readonly token: string | null; readonly source: string; readonly tokenKey: TokenKey },
): Promise<PaintOutcome> {
  const group = await readGroup(tx, options.groupId, { lock: true });
  if (!group || group.state !== "collecting") throw new CommandError("request_closed");
  if ((await seatedCount(tx, group.id)) >= group.participant_limit) throw new CommandError("request_closed");
  if (!(await hostAcceptsRequests(tx, group.host_account_id))) throw new CommandError("request_closed");
  const range = groupRange(group);
  const unavailable = complementSpans(checkedSpans(options.input.available, range), range.start.getTime(), range.end.getTime());

  const held = options.token ? hashEditToken(options.token) : null;
  const [mine] = held
    ? await tx<{ id: string }[]>`
        select id from app.requests
        where group_meeting_id = ${group.id} and edit_token_hash = ${held} and closed_at is null
        for update
      `
    : [];
  if (options.input.answer) {
    const [named] = await tx<{ edit_token_hash: string }[]>`
      select edit_token_hash from app.requests
      where id = ${options.input.answer} and group_meeting_id = ${group.id} and closed_at is null and edit_token_hash is not null
    `;
    if (!named || !held || !sameHash(named.edit_token_hash, held)) throw new CommandError("forbidden", { reason: "painted_answer_not_yours" });
  }

  if (mine) {
    await tx`
      update app.requests set requester_name = ${options.input.name}, revision = revision + 1, updated_at = now()
      where id = ${mine.id}
    `;
    await tx`update app.group_participants set updated_at = now() where request_id = ${mine.id}`;
    await replaceStated(tx, mine.id, unavailable);
    return { answerId: mine.id, progress: await roomProgress(tx, group), token: null };
  }

  const [painted] = await tx<{ count: number }[]>`
    select count(*)::int as count from app.requests where group_meeting_id = ${group.id} and edit_token_hash is not null and closed_at is null
  `;
  if ((painted?.count ?? 0) >= MAX_PAINTED_ANSWERS) throw new CommandError("request_closed", { reason: "painted_answers_full" });
  await admitCreation(tx, options.source, NETWORK_CREATION_LIMITS);
  const token = randomBytes(32).toString("base64url");
  const requestId = await insertDraftRequest(tx, {
    group: {
      durationMinutes: group.duration_minutes,
      id: group.id,
      purpose: group.purpose,
      rangeEnd: group.range_end,
      rangeStart: group.range_start,
      timezone: group.timezone,
    },
    hostAccountId: group.host_account_id,
    language: group.language,
    sourceHash: options.source,
    timezone: group.timezone,
    tokenKey: options.tokenKey,
  });
  // Identified at once with the typed name: no email, no grant, and no
  // expiry while the meeting collects, as for any participant.
  await tx`
    update app.requests
    set state = 'gathering', requester_name = ${options.input.name}, edit_token_hash = ${hashEditToken(token)},
        identified_at = now(), identity_requested_at = now(), calendar_settled_at = now(),
        expires_at = ${GROUP_OPEN_EXPIRY}, revision = revision + 1, updated_at = now()
    where id = ${requestId}
  `;
  await tx`
    update app.group_participants set answered_at = now(), done_at = now(), updated_at = now() where request_id = ${requestId}
  `;
  await replaceStated(tx, requestId, unavailable);
  return { answerId: requestId, progress: await roomProgress(tx, group), token };
}

export type RoomRouteDependencies = AppOrigins & {
  readonly db: Database;
  readonly tokenKey: () => TokenKey;
};

export function roomRouteDependenciesFromEnvironment(): RoomRouteDependencies {
  return { ...appOriginsFromEnvironment(), db: database(), tokenKey: tokenKeyFromEnvironment };
}

function paintCookie(token: string, groupToken: string, origin: string) {
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  return `${PAINT_COOKIE}=${token}; Path=/g/${groupToken}; Max-Age=${PAINT_COOKIE_SECONDS}; HttpOnly; SameSite=Lax${secure}`;
}

function closedAnswer() {
  return requesterJson({ code: "group_closed", error: "This group meeting is no longer taking answers." }, 409);
}

// POST /g/{token}/answer: **보내기** on the painting grid. Same-origin JSON
// only. The edit token travels only in its cookie, never in a URL or a body.
export function createRoomPaintHandler(load: () => RoomRouteDependencies = roomRouteDependenciesFromEnvironment) {
  return async (request: Request, context: { readonly params: Promise<{ readonly token: string }> }) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: true });
    if (refused) return refused;
    const origin = requestAppOrigin(request, deps)!;

    const body = paintInput.safeParse(await request.json().catch(() => null));
    if (!body.success) return requesterJson({ code: "invalid_request", error: "Send a name and at least one painted time." }, 400);

    const { token: groupToken } = await context.params;
    const group = await findGroupByToken(deps.db, groupToken);
    if (!group || !(await roomBound(deps.db, group.id))) return requesterJson({ code: "group_closed", error: "This group meeting is no longer taking answers." }, 404);

    const tokenKey = deps.tokenKey();
    try {
      const outcome = await deps.db.begin((tx) =>
        savePaintedAnswer(tx, { groupId: group.id, input: body.data, source: sourceHash(tokenKey, request), token: paintTokenOf(request.headers.get("cookie")), tokenKey }),
      );
      return Response.json(
        { answerId: outcome.answerId, progress: outcome.progress },
        { headers: { ...REQUESTER_HEADERS, ...(outcome.token ? { "set-cookie": paintCookie(outcome.token, groupToken, origin) } : {}) } },
      );
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      if (error.reason === "painted_answer_not_yours") {
        return requesterJson({ code: "not_your_answer", error: "This answer can be changed only from the device that sent it." }, 403);
      }
      if (error.reason === "painted_answers_full") return requesterJson({ code: "painted_full", error: "This meeting takes no more painted answers." }, 409);
      if (error.category === "rate_limited") return requesterJson({ code: "rate_limited", error: "Too many new answers right now. Try again later." }, 429);
      if (error.category === "invalid_input") return requesterJson({ code: "invalid_request", error: "Paint times inside the meeting's dates." }, 400);
      return closedAnswer();
    }
  };
}
