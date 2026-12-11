import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { parseCookieHeader } from "@supabase/ssr";
import { z } from "zod";
import {
  GROUP_OPEN_EXPIRY,
  ROOM_EVENT_TITLE_LENGTH,
  ROOM_EVENT_TITLE_LIMIT,
  type RoomAnswerView,
  ROOM_CALENDAR_LIMIT,
  type RoomCalendar,
  type RoomCalendarEvent,
  type RoomMeetingTerms,
  type RoomPaintedAnswer,
  type RoomProgress,
} from "../contracts/group-meeting";
import { bandWindows, complementSpans, MAX_ROOM_SPANS, mergeSpans, type MsSpan, ROOM_SLOT_MS } from "../contracts/room-grid";
import { findRequestByBookingId } from "./booking-links";
import { linkLike, roomText } from "./channel-texts";
import { type CommandDefinition, CommandError } from "./commands";
import { REQUESTER_HEADERS, requesterJson } from "./confirmation-routes";
import { database, type Database, type Queryable, type Transaction } from "./database";
import {
  closeGroup,
  doneCount,
  findGroupByToken,
  groupOfRequest,
  type GroupRow,
  MAX_GROUP_PARTICIPANTS,
  openGroupToken,
  readGroup,
  roomBound,
  seatedCount,
} from "./group-meetings";
import { roomMemberFinished } from "./kakaotalk-room-progress";
import { CalendarAccessError, type CalendarEvent, createGoogleCalendarClient } from "./google-calendar";
import {
  fingerprintOf,
  groupRange,
  type GroupReviewDependencies,
  type ListedTime,
  listTimes,
  type ParticipantRow,
  readParticipant,
  unavailableTimes,
} from "./group-participants";
import { readRequesterCalendarGrant } from "./requester-calendar";
import { captureServerEvent } from "./product-analytics";
import { admitCreation, insertDraftRequest, NETWORK_CREATION_LIMITS, openRequestBookingId } from "./request-start";
import { assertIdentified, hostAcceptsRequests, lockOpenParticipation } from "./request-guard";
import { type RequesterGoogleIdentity, revokeRequestGrants } from "./requester-grants";
import { type AppOrigins, appOriginsFromEnvironment, crossSiteRefusal, requestAppOrigin } from "./same-origin";
import { sourceHash } from "./signup-limits";
import { type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

export { roomBound };

// The participant flow of a room meeting (group-chat-scheduling task 2.5;
// design 4, D4, D15): a group meeting with a room binding, a
// kakaotalk_room_meetings row that names it. Its shared link offers two ways
// in, and the meeting is otherwise group-scheduling's.
//
// **구글 캘린더에서 일정 불러오기** is group-scheduling's start and Google consent, after
// which the member's own link shows the range as a grid with their calendar's
// busy times filled in. One send (request.group.room_answer) stores those
// times, read again and matched by fingerprint as the review's confirmation
// is, with any extra times the member painted as stated ones, and makes them
// done; there is no question and no messenger step. Before that send the
// member may choose which of their calendars are read (calendar.select, the
// requester's own command; the primary calendar until they do) and mark
// single events as times they can make, which the send then leaves out
// (#552); each event's block carries its title, shown to this member alone,
// only while their browser holds the titles cookie their Google return set,
// and never stored (2026-12-02). Until the meeting closes they can change the
// times they painted; the calendar is not read again (group-scheduling D11).
// A member who continues with Google again on the shared link is taken back
// to their own answer, and a browser that already did so skips Google: the
// shared link sends it straight there (roomMemberLink).
//
// **구글 없이 직접 칠하기** paints the times the member can make, with a typed
// name and no sign-in. The answer is a participant request with no grant
// (requests_painted), whose every unpainted time of the range is a stated
// unavailable interval, and whose device holds a random edit token in an
// HttpOnly cookie scoped to the link; only the token's SHA-256 is stored.
// The device's next send changes that answer instead of adding one, and a
// change that names an answer it does not hold is refused. The member may
// also type an address to get the meeting's invitation (design 20): it is
// kept as the request's contact_email, never confirmed, shown back only to
// the device that holds the answer, never logged or sent to analytics, and
// changed or cleared with the answer. It is kept whatever other answer
// holds the same address, since the one-address rule leaves painted answers
// out: a typed address never blocks the member it belongs to, and the page
// never tells the typist that it is taken. The invitations take each address
// once.
//
// Painted answers are done and in the options, but take no place
// (seatedCount): a Google answer is never refused for them. Once the done
// count reaches the number, painted answers among them, the meeting closes
// and its options are posted (design 28). The page shows only the done count against the set number, never
// who is done or what anyone answered. A group meeting with no room binding
// keeps group-scheduling's flow: nothing here admits it.
//
// Every write that holds the meeting's row (and, for a new painted answer,
// the service-wide creation lock) is short: the spans are checked and their
// gaps found before any lock, they are bounded by what the grid can paint
// (MAX_ROOM_SPANS), they are written in one statement, a lock that cannot be
// had within LOCK_WAIT answers "busy, try again" instead of queueing, and one
// answer changes at most once every EDIT_INTERVAL_SECONDS.

export const PAINT_COOKIE = "fmat_paint";
// Set on a browser that answered a room meeting with Google, on the link's
// path, so the same browser is not offered painting there too. Its value is
// the member's own booking identifier, which the shared link reads to send
// the browser to its own answer with no second Google screen.
export const ROOM_GOOGLE_COOKIE = "fmat_room_google";
// Set beside it at that same Google return, on the member's own answer's view
// only (/api/requests/{bookingId}/room-answer), for ROOM_TITLES_SECONDS: while
// the browser holds it, the view names the member's events by their titles.
// The marker alone leads anyone at that browser to the member's grid, so it
// never shows titles by itself (review of 2026-12-02). Its value is an expiry
// and an HMAC of the booking identifier and that expiry under the token key,
// so it names one booking and nothing is stored. It lasts as long as the
// marker (the owner's call of 2026-12-02, replacing two hours that made
// members sign in again), and signing out of the browser (the sign-out route)
// expires both.
export const ROOM_TITLES_COOKIE = "fmat_room_titles";
// The most single events a send may mark as free: far above what a 31-day
// range holds, and small enough to check before any lock.
export const MAX_FREED_EVENTS = 1000;
// Set on a browser that painted an answer, on the Google consent's path, so
// the same browser's Google return does not add a second answer.
const PAINTED_COOKIE_PREFIX = "fmat_painted_";
const PAINTED_COOKIE_PATH = "/connections/google";
export const ROOM_ANSWER_OPERATION = "request.group.room_answer";
export const ROOM_PAINT_OPERATION = "group.room_paint";
// New painted answers from one network for one host in a day: three meetings
// of the largest size. Loose, since people on one campus or office network
// share an address (NETWORK_CREATION_LIMITS, 2026-11-23). A meeting with no
// host (group-chat-scheduling design 12) counts them for its organizer
// instead. An organizer may hold more than three live meetings since design
// 16 and the cap is not raised, so members of a fourth large meeting on one
// shared address can be refused for the day (accepted there).
export const PAINTED_PER_SOURCE_HOST_DAY = 3 * MAX_GROUP_PARTICIPANTS;
export const EDIT_INTERVAL_SECONDS = 2;
const LOCK_WAIT = "2s";
const PAINT_COOKIE_SECONDS = 60 * 86_400;
export const ROOM_TITLES_SECONDS = PAINT_COOKIE_SECONDS;
const NAME_LIMIT = 60;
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

function lockTimedOut(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "55P03";
}

// Runs the part of a write that waits for locks with a bounded wait: a lock
// not had within LOCK_WAIT is refused as busy, so the caller can try again,
// instead of a queue of writers piling up behind the meeting's row.
async function boundedWait<T>(tx: Transaction, write: () => Promise<T>) {
  await tx`select set_config('lock_timeout', ${LOCK_WAIT}, true)`;
  try {
    return await write();
  } catch (error) {
    if (lockTimedOut(error)) throw new CommandError("rate_limited", { reason: "answer_busy" });
    throw error;
  }
}

// One answer changes at most once every EDIT_INTERVAL_SECONDS.
async function assertNotChangedRecently(q: Queryable, requestId: string) {
  const [row] = await q<{ recent: boolean }[]>`
    select updated_at > now() - make_interval(secs => ${EDIT_INTERVAL_SECONDS}) as recent
    from app.group_participants where request_id = ${requestId}
  `;
  if (row?.recent) throw new CommandError("rate_limited", { reason: "answer_changed_recently" });
}

export async function roomTerms(q: Queryable, group: GroupRow): Promise<RoomMeetingTerms> {
  // A meeting with no host names none (group-chat-scheduling design 12).
  const [host] = group.host_account_id
    ? await q<{ display_name: string | null }[]>`
        select settings ->> 'displayName' as display_name from app.host_settings where host_account_id = ${group.host_account_id}
      `
    : [];
  const [room] = await q<{ posts: boolean }[]>`
    select exists (select 1 from app.kakaotalk_room_meetings where group_meeting_id = ${group.id} and detached_at is null) as posts
  `;
  return {
    roomPosts: room?.posts ?? false,
    durationMinutes: group.duration_minutes,
    hostName: group.host_account_id === null ? null : (host?.display_name ?? (group.language === "ko" ? "주최자" : "Your host")),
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

// Spans a member painted, checked against the meeting's grid: each inside one
// day's drawn hours (08:00 to midnight) and on its 30-minute slots, counted
// from the range's first local midnight. Returns them merged, so at most 16 a
// day.
export function checkedSpans(spans: readonly z.infer<typeof spanInput>[], group: Pick<GroupRow, "range_start" | "range_end" | "timezone">): MsSpan[] {
  const from = groupRange(group).start.getTime();
  const windows = bandWindows(group.range_start, group.range_end, group.timezone);
  const parsed = spans.map((span) => ({ end: Date.parse(span.end), start: Date.parse(span.start) }));
  for (const span of parsed) {
    const aligned = (span.start - from) % ROOM_SLOT_MS === 0 && (span.end - from) % ROOM_SLOT_MS === 0;
    const drawn = windows.some((window) => window.start <= span.start && span.end <= window.end);
    if (!(span.start < span.end) || !aligned || !drawn) throw new CommandError("invalid_input");
  }
  return mergeSpans(parsed);
}

type StoredTime = { readonly source: "calendar" | "stated"; readonly start: number; readonly end: number; readonly allDay: boolean; readonly place: string | null };

// Writes a request's unavailable times in one statement. The booleans travel
// as text, since the driver sends a boolean array as one boolean.
async function insertTimes(tx: Transaction, requestId: string, times: readonly StoredTime[]) {
  if (times.length === 0) return;
  await tx`
    insert into app.group_unavailable_times (request_id, source, starts_at, ends_at, all_day, place)
    select ${requestId}, t.source, t.starts_at, t.ends_at, t.all_day, t.place
    from unnest(
      ${times.map((time) => time.source)}::text[],
      ${times.map((time) => new Date(time.start).toISOString())}::timestamptz[],
      ${times.map((time) => new Date(time.end).toISOString())}::timestamptz[],
      ${times.map((time) => String(time.allDay))}::text[]::boolean[],
      ${times.map((time) => time.place) as string[]}::text[]
    ) as t(source, starts_at, ends_at, all_day, place)
  `;
}

// Replaces the request's stated unavailable times. Its calendar times, if any,
// stay as they were sent.
async function replaceStated(tx: Transaction, requestId: string, spans: readonly MsSpan[]) {
  await tx`delete from app.group_unavailable_times where request_id = ${requestId} and source = 'stated'`;
  await insertTimes(tx, requestId, spans.map((span) => ({ allDay: false, end: span.end, place: null, source: "stated", start: span.start })));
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

const spanKey = (start: number, end: number) => `${start}:${end}`;

// Format characters a title keeps, since they shape what it shows: the zero
// width non-joiner and joiner, and the tag characters of emoji flags.
// Variation selectors are marks, not format characters, so they stay too.
const KEPT_FORMAT = /^(?:\u200c|\u200d|[\u{e0020}-\u{e007f}])$/u;
const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });

// An event's title as its owner's grid shows it: NFC, with control, line and
// paragraph separator characters made spaces and other format characters
// (bidi controls among them) taken out, whitespace collapsed, and at most
// ROOM_EVENT_TITLE_LENGTH graphemes, cut with an ellipsis; null when nothing
// is left. No compatibility folding: the owner sees their own title.
export function eventTitle(value: string | null | undefined) {
  const text = (value ?? "")
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\p{Cf}/gu, (char) => (KEPT_FORMAT.test(char) ? char : ""))
    .replace(/\s+/gu, " ")
    .trim();
  if (!text) return null;
  const parts = Array.from(graphemes.segment(text), (part) => part.segment);
  return parts.length > ROOM_EVENT_TITLE_LENGTH ? `${parts.slice(0, ROOM_EVENT_TITLE_LENGTH - 1).join("").trimEnd()}…` : text;
}

// The calendar's busy times one event at a time, as the grid toggles them:
// a start and an end, never a place. Events with the same start and end are
// one entry. Asked for titles, each entry carries each distinct title once,
// at most ROOM_EVENT_TITLE_LIMIT, and how many of its events those leave
// unnamed (more: untitled ones and any past the limit). The titles are for
// the member's own page alone: nothing stores, logs or fingerprints them.
export function roomEvents(times: readonly ListedTime[], options: { readonly titles?: boolean } = {}): RoomCalendarEvent[] {
  const seen = new Map<string, { span: MsSpan; titles: string[]; more: number }>();
  for (const time of times) {
    if (time.source !== "calendar") continue;
    const key = spanKey(time.startAt, time.endAt);
    const entry = seen.get(key) ?? { more: 0, span: { end: time.endAt, start: time.startAt }, titles: [] };
    seen.set(key, entry);
    const title = eventTitle(time.title);
    if (title && entry.titles.includes(title)) continue;
    if (title && entry.titles.length < ROOM_EVENT_TITLE_LIMIT) entry.titles.push(title);
    else entry.more += 1;
  }
  return [...seen.values()].map(({ more, span, titles }) => ({ ...isoSpans([span])[0]!, ...(options.titles ? { more, titles } : {}) }));
}

function titlesMac(key: TokenKey, bookingId: string, expires: number) {
  const derived = createHmac("sha256", key.key).update("find-me-a-time/room-titles/v1").digest();
  return createHmac("sha256", derived).update(`${bookingId.toLowerCase()}:${expires}`, "utf8").digest("hex");
}

/** The cookie that lets this browser see the titles on one member's own grid for ROOM_TITLES_SECONDS. */
export function roomTitlesCookie(key: TokenKey, bookingId: string, origin: string, now = Date.now()) {
  const expires = Math.floor(now / 1000) + ROOM_TITLES_SECONDS;
  const path = `/api/requests/${bookingId.toLowerCase()}/room-answer`;
  return cookie(ROOM_TITLES_COOKIE, `${expires}.${titlesMac(key, bookingId, expires)}`, path, origin, ROOM_TITLES_SECONDS);
}

/** Whether the request's cookies hold an unexpired titles cookie made for this very booking. */
export function roomTitlesAllowed(keys: readonly TokenKey[], bookingId: string, cookieHeader: string | null, now = Date.now()) {
  return parseCookieHeader(cookieHeader ?? "").some(({ name, value }) => {
    const match = name === ROOM_TITLES_COOKIE ? /^(\d{1,12})\.([0-9a-f]{64})$/.exec(value ?? "") : null;
    if (!match) return false;
    const expires = Number(match[1]) * 1000;
    if (expires <= now || expires > now + (ROOM_TITLES_SECONDS + 60) * 1000) return false;
    return keys.some((key) => sameHash(titlesMac(key, bookingId, Number(match[1])), match[2]!));
  });
}

// The unticked calendars only fill the list, so they share one short deadline
// and read at most a couple of pages: one that is slow, large or rate limited
// is left unread ("late" or "failed") and never holds up the grid, which the
// ticked calendars alone decide (review of #617, 2026-12-02).
export const ROOM_UNTICKED_DEADLINE_MS = 2500;
const ROOM_UNTICKED_PAGES = 2;

// Why a read gave nothing, for the log: a category, never an ID or a name.
function readFailure(error: unknown) {
  if (error instanceof CalendarAccessError) return error.rateLimited ? "rate_limited" : error.category;
  return error instanceof Error ? error.name : "unknown";
}

// A member's calendars read with the request's own grant before they send
// (2026-12-02, reworked after the review of #617): the ticked calendars as the
// send reads them (listTimes: the stored IDs in their order, `primary` as
// stored, every page; a rate-limited read tried once more), and beside them
// the calendar list, then the unticked calendars on it under one short
// deadline, at most ROOM_CALENDAR_LIMIT read in all. The saved choice's times
// depend on the ticked reads alone and are null when one of them fails; the
// list is null when it cannot be read. A ticked calendar no longer on the list
// is listed unlisted, so it can be unticked. What was not read is logged as
// categories and counts. Nothing here is stored; titles are kept only when
// named.
async function readOwnCalendars(
  q: Queryable,
  deps: GroupReviewDependencies,
  group: GroupRow,
  participant: ParticipantRow,
  named: boolean,
  signal?: AbortSignal,
) {
  const grant = await readRequesterCalendarGrant(q, deps.tokenKeys, participant.request_id);
  if (!grant) throw new CommandError("invalid_input", { reason: "calendar_required" });
  const client = createGoogleCalendarClient(deps.requesterCalendar, grant.refreshToken, async () => {});
  const range = groupRange(group);
  const failures: Record<string, number> = {};
  const fail = (error: unknown) => {
    const category = readFailure(error);
    failures[category] = (failures[category] ?? 0) + 1;
  };

  const ticked = Promise.all(
    grant.calendarIds.map((id) =>
      client.listEvents(id, range, { retryLimited: true, signal }).then(
        (events) => ({ events, id }),
        (error: unknown) => (fail(error), { events: null, id }),
      ),
    ),
  );
  const listed = await client.listCalendars({ signal }).then(
    (result) => result.calendars,
    (error: unknown) => (fail(error), null),
  );
  const primary = listed?.find((calendar) => calendar.primary)?.id;
  const resolve = (id: string) => (id === "primary" && primary ? primary : id);
  const chosen = new Set(grant.calendarIds.map(resolve));
  const others = (listed ?? []).map((calendar) => calendar.id).filter((id) => !chosen.has(id));
  const reading = others.slice(0, Math.max(0, ROOM_CALENDAR_LIMIT - chosen.size));
  const deadline = AbortSignal.timeout(ROOM_UNTICKED_DEADLINE_MS);
  const unticked = Promise.all(
    reading.map((id) =>
      client.listEvents(id, range, { maxPages: ROOM_UNTICKED_PAGES, signal: signal ? AbortSignal.any([signal, deadline]) : deadline }).then(
        (events) => [id, { events, state: "read" as const }] as const,
        (error: unknown) => {
          const late = deadline.aborted && !signal?.aborted;
          if (late) failures.late = (failures.late ?? 0) + 1;
          else fail(error);
          return [id, { events: null, state: late ? ("late" as const) : ("failed" as const) }] as const;
        },
      ),
    ),
  );
  const [tickedReads, untickedReads] = await Promise.all([ticked, unticked]);
  signal?.throwIfAborted();

  const skipped = others.length - reading.length;
  if (Object.keys(failures).length > 0 || skipped > 0) {
    console.warn(JSON.stringify({ calendars: listed?.length ?? null, event: "room_calendar_reads", failures, read: tickedReads.length + reading.length, skipped }));
  }

  const timesOf = (events: readonly CalendarEvent[], commitments: ParticipantRow["commitments"]) =>
    unavailableTimes(events, commitments, { range, selfEmail: grant.email, timezone: participant.timezone, withTitles: named });
  const perCalendar = (events: readonly CalendarEvent[] | null) => (events ? roomEvents(timesOf(events, []), { titles: named }) : null);
  const tickedById = new Map(tickedReads.map((read) => [resolve(read.id), read.events]));
  const untickedById = new Map<string, { readonly events: CalendarEvent[] | null; readonly state: RoomCalendar["state"] }>(untickedReads);
  const entry = (id: string): Pick<RoomCalendar, "events" | "state"> => {
    if (tickedById.has(id)) {
      const events = tickedById.get(id)!;
      return { events: perCalendar(events), state: events ? "read" : "failed" };
    }
    const read = untickedById.get(id);
    return read ? { events: perCalendar(read.events), state: read.state } : { events: null, state: "skipped" };
  };
  const calendars: RoomCalendar[] | null = listed && [
    ...listed.map((calendar) => ({ ...entry(calendar.id), id: calendar.id, listed: true, primary: calendar.primary === true, selected: chosen.has(calendar.id), summary: calendar.summary })),
    // A ticked calendar no longer on the list, with no name beyond its ID.
    ...[...chosen]
      .filter((id) => !listed.some((calendar) => calendar.id === id))
      .map((id) => ({ ...entry(id), id, listed: false, primary: false, selected: true, summary: "" })),
  ];

  if (tickedReads.some((read) => !read.events)) return { calendars, times: null };
  // The ticked calendars' times as the send reads them, one busy rule over all of them.
  return { calendars, times: timesOf(tickedReads.flatMap((read) => read.events!), participant.commitments) };
}

// The grid of a room meeting's Google member, or null for any other request.
// Before they send, it reads their calendar with this request's own grant:
// the saved choice's times (busy, events, fingerprint, from the ticked
// calendars alone) and their calendar list with each calendar's events
// (readOwnCalendars); signal is the page's request, so a page that left stops
// the reads. Without the titles cookie the list's events carry times only, as
// the grid's do (the owner kept that on 2026-12-02). With titles
// (the browser holds the member's titles cookie, which the route checks), the
// events carry their titles for this member's own page, and without, they
// carry none and the calendar is read with none. Once done, it shows what
// they sent, which holds no title, and reads nothing.
export async function readRoomAnswerView(
  q: Queryable,
  deps: GroupReviewDependencies,
  requestId: string,
  options: { readonly titles?: boolean; readonly signal?: AbortSignal } = {},
): Promise<RoomAnswerView | null> {
  const group = await groupOfRequest(q, requestId);
  const participant = group ? await readParticipant(q, requestId) : null;
  if (!group || !participant || participant.state !== "gathering" || !(await roomBound(q, group.id))) return null;
  const progress = await roomProgress(q, group);
  const named = Boolean(options.titles);

  if (participant.done_at) {
    const stored = await storedTimes(q, requestId);
    return {
      busy: isoSpans(mergeSpans(stored.calendar)),
      calendar: "read",
      calendars: null,
      done: true,
      events: [],
      fingerprint: null,
      named: false,
      progress,
      unavailable: isoSpans(stored.stated),
    };
  }
  try {
    const { calendars, times } = await readOwnCalendars(q, deps, group, participant, named, options.signal);
    if (!times) {
      // A ticked calendar cannot be read now: the list stays, so it can be unticked.
      return { busy: [], calendar: "unavailable", calendars, done: false, events: [], fingerprint: null, named, progress, unavailable: [] };
    }
    return {
      busy: calendarSpans(times),
      calendar: "read",
      calendars,
      done: false,
      // One busy rule over all the ticked calendars, as the send stores them.
      events: roomEvents(times, { titles: named }),
      fingerprint: fingerprintOf(times),
      named,
      progress,
      unavailable: [],
    };
  } catch (error) {
    // A member who signed in with Google but left Calendar off paints their
    // times by hand, as a member without Google does: the grid opens with no
    // calendar times, and its fingerprint is that of none (2026-12-11).
    if (calendarRequired(error)) {
      return { busy: [], calendar: "missing", calendars: null, done: false, events: [], fingerprint: fingerprintOf([]), named: false, progress, unavailable: [] };
    }
    return { busy: [], calendar: "unavailable", calendars: null, done: false, events: [], fingerprint: null, named: false, progress, unavailable: [] };
  }
}

function calendarRequired(error: unknown) {
  return error instanceof CommandError && error.reason === "calendar_required";
}

// The times a first send stores before the painted ones: the calendar's, or
// none for a member without a Calendar grant (they painted every time by hand).
async function sendTimes(tx: Queryable, deps: GroupReviewDependencies, group: GroupRow, participant: Parameters<typeof listTimes>[3]): Promise<ListedTime[]> {
  try {
    return await listTimes(tx, deps, group, participant);
  } catch (error) {
    if (calendarRequired(error)) return [];
    throw error;
  }
}

export const roomAnswerInput = z
  .object({
    // The fingerprint of the busy times shown; null when changing an answer
    // already sent.
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
    // The extra times painted as ones the member cannot make.
    unavailable: roomSpansInput,
    // The calendar events shown that the member marked as times they can
    // make, each by its start and end; only the first send takes any. Any
    // other key an entry carries (a page from before or after a deploy may
    // send the whole event, titles included) is dropped, never kept.
    free: z.array(z.object({ end: z.iso.datetime({ offset: true }), start: z.iso.datetime({ offset: true }) })).max(MAX_FREED_EVENTS).optional(),
  })
  .strict();

// request.group.room_answer: **이대로 보내기** on the grid, and every later
// change until the close. The first send reads the calendar again, before any
// row is locked (a member without a Calendar grant has none), and must find
// the busy times shown (their fingerprint); it
// stores them less the events the member marked as free, each of which must
// be one of the events shown. A later one changes only the painted times, at
// most once every EDIT_INTERVAL_SECONDS, and frees nothing: the calendar is
// not read again, so there is no event left to name. The last place taken closes the meeting, as the
// review's confirmation does.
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
      // Everything slow happens before a lock: the painted spans, the
      // calendar read on the first send, and the refusal of a change too soon.
      const painted = checkedSpans(context.input.unavailable, seen);
      const freed = new Set((context.input.free ?? []).map((span) => spanKey(Date.parse(span.start), Date.parse(span.end))));
      let times: ListedTime[] | null = null;
      if (!answering.done_at) {
        if (!context.input.fingerprint) throw new CommandError("stale_revision", { reason: "group_review_changed" });
        const listed = await sendTimes(tx, deps, seen, answering);
        if (fingerprintOf(listed) !== context.input.fingerprint) throw new CommandError("stale_revision", { reason: "group_review_changed" });
        // Every freed event is one of the calendar events shown.
        const shown = new Set(listed.filter((time) => time.source === "calendar").map((time) => spanKey(time.startAt, time.endAt)));
        if ([...freed].some((key) => !shown.has(key))) throw new CommandError("invalid_input");
        times = listed.filter((time) => time.source !== "calendar" || !freed.has(spanKey(time.startAt, time.endAt)));
      } else {
        // The page that names an event still shows the grid from before the
        // first send (a lost response, another tab): it reads the answer again.
        if (freed.size > 0) throw new CommandError("stale_revision", { reason: "group_review_changed" });
        await assertNotChangedRecently(tx, answering.request_id);
      }

      return boundedWait(tx, async () => {
        // The group, then the request, then its answers: closeGroup's order.
        const group = await groupOfRequest(tx, context.resourceId, { lock: true });
        assertIdentified(await lockOpenParticipation(tx, context.resourceId));
        const participant = await readParticipant(tx, context.resourceId, { lock: true });
        if (!group || !participant || group.state !== "collecting") throw new CommandError("request_closed");

        const first = !participant.done_at;
        if (first) {
          if (!times) throw new CommandError("stale_revision", { reason: "group_review_changed" });
          if ((await seatedCount(tx, group.id)) >= group.participant_limit) throw new CommandError("request_closed");
          // Each time keeps its own source (a room meeting takes no stated
          // commitments, since its participants are never asked the question).
          // A meeting with no host keeps no place: it checks no travel and
          // offers none (group-chat-scheduling design 12), unless its call
          // named its place, when its events' places check the trips to it (design 24).
          const noHost = group.host_account_id === null;
          const keepPlaces = !noHost || group.place !== null;
          await insertTimes(
            tx,
            participant.request_id,
            times.map((time) => ({ allDay: time.allDay, end: time.endAt, place: keepPlaces ? time.place : null, source: time.source, start: time.startAt })),
          );
          await tx`
            update app.group_participants set answered_at = coalesce(answered_at, now()), done_at = now(), updated_at = now()
            where request_id = ${participant.request_id}
          `;
          // Its calendar is read only at this send: nothing reads it again
          // (changes edit only the stored times, and the close reads none), so
          // a meeting with no host gives up the calendar grant now.
          // With a place or without one: the places were taken from this read.
          if (noHost) await revokeRequestGrants(tx, participant.request_id, ["calendar"]);
        } else {
          await assertNotChangedRecently(tx, participant.request_id);
          await tx`update app.group_participants set updated_at = now() where request_id = ${participant.request_id}`;
        }
        await replaceStated(tx, participant.request_id, painted);

        const seated = first && (await seatedCount(tx, group.id)) >= group.participant_limit ? await closeGroup(tx, group.id) : false;
        // The room hears how many are done; once everyone answered, painted
        // answers among them, the meeting closes (D16, design 28).
        const closed = seated || (first && (await roomMemberFinished(tx, group.id)) === "closed");
        const now = closed ? await readGroup(tx, group.id) : group;
        return { closed, done: true as const, progress: await roomProgress(tx, now ?? group) };
      });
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

/**
 * The terms and done count of the room meeting whose participant this request
 * is, whether they are done, and the shared link's path with the query that
 * keeps it from sending the browser back here (for someone else at the same
 * browser); null for any other request.
 */
export async function roomOfRequest(q: Queryable, requestId: string, keys: readonly TokenKey[]) {
  const group = await groupOfRequest(q, requestId);
  if (!group || !(await roomBound(q, group.id))) return null;
  const participant = await readParticipant(q, requestId);
  const token = openGroupToken(keys, group);
  return {
    done: Boolean(participant?.done_at),
    otherAccountPath: `/g/${token}?other=1`,
    progress: await roomProgress(q, group),
    terms: await roomTerms(q, group),
    // The shared link's token, so the member's own page can continue with Google again (the titles' way back).
    token,
  };
}

// ---------------------------------------------------------------------------
// One browser, one answer (where the browser says which it is)
//
// A browser that answered with Google gets ROOM_GOOGLE_COOKIE on the link's
// path, and the link then offers it no painting and the paint route refuses
// it. A browser that painted gets a marker named for the meeting on the
// Google consent's path, and its Google return then adds no participation.
// Neither proves who is at the keyboard: another browser or profile, a
// private window, cleared cookies or a client that drops them looks like
// another person, and can add one answer each way.

function cookie(name: string, value: string, path: string, origin: string, seconds = PAINT_COOKIE_SECONDS) {
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  return `${name}=${value}; Path=${path}; Max-Age=${seconds}; HttpOnly; SameSite=Lax${secure}`;
}

function paintedCookieName(groupId: string) {
  return `${PAINTED_COOKIE_PREFIX}${createHash("sha256").update(`room-painted:${groupId}`, "utf8").digest("hex").slice(0, 16)}`;
}

function cookieValue(cookieHeader: string | null, name: string) {
  return parseCookieHeader(cookieHeader ?? "").find((entry) => entry.name === name)?.value;
}

/** Whether this browser painted an answer for the room meeting of this draft, so its Google return must not add another. */
export async function paintedOnThisBrowser(q: Queryable, requestId: string, cookieHeader: string | null) {
  const group = await groupOfRequest(q, requestId);
  if (!group || !cookieValue(cookieHeader, paintedCookieName(group.id))) return false;
  return roomBound(q, group.id);
}

/**
 * The cookies a Google return sets for this request's room meeting, none for
 * any other request: the marker, which holds the member's own booking
 * identifier (the participation that answers, which for a returning member is
 * not the draft the return started), or "1" when there is none to name; and,
 * with an identifier, the titles cookie for that member's own grid.
 */
export async function roomGoogleCookies(q: Queryable, keys: readonly TokenKey[], requestId: string, origin: string, bookingId: () => Promise<string | null> = async () => null) {
  const group = await groupOfRequest(q, requestId);
  if (!group || !(await roomBound(q, group.id))) return [];
  const own = await bookingId();
  const marker = cookie(ROOM_GOOGLE_COOKIE, own ?? "1", `/g/${openGroupToken(keys, group)}`, origin);
  return own ? [marker, roomTitlesCookie(keys[0]!, own, origin)] : [marker];
}

// The own link of the Google member this browser is, by its ROOM_GOOGLE_COOKIE:
// the booking identifier of an open, identified participation in this very
// meeting, or null. The shared link sends such a browser straight to its own
// answer, so a member who already continued with Google is not asked to again
// (#552). The identifier is the link's credential, looked up by hash as on the
// booking page; one of another meeting, a closed or withdrawn participation, a
// painted answer or the old marker "1" names nothing.
export async function roomMemberLink(q: Queryable, group: Pick<GroupRow, "id">, value: string | undefined) {
  const link = value ? await findRequestByBookingId(q, value) : null;
  if (!link || link.expired) return null;
  const [own] = await q<{ id: string }[]>`
    select id from app.requests
    where id = ${link.requestId} and group_meeting_id = ${group.id} and closed_at is null and state <> 'draft'
      and edit_token_hash is null
  `;
  return own ? value!.toLowerCase() : null;
}

// ---------------------------------------------------------------------------
// Painted without Google: the shared link itself

/** The edit token a cookie value holds, or null for anything else. */
export function paintToken(value: string | undefined) {
  return value && EDIT_TOKEN.test(value) ? value : null;
}

export function paintTokenOf(cookieHeader: string | null) {
  return paintToken(cookieValue(cookieHeader, PAINT_COOKIE));
}

// A typed address for the meeting's invitation (design 20): none when empty;
// otherwise the repository's email check, as the identify step takes one
// (z.email(), at most 320 characters), trimmed and with its domain in lower
// case. Anything else is refused.
export function paintedEmail(value: string | undefined) {
  const text = value?.trim() ?? "";
  if (!text) return null;
  if (!z.email().max(320).safeParse(text).success) throw new CommandError("invalid_input", { reason: "painted_email_invalid" });
  const at = text.lastIndexOf("@");
  return `${text.slice(0, at)}@${text.slice(at + 1).toLowerCase()}`;
}

// A typed name as the host will read it: cleaned of control, format and
// separator characters (roomText), at most NAME_LIMIT characters, and never
// one that reads as a link; anything else is refused.
export function paintedName(value: string) {
  const name = roomText(value);
  if (!name || Array.from(name).length > NAME_LIMIT || linkLike(name)) throw new CommandError("invalid_input", { reason: "painted_name_invalid" });
  return name;
}

// The painted answer this device holds in the meeting, or null.
export async function readPaintedAnswer(q: Queryable, group: GroupRow, token: string | null): Promise<RoomPaintedAnswer | null> {
  if (!token) return null;
  const [row] = await q<{ contact_email: string | null; id: string; requester_name: string }[]>`
    select id, requester_name, contact_email from app.requests
    where group_meeting_id = ${group.id} and edit_token_hash = ${hashEditToken(token)} and closed_at is null
  `;
  if (!row) return null;
  const range = groupRange(group);
  const { stated } = await storedTimes(q, row.id);
  return {
    answerId: row.id,
    available: isoSpans(complementSpans(stated, range.start.getTime(), range.end.getTime())),
    email: row.contact_email,
    name: row.requester_name,
  };
}

export const paintInput = z
  .object({
    // Cleaned and checked by paintedName.
    name: z.string().max(200),
    // An address for the meeting's invitation, checked by paintedEmail;
    // empty or absent keeps none, so a change can clear it.
    email: z.string().max(400).optional(),
    // The times painted as ones the member can make.
    available: roomSpansInput.min(1),
    // The answer the page showed as this device's own, when changing it.
    answer: z.uuid().optional(),
  })
  .strict();

type PaintOutcome = { readonly answerId: string; readonly token: string | null; readonly progress: RoomProgress; readonly created: boolean };

// Saves a painted answer. The spans and the name are checked, the gaps found
// and the device's own answer looked up before the meeting's row is locked;
// then, within LOCK_WAIT, the device's own answer, found by its edit token, is
// changed (at most once every EDIT_INTERVAL_SECONDS), or a device with none
// adds one with a new token, while the meeting has fewer painted answers than
// people and the network is under PAINTED_PER_SOURCE_HOST_DAY for this host,
// or for this organizer when the meeting has no host.
// Naming an answer the device does not hold, or painting from a browser that
// answered with Google, changes nothing.
export async function savePaintedAnswer(
  tx: Transaction,
  options: {
    readonly group: GroupRow;
    readonly input: z.infer<typeof paintInput>;
    readonly token: string | null;
    readonly answeredWithGoogle: boolean;
    readonly source: string;
    readonly tokenKey: TokenKey;
  },
): Promise<PaintOutcome> {
  if (options.answeredWithGoogle) throw new CommandError("forbidden", { reason: "answered_with_google" });
  const name = paintedName(options.input.name);
  const email = paintedEmail(options.input.email);
  const range = groupRange(options.group);
  const unavailable = complementSpans(checkedSpans(options.input.available, options.group), range.start.getTime(), range.end.getTime());

  const held = options.token ? hashEditToken(options.token) : null;
  const [mine] = held
    ? await tx<{ id: string }[]>`
        select id from app.requests
        where group_meeting_id = ${options.group.id} and edit_token_hash = ${held} and closed_at is null
      `
    : [];
  if (options.input.answer) {
    const [named] = await tx<{ edit_token_hash: string }[]>`
      select edit_token_hash from app.requests
      where id = ${options.input.answer} and group_meeting_id = ${options.group.id} and closed_at is null and edit_token_hash is not null
    `;
    if (!named || !held || !sameHash(named.edit_token_hash, held)) throw new CommandError("forbidden", { reason: "painted_answer_not_yours" });
  }
  if (mine) await assertNotChangedRecently(tx, mine.id);

  return boundedWait(tx, async () => {
    const group = await readGroup(tx, options.group.id, { lock: true });
    if (!group || group.state !== "collecting") throw new CommandError("request_closed");
    if ((await seatedCount(tx, group.id)) >= group.participant_limit) throw new CommandError("request_closed");
    if (group.host_account_id !== null && !(await hostAcceptsRequests(tx, group.host_account_id))) throw new CommandError("request_closed");

    if (mine) {
      const [still] = await tx<{ id: string }[]>`select id from app.requests where id = ${mine.id} and closed_at is null for update`;
      if (!still) throw new CommandError("request_closed");
      await assertNotChangedRecently(tx, mine.id);
      await tx`
        update app.requests set requester_name = ${name}, contact_email = ${email}, revision = revision + 1, updated_at = now()
        where id = ${mine.id}
      `;
      await tx`update app.group_participants set updated_at = now() where request_id = ${mine.id}`;
      await replaceStated(tx, mine.id, unavailable);
      return { answerId: mine.id, created: false, progress: await roomProgress(tx, group), token: null };
    }

    // A meeting takes as many painted answers as it has people. Since design 28
    // the close comes first (painted answers count as done), so this guards a
    // meeting left collecting with done at the number from before that change.
    const [painted] = await tx<{ count: number }[]>`
      select count(*)::int as count from app.requests where group_meeting_id = ${group.id} and edit_token_hash is not null and closed_at is null
    `;
    if ((painted?.count ?? 0) >= group.participant_limit) throw new CommandError("request_closed", { reason: "painted_answers_full" });
    await admitCreation(tx, options.source, NETWORK_CREATION_LIMITS);
    // Under the source's creation lock admitCreation holds. A meeting with no
    // host is counted by its organizer, the key its creations carry.
    const [fromSource] = group.host_account_id
      ? await tx<{ count: number }[]>`
          select count(*)::int as count from app.request_creations
          where source_hash = ${options.source} and host_account_id = ${group.host_account_id} and created_at > now() - interval '24 hours'
        `
      : await tx<{ count: number }[]>`
          select count(*)::int as count from app.request_creations
          where source_hash = ${options.source} and organizer_hash = ${group.organizer_hash} and created_at > now() - interval '24 hours'
        `;
    if ((fromSource?.count ?? 0) >= PAINTED_PER_SOURCE_HOST_DAY) throw new CommandError("rate_limited");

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
      organizerHash: group.organizer_hash,
      language: group.language,
      sourceHash: options.source,
      timezone: group.timezone,
      tokenKey: options.tokenKey,
    });
    // Identified at once with the typed name and any typed address, never
    // confirmed: no grant, and no expiry while the meeting collects, as for
    // any participant.
    await tx`
      update app.requests
      set state = 'gathering', requester_name = ${name}, contact_email = ${email}, edit_token_hash = ${hashEditToken(token)},
          identified_at = now(), identity_requested_at = now(), calendar_settled_at = now(),
          expires_at = ${GROUP_OPEN_EXPIRY}, revision = revision + 1, updated_at = now()
      where id = ${requestId}
    `;
    await tx`
      update app.group_participants set answered_at = now(), done_at = now(), updated_at = now() where request_id = ${requestId}
    `;
    await replaceStated(tx, requestId, unavailable);
    // The answer that brings the done count to the number closes the meeting (design 28).
    const closed = (await roomMemberFinished(tx, group.id)) === "closed";
    return { answerId: requestId, created: true, progress: await roomProgress(tx, closed ? ((await readGroup(tx, group.id)) ?? group) : group), token };
  });
}

export type RoomRouteDependencies = AppOrigins & {
  readonly db: Database;
  readonly tokenKey: () => TokenKey;
};

export function roomRouteDependenciesFromEnvironment(): RoomRouteDependencies {
  return { ...appOriginsFromEnvironment(), db: database(), tokenKey: tokenKeyFromEnvironment };
}

// What happened to a painted answer, for product analytics as commands report
// theirs: the outcome and any refusal, never the edit token, the name or the
// times. The subject is the meeting, by a hash of its ID.
function paintEvent(groupId: string, properties: Readonly<Record<string, string | null>>, failed: boolean) {
  captureServerEvent({
    event: failed ? "command_failed" : ROOM_PAINT_OPERATION,
    properties: failed ? { actor_kind: "room_painter", operation: ROOM_PAINT_OPERATION, ...properties } : properties,
    subject: { id: groupId, kind: "anonymous", scope: "group_meeting" },
  });
}

const RETRY_AFTER = { "retry-after": String(EDIT_INTERVAL_SECONDS) };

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
    const cookies = request.headers.get("cookie");
    try {
      const outcome = await deps.db.begin((tx) =>
        savePaintedAnswer(tx, {
          answeredWithGoogle: cookieValue(cookies, ROOM_GOOGLE_COOKIE) !== undefined,
          group,
          input: body.data,
          source: sourceHash(tokenKey, request),
          token: paintTokenOf(cookies),
          tokenKey,
        }),
      );
      paintEvent(group.id, { outcome: outcome.created ? "created" : "changed" }, false);
      const headers = new Headers(REQUESTER_HEADERS);
      if (outcome.token) {
        headers.append("set-cookie", cookie(PAINT_COOKIE, outcome.token, `/g/${groupToken}`, origin));
        headers.append("set-cookie", cookie(paintedCookieName(group.id), "1", PAINTED_COOKIE_PATH, origin));
      }
      return Response.json({ answerId: outcome.answerId, progress: outcome.progress }, { headers });
    } catch (error) {
      if (!(error instanceof CommandError)) throw error;
      paintEvent(group.id, { category: error.category, reason: error.reason ?? null }, true);
      switch (error.reason) {
        case "painted_answer_not_yours":
          return requesterJson({ code: "not_your_answer", error: "This answer can be changed only from the device that sent it." }, 403);
        case "answered_with_google":
          return requesterJson({ code: "answered_with_google", error: "This browser already answered with Google." }, 409);
        case "painted_answers_full":
          return requesterJson({ code: "painted_full", error: "This meeting takes no more painted answers." }, 409);
        case "painted_name_invalid":
          return requesterJson({ code: "invalid_name", error: "Type a name without links." }, 400);
        case "painted_email_invalid":
          return requesterJson({ code: "invalid_email", error: "Type an email address, or leave it empty." }, 400);
        case "answer_changed_recently":
          return Response.json({ code: "too_soon", error: "Wait a moment before changing the answer again." }, { headers: { ...REQUESTER_HEADERS, ...RETRY_AFTER }, status: 429 });
        case "answer_busy":
          return Response.json({ code: "busy", error: "Many answers are arriving at once. Try again." }, { headers: { ...REQUESTER_HEADERS, ...RETRY_AFTER }, status: 503 });
      }
      if (error.category === "rate_limited") return requesterJson({ code: "rate_limited", error: "Too many new answers right now. Try again later." }, 429);
      if (error.category === "invalid_input") return requesterJson({ code: "invalid_request", error: "Paint times inside the meeting's dates." }, 400);
      return requesterJson({ code: "group_closed", error: "This group meeting is no longer taking answers." }, 409);
    }
  };
}

// POST /api/requests/{bookingId}/room-sign-out: **이 브라우저에서 로그아웃** on a
// Google member's own page (the owner's call of 2026-12-02, for a browser
// several people use). Same-origin only. It expires the browser's two room
// cookies for that answer with the names, paths and attributes they were set
// with (the titles cookie on the answer's view, the marker on the meeting's
// shared link) and sends the browser to the shared link, which then shows its
// two choices again. The answer, its grant and its times stay as they are;
// the member comes back by continuing with Google again. A painted answer's
// cookie is not touched.
export function createRoomSignOutHandler(load: () => RoomRouteDependencies = roomRouteDependenciesFromEnvironment) {
  return async (request: Request, context: { readonly params: Promise<{ readonly bookingId: string }> }) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: false });
    if (refused) return refused;
    const origin = requestAppOrigin(request, deps)!;
    const bookingId = (await context.params).bookingId.toLowerCase();
    if (!/^[0-9a-f-]{36}$/.test(bookingId)) return requesterJson({ code: "not_found", error: "This link is not valid." }, 404);

    const headers = new Headers(REQUESTER_HEADERS);
    headers.append("set-cookie", cookie(ROOM_TITLES_COOKIE, "", `/api/requests/${bookingId}/room-answer`, origin, 0));
    const link = await findRequestByBookingId(deps.db, bookingId);
    const group = link ? await groupOfRequest(deps.db, link.requestId) : null;
    if (group && (await roomBound(deps.db, group.id))) {
      const token = openGroupToken([deps.tokenKey()], group);
      headers.append("set-cookie", cookie(ROOM_GOOGLE_COOKIE, "", `/g/${token}`, origin, 0));
      headers.set("location", `${origin}/g/${token}`);
    } else {
      headers.set("location", `${origin}/`);
    }
    return new Response(null, { headers, status: 303 });
  };
}
