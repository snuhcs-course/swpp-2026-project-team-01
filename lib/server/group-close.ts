import { randomUUID } from "node:crypto";
import type { ConfirmedSettings } from "../contracts/setup";
import { buildEventPayload, eventIdFor } from "./calendar-events";
import { type ChannelLanguage, hostConversationLanguage } from "./channel-language";
import { googleMeetLink, locale, PAINTED_NAME, ROOM_LINES, type RoomOption, type RoomReason, roomTimeText } from "./channel-texts";
import { database, type Database, type Transaction } from "./database";
import { type BusyInterval, evaluateFeasibility, legQueryKey, localParts, normalizeBusy, travelQueries } from "./feasibility";
import {
  type CalendarEvent,
  type CreatedEvent,
  GOOGLE_REQUEST_TIMEOUT_MS,
  type GoogleCalendarConfig,
  googleCalendarConfigFromEnvironment,
  type HostCalendar,
  openHostCalendar,
} from "./google-calendar";
import { emailMeetingHolds } from "./email-meeting-holds";
import { enqueueGroupInvitations, type GroupInvitee, groupMeetingUid } from "./group-invitations";
import { ACTIVE_PARTICIPANT, doneCount, type GroupRow, groupUrl, openGroupToken, readGroup, roomBound } from "./group-meetings";
import { findGroupOptions, type GroupOption, type GroupSearch, hostlessRules, mealHours, OPTIONS_SHOWN, type PlaceRef, withinMeal } from "./group-options";
import { groupRange } from "./group-participants";
import { hostPlaces, hostRulesOf } from "./evaluation";
import { activeBindingOfHost, bindingRecipient } from "./imessage-links";
import { recordOutbound } from "./imessage-outbox";
import { type JobHandler, publishJob } from "./jobs";
import { alertScheduleConfirmed } from "./ops-alerts";
import { endRoomBinding, lockRoomOf, postRoomLine, type RoomPostKeys, roomBindingOf, roomOrganizerName } from "./kakaotalk-room-posts";
import { placeBetween, type PlaceLookupConfig, placeLookupConfigFromEnvironment } from "./place-lookup";
import { closeRequest, GROUP_LAPSE_JOB } from "./request-lifecycle";
import { requestRef } from "./request-ref";
import { endpointHasher, estimateTravel, type RoutesConfig, routesConfigFromEnvironment } from "./routes-client";
import { type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// A closed group meeting (group-scheduling design 5 and 6). The group_close job
// reads the host's conflict calendars, finds the options over the host and the
// done participants' confirmed times (group-options.ts), keeps them in
// group_meeting_options and sends the host's linked conversation one message
// with the first OPTIONS_SHOWN. The host asks for more, or names one; naming
// one reads the host's calendars again for it (never a participant's), books
// one event in the host's booking destination with every done participant as
// an attendee (Google sends the invitations) and closes the participant
// requests as booked. A painted answer's typed address is never on that
// event: the service emails it its own invitation instead
// (group-chat-scheduling design 20). The event ID is derived from the group's
// ID, so a repeated choice cannot make a second event (groupEventId). A closed group
// whose done participants all left ends as cancelled with one notice to the
// host (the group_lapse job, group-scheduling-follow-ups design 4).
//
// A meeting started from a KakaoTalk group (group-chat-scheduling design 5
// and 6) also tells its room, while the room's binding is live: the same
// options with the same numbers when it closes and when the host asks for more
// (only there for a host with no linked conversation), with how many of the
// done participants can make each from three done up and never who cannot;
// and one confirmation when it is booked, whoever chose. Booking, and the
// lapse of a closed meeting, end the binding.
//
// A meeting with no host (group-chat-scheduling design 12) has no host half:
// its options come from the done participants' stored times alone, within
// the room grid's hours, as times with no place (hostlessSearch); they go
// only to its room; and its organizer's confirmation is recorded as booked
// with no Google call and no event (bookWithNoHost), and since design 20 the
// service emails each done participant with an address one invitation
// (group-invitations.ts).

export type GroupCloseDependencies = {
  readonly db: Database;
  readonly tokenKeys: readonly TokenKey[];
  readonly calendar: GoogleCalendarConfig;
  readonly routes: RoutesConfig;
  readonly places: PlaceLookupConfig;
  readonly now?: () => number;
  // The canonical origin a room's confirmation links its calendar file on.
  readonly origin?: string;
};

export function groupCloseDependenciesFromEnvironment(): GroupCloseDependencies {
  return {
    calendar: googleCalendarConfigFromEnvironment(),
    db: database(),
    origin: appOrigin(),
    places: placeLookupConfigFromEnvironment(),
    routes: routesConfigFromEnvironment(),
    tokenKeys: [tokenKeyFromEnvironment()],
  };
}

type HostContext = {
  readonly settings: ConfirmedSettings;
  readonly hostEmail: string | null;
};

async function hostContext(tx: Transaction | Database, hostAccountId: string): Promise<HostContext | null> {
  const [row] = await tx<{ host_email: string | null; settings: ConfirmedSettings | null }[]>`
    select s.settings, (select email from app.google_identities g where g.host_account_id = a.id) as host_email
    from app.host_accounts a left join app.host_settings s on s.host_account_id = a.id
    where a.id = ${hostAccountId} and a.status = 'active'
  `;
  return row?.settings ? { hostEmail: row.host_email, settings: row.settings } : null;
}

// The search's host half: their rules, busy time over the range, bookings and
// whether Meet can be created. Participants are added by the caller.
async function hostSearch(
  tx: Transaction | Database,
  deps: GroupCloseDependencies,
  group: GroupRow & { readonly host_account_id: string },
  host: HostContext,
): Promise<Omit<GroupSearch, "participants">> {
  const hash = endpointHasher(deps.tokenKeys[0]!);
  const range = groupRange(group);
  const calendar = await openHostCalendar({ config: deps.calendar, db: tx, tokenKeys: deps.tokenKeys }, group.host_account_id);
  const events: CalendarEvent[] = [];
  // The group's own event is never the host's busy time: a choice whose write
  // landed late must still be found and recorded, not refused as a conflict.
  const own = eventIdFor(group.id);
  for (const entry of host.settings.conflictCalendars) {
    events.push(...(await calendar.listEvents(entry.id, range)).filter((event) => !event.id.startsWith(own)));
  }
  let meetAvailable = false;
  try {
    meetAvailable = (await calendar.conferenceSolutionTypes(host.settings.bookingCalendar.id)).includes("hangoutsMeet");
  } catch {
    meetAvailable = false;
  }
  const bookings = await tx<{ event_id: string; start_at: Date }[]>`
    select event_id, start_at from app.bookings
    where host_account_id = ${group.host_account_id} and state in ('reserved', 'dispatching', 'confirmed')
      and end_at > ${range.start} and start_at < ${range.end}
  `;
  const now = new Date((deps.now ?? Date.now)());
  return {
    bookedStarts: bookings.map((row) => row.start_at.getTime()),
    durationMinutes: group.duration_minutes,
    host: hostRulesOf(host.settings, hash),
    hostBusy: [
      ...normalizeBusy(events, {
        bookedEventIds: new Set(bookings.map((row) => row.event_id)),
        endpointKey: hash,
        noteExclusions: host.settings.noteExclusions,
        selfEmail: host.hostEmail,
        timezone: host.settings.timezone,
      }),
      // An email meeting being booked holds its time before its event exists (host-email-cc design 5).
      ...(await emailMeetingHolds(tx, group.host_account_id, range))
        .filter((entry) => !entry.eventId || !events.some((event) => event.id === entry.eventId))
        .map((entry) => entry.busy),
    ].sort((a, b) => a.start - b.start),
    hostPlaces: hostPlaces(host.settings).map((text): PlaceRef => ({ key: hash(text), text })),
    meetAvailable,
    now,
    range: { end: range.end, start: new Date(Math.max(range.start.getTime(), now.getTime())) },
    timezone: group.timezone,
  };
}

type ParticipantRecord = {
  readonly request_id: string;
  readonly name: string;
  // Null for a painted answer of a room meeting that left no email, which is
  // not invited (group-chat-scheduling D15); a painted answer's typed address
  // otherwise (design 20).
  readonly email: string | null;
  // A painted answer: its address, if any, was typed, never verified.
  readonly painted: boolean;
  readonly timezone: string | null;
  readonly usual_place: string | null;
  readonly travel_mode: "driving" | "transit" | "walking" | null;
  readonly preferred_hours: readonly { readonly start: string; readonly end: string }[];
};

async function doneParticipants(tx: Transaction | Database, groupId: string) {
  return tx<ParticipantRecord[]>`
    select p.request_id, r.requester_name as name, r.contact_email as email, r.edit_token_hash is not null as painted,
           r.details ->> 'timezone' as timezone, p.usual_place, p.travel_mode, p.preferred_hours
    from app.group_participants p join app.requests r on r.id = p.request_id
    where r.group_meeting_id = ${groupId} and ${tx.unsafe(ACTIVE_PARTICIPANT)}
    order by p.done_at, p.request_id
  `;
}

// A participant's confirmed unavailable times as the engine's busy time: a
// calendar event's stored place anchors their trips; a time without one is
// taken to be at their usual place.
async function participantBusy(tx: Transaction | Database, requestId: string, hash: (text: string) => string): Promise<BusyInterval[]> {
  const rows = await tx<{ all_day: boolean; ends_at: Date; place: string | null; starts_at: Date }[]>`
    select starts_at, ends_at, all_day, place from app.group_unavailable_times where request_id = ${requestId} order by starts_at
  `;
  return rows.map((row) => ({
    allDay: row.all_day,
    end: row.ends_at.getTime(),
    endpoint: row.place ? { key: hash(row.place), kind: "place" as const, text: row.place } : { kind: "unknown" as const, reason: "no_location" as const },
    meeting: false,
    start: row.starts_at.getTime(),
  }));
}

function estimator(deps: GroupCloseDependencies, now: Date) {
  return (queries: Parameters<typeof estimateTravel>[1]) => estimateTravel({ config: deps.routes, db: deps.db }, queries, { now });
}

// The search's half for a meeting with no host: the grid's hours as its
// rules, and no busy time, booking, place or Meet of anyone's; in person at
// the meeting's own place when its call named one (design 24).
function hostlessSearch(deps: GroupCloseDependencies, group: GroupRow, hash: (text: string) => string): Omit<GroupSearch, "participants"> {
  const range = groupRange(group);
  const now = new Date((deps.now ?? Date.now)());
  const rules = hostlessRules(group.timezone);
  return {
    bookedStarts: [],
    durationMinutes: group.duration_minutes,
    host: group.place ? { ...rules, meetingMode: "in_person" } : rules,
    hostBusy: [],
    hostPlaces: [],
    meetAvailable: false,
    now,
    range: { end: range.end, start: new Date(Math.max(range.start.getTime(), now.getTime())) },
    meetingPlace: group.place ? { key: hash(group.place), text: group.place } : null,
    timezone: group.timezone,
    unplaced: true,
  };
}

export async function computeGroupOptions(tx: Transaction | Database, deps: GroupCloseDependencies, group: GroupRow): Promise<GroupOption[]> {
  const hostAccountId = group.host_account_id;
  const host = hostAccountId ? await hostContext(tx, hostAccountId) : null;
  if (hostAccountId && !host) return [];
  const hash = endpointHasher(deps.tokenKeys[0]!);
  const found = hostAccountId && host ? await hostSearch(tx, deps, { ...group, host_account_id: hostAccountId }, host) : hostlessSearch(deps, group, hash);
  // A purpose that names a meal keeps the options in its hours.
  const base = { ...found, host: { ...found.host, weeklyWindows: withinMeal(found.host.weeklyWindows, mealHours(group.purpose)) } };
  const participants = [];
  for (const row of await doneParticipants(tx, group.id)) {
    participants.push({
      busy: await participantBusy(tx, row.request_id, hash),
      painted: row.painted,
      preferredHours: row.preferred_hours,
      requestId: row.request_id,
      timezone: row.timezone ?? group.timezone,
      travelMode: row.travel_mode,
      usualPlace: row.usual_place ? { key: hash(row.usual_place), text: row.usual_place } : null,
    });
  }
  return findGroupOptions(
    { ...base, participantPlaces: !(await roomBound(tx, group.id)), participants },
    { between: (places) => placeBetween(deps.places, places), estimate: estimator(deps, base.now), hash },
  );
}

// ---------------------------------------------------------------------------
// The host's messages

export type StoredOption = {
  readonly position: number;
  readonly mode: GroupOption["mode"];
  readonly place: string | null;
  readonly start: Date;
  readonly end: Date;
  readonly missing: readonly string[];
  // For each of missing, whether that participant painted their times
  // without Google, so the host reads the name as typed, not verified.
  readonly missingPainted?: readonly boolean[];
  // No trip of those who answered with Google, at least ROOM_COUNT_MINIMUM
  // of them, is too long or unestimated (design 24).
  readonly travelChecked?: boolean;
};

export async function readOptions(q: Transaction | Database, groupId: string): Promise<StoredOption[]> {
  const rows = await q<{ ends_at: Date; missing: string[] | null; missing_painted: boolean[] | null; mode: StoredOption["mode"]; place: string | null; position: number; starts_at: Date; travel_checked: boolean }[]>`
    select o.position, o.mode, o.place, o.starts_at, o.ends_at, o.travel_checked,
           (select array_agg(r.requester_name order by r.requester_name, r.id) from app.requests r where r.id = any(o.missing_request_ids)) as missing,
           (select array_agg(r.edit_token_hash is not null order by r.requester_name, r.id) from app.requests r where r.id = any(o.missing_request_ids)) as missing_painted
    from app.group_meeting_options o where o.group_meeting_id = ${groupId} order by o.position
  `;
  return rows.map((row) => ({
    end: row.ends_at,
    missing: row.missing ?? [],
    missingPainted: row.missing_painted ?? [],
    mode: row.mode,
    place: row.place,
    position: row.position,
    start: row.starts_at,
    travelChecked: row.travel_checked,
  }));
}

function optionTime(option: Pick<StoredOption, "start" | "end">, zone: string, language: ChannelLanguage) {
  const tag = locale(language);
  const day = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: zone, weekday: "short" }).format(option.start);
  const clock = new Intl.DateTimeFormat(tag, { hour: "numeric", minute: "2-digit", timeZone: zone });
  return `${day} ${clock.format(option.start)}–${clock.format(option.end)}`;
}

// A done participant's name as the host reads it: a painted one marked.
export function participantName(name: string, painted: boolean, language: ChannelLanguage) {
  return painted ? PAINTED_NAME[language](name) : name;
}

export function optionLine(option: StoredOption, zone: string, language: ChannelLanguage) {
  const where =
    option.mode === "online"
      ? language === "ko"
        ? "온라인 (Google Meet)"
        : "Online (Google Meet)"
      : option.mode === "unplaced"
        ? language === "ko"
          ? "장소 없음"
          : "No place"
        : option.place!;
  const names = option.missing.map((name, index) => participantName(name, option.missingPainted?.[index] ?? false, language)).join(", ");
  const missing = option.missing.length === 0 ? "" : language === "ko" ? ` — ${names}님 불가` : ` — ${names} can't make it`;
  return `${option.position}. ${optionTime(option, zone, language)} · ${where}${missing}`;
}

// painted is how many of the done participants painted their times without
// Google (a room meeting's) and left no email: they count among those who
// answered, and get no invitation. One who left an email is invited (design 20).
export function closeNoticeText(
  group: Pick<GroupRow, "id" | "purpose" | "timezone">,
  done: number,
  options: readonly StoredOption[],
  language: ChannelLanguage,
  painted = 0,
) {
  const shown = options.slice(0, OPTIONS_SHOWN);
  const everyone = shown.length > 0 && shown.every((option) => option.missing.length === 0);
  if (language === "ko") {
    const unsigned = painted > 0 ? ` 그중 ${painted}명은 구글 없이 칠하고 메일을 남기지 않아서 초대장이 가지 않아요.` : "";
    const head = `"${group.purpose}" 그룹 일정 (${requestRef(group.id)}): ${done}명이 답했어요.${unsigned}`;
    if (shown.length === 0) return `${head}\n범위 안에서 가능한 시간을 찾지 못했어요.`;
    return [
      head,
      everyone ? "모두 가능한 시간이에요:" : "모두 되는 시간은 없어서, 가장 많은 사람이 되는 시간이에요:",
      ...shown.map((option) => optionLine(option, group.timezone, language)),
      `번호로 하나 골라 주세요.${options.length > shown.length ? " 다른 시간이 더 필요하면 말해 주세요." : ""}`,
    ].join("\n");
  }
  const unsigned = painted > 0 ? ` ${painted} of them painted their times without Google and left no email, so they get no invitation.` : "";
  const head = `"${group.purpose}" group meeting (${requestRef(group.id)}): ${done} ${done === 1 ? "person has" : "people have"} answered.${unsigned}`;
  if (shown.length === 0) return `${head}\nI could not find a time in the range.`;
  return [
    head,
    everyone ? "Times that work for everyone:" : "No time works for everyone. These work for the most people:",
    ...shown.map((option) => optionLine(option, group.timezone, language)),
    `Reply with a number to book it.${options.length > shown.length ? " Ask if you'd like more times." : ""}`,
  ].join("\n");
}

// Nothing for a meeting with no host, which has nobody to tell.
async function sendHostMessage(tx: Transaction, deps: GroupCloseDependencies, group: GroupRow, text: string, dedupeKey: string) {
  if (group.host_account_id === null) return false;
  const binding = await activeBindingOfHost(tx, group.host_account_id);
  if (!binding) return false;
  await recordOutbound(tx, {
    bindingId: binding.id,
    dedupeKey,
    hostAccountId: group.host_account_id,
    kind: "notice",
    recipient: bindingRecipient(deps.tokenKeys, binding),
    recipientHash: binding.sender_hash,
    text,
    tokenKey: deps.tokenKeys[0]!,
  });
  return true;
}

// A closed group nobody counts in any more (every done participant withdrew,
// or their request expired) can book nothing: it ends as cancelled and the
// host is told once. The caller holds the group's lock. A group being booked
// is left to its choice, which records what the calendar holds.
export function lapseNoticeText(group: Pick<GroupRow, "id" | "purpose">, language: ChannelLanguage) {
  return language === "ko"
    ? `"${group.purpose}" 그룹 일정 (${requestRef(group.id)}): 답하신 분들의 요청이 모두 만료되거나 취소되어, 일정을 잡지 않고 닫았어요. 다시 잡으려면 새 그룹 링크를 만들어 주세요.`
    : `"${group.purpose}" group meeting (${requestRef(group.id)}): everyone who answered has since withdrawn or their request expired, so I closed it without booking. Create a new group link to try again.`;
}

async function lapseGroup(tx: Transaction, deps: GroupCloseDependencies, group: GroupRow) {
  if (group.state !== "closed" || (await doneCount(tx, group.id)) > 0) return false;
  await tx`update app.group_meetings set state = 'cancelled', updated_at = now() where id = ${group.id}`;
  if (group.host_account_id !== null) {
    const language = await hostConversationLanguage(tx, group.host_account_id);
    await sendHostMessage(tx, deps, group, lapseNoticeText(group, language), `group-lapse:${group.id}`);
  }
  // A room meeting that ends this way frees its room.
  const binding = await endRoomBinding(tx, group.id);
  if (binding && !binding.detached) await postRoomLine(tx, roomKeys(deps), binding.group_id, `${binding.id}:lapsed`, ROOM_LINES.meetingLapsed(group.purpose));
  return true;
}

// The canonical origin, as the outbox reads it, for a link in a room line.
function appOrigin() {
  return process.env.APP_ORIGIN?.trim() || "https://findmeatime.com";
}

function roomKeys(deps: Pick<GroupCloseDependencies, "tokenKeys">): RoomPostKeys {
  return { tokenKey: deps.tokenKeys[0]!, tokenKeys: deps.tokenKeys };
}

// An option's short reason besides its count (design 24), from its time, the
// meal the purpose names and the search's travel check alone: inside the
// meal's hours; on a weekend, or a weekday evening when no meal is named for
// it; and the travel check the search stored (travelChecked).
export function optionReasons(group: Pick<GroupRow, "timezone" | "purpose">, option: Pick<StoredOption, "start" | "end" | "travelChecked">): RoomReason[] {
  const from = localParts(option.start.getTime(), group.timezone);
  const until = localParts(option.end.getTime(), group.timezone);
  const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
  const meal = mealHours(group.purpose);
  const inMeal = meal !== null && from.date === until.date && clock(from.minute) >= meal.start && clock(until.minute) <= meal.end;
  const weekend = from.weekday === "saturday" || from.weekday === "sunday";
  const reasons: RoomReason[] = [];
  if (inMeal) reasons.push({ kind: "meal", meal: meal.label });
  if (weekend) reasons.push({ kind: "weekend" });
  else if (!inMeal && from.minute >= 18 * 60 && from.minute < 22 * 60) reasons.push({ kind: "weekday_evening" });
  if (option.travelChecked) reasons.push({ kind: "travel" });
  return reasons;
}

// The options as the room reads them: the time in the meeting's zone, the
// place or online, how many of the done participants can make each, and its
// short reason.
export function roomOptions(group: Pick<GroupRow, "timezone" | "purpose">, options: readonly StoredOption[], done: number): RoomOption[] {
  return options.map((option) => ({
    canMake: done - option.missing.length,
    online: option.mode === "online",
    place: option.place,
    position: option.position,
    reasons: optionReasons(group, option),
    unplaced: option.mode === "unplaced",
    when: roomTimeText(option.start, option.end, group.timezone),
  }));
}

// Posts options of a room meeting to its room, while its binding is live: the
// ones from position from to to (inclusive), once per range. Whether it posted.
// A call that asks again names its own key and input, so its post replaces
// the model's reply (kakaotalk-room-posts.ts).
export async function postRoomOptions(
  tx: Transaction,
  keys: RoomPostKeys,
  group: GroupRow,
  from: number,
  to: number,
  options: { readonly key?: string; readonly inputId?: string | null; readonly answers?: string | null; readonly limited?: boolean } = {},
) {
  const binding = await roomBindingOf(tx, group.id);
  if (!binding || binding.detached) return false;
  const stored = await readOptions(tx, group.id);
  const shown = stored.filter((option) => option.position >= from && option.position <= to);
  const done = await doneCount(tx, group.id);
  const text = ROOM_LINES.options(group.purpose, roomOptions(group, shown, done), done, stored.length > to, await roomOrganizerName(tx, keys, binding.id));
  return postRoomLine(tx, keys, binding.group_id, options.key ?? `${binding.id}:options:${from}-${to}`, text, {
    answers: options.answers ?? null,
    inputId: options.inputId ?? null,
    limited: options.limited ?? false,
  });
}

// The group_lapse job, published whenever a done participant leaves a group.
export function createGroupLapseHandler(load: () => GroupCloseDependencies = groupCloseDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const groupId = typeof job.payload.groupId === "string" ? job.payload.groupId : null;
    // The room's row before the meeting's, the order the room's commands take.
    if (groupId) await lockRoomOf(tx, groupId);
    const group = groupId ? await readGroup(tx, groupId, { lock: true }) : null;
    return { lapsed: group ? await lapseGroup(tx, load(), group) : false };
  };
}

// The group_close job: the options, once, and the host's message. The options
// are found before the group row is locked, since finding them reads the
// host's calendars and asks for travel times and places; the lock is taken
// only to store them.
export function createGroupCloseHandler(load: () => GroupCloseDependencies = groupCloseDependenciesFromEnvironment): JobHandler {
  return async (tx, job) => {
    const groupId = typeof job.payload.groupId === "string" ? job.payload.groupId : null;
    const seen = groupId ? await readGroup(tx, groupId) : null;
    if (!seen || seen.state !== "closed") return { sent: false };
    const deps = load();
    // Everyone who was done left between the close and this job: there is
    // nobody to find a time for.
    if ((await doneCount(tx, seen.id)) === 0) {
      await lockRoomOf(tx, seen.id);
      const empty = await readGroup(tx, seen.id, { lock: true });
      return { sent: false, lapsed: empty ? await lapseGroup(tx, deps, empty) : false };
    }
    const options = await computeGroupOptions(tx, deps, seen);

    await lockRoomOf(tx, seen.id);
    const group = await readGroup(tx, seen.id, { lock: true });
    if (!group || group.state !== "closed") return { sent: false };
    // The same check under the lock: they may have left while the options were found.
    if (await lapseGroup(tx, deps, group)) return { lapsed: true, sent: false };
    await tx`delete from app.group_meeting_options where group_meeting_id = ${group.id}`;
    for (const [index, option] of options.entries()) {
      await tx`
        insert into app.group_meeting_options (group_meeting_id, position, mode, place, starts_at, ends_at, missing_request_ids, travel_checked)
        values (${group.id}, ${index + 1}, ${option.mode}, ${option.place}, ${option.start}, ${option.end}, ${option.missing as string[]}, ${option.travelChecked})
      `;
    }
    const stored = await readOptions(tx, group.id);
    await tx`update app.group_meetings set notice_shown = ${Math.min(OPTIONS_SHOWN, stored.length)}, updated_at = now() where id = ${group.id}`;

    const participants = await doneParticipants(tx, group.id);
    const painted = uninvited(participants);
    // A meeting with no host tells only its room.
    const language = group.host_account_id === null ? null : await hostConversationLanguage(tx, group.host_account_id);
    const sent = language ? await sendHostMessage(tx, deps, group, closeNoticeText(group, participants.length, stored, language, painted), `group-close:${group.id}`) : false;
    // The room gets the same numbered options (group-chat-scheduling design 6).
    const room = await postRoomOptions(tx, roomKeys(deps), group, 1, Math.min(OPTIONS_SHOWN, stored.length));
    return { room, sent };
  };
}

// ---------------------------------------------------------------------------
// More options, and the host's choice

// The next OPTIONS_SHOWN options after those shown, for the host's request in
// words or the organizer's in the room; it remembers how far the host has
// seen. With room keys, a room meeting's live room gets them too, continuing
// the numbering (group-chat-scheduling design 6).
export async function showMoreOptions(tx: Transaction, group: GroupRow, room?: RoomPostKeys) {
  const options = await readOptions(tx, group.id);
  const next = options.slice(group.notice_shown, group.notice_shown + OPTIONS_SHOWN);
  await tx`update app.group_meetings set notice_shown = ${group.notice_shown + next.length}, updated_at = now() where id = ${group.id}`;
  if (room && next.length > 0) await postRoomOptions(tx, room, group, next[0]!.position, next.at(-1)!.position);
  return { options: next, remaining: Math.max(0, options.length - group.notice_shown - next.length) };
}

export type ChoiceOutcome =
  // attendees: the guests of the hosted event, whom Google invites (none for
  // a meeting with no host); mailed: the addresses the service emails its own
  // invitation (design 20); painted: the participants who painted their times
  // without Google and left no email, who get no invitation.
  | {
      readonly booked: true;
      readonly option: StoredOption;
      readonly attendees: number;
      readonly mailed: number;
      readonly painted: number;
      readonly already: boolean;
    }
  | {
      readonly booked: false;
      readonly problem: "no_such_option" | "not_closed" | "host_busy" | "host_unavailable" | "calendar_rejected" | "calendar_uncertain" | "booking_in_progress";
    };

// How long a reservation is taken to have a write in flight. A Google request
// times out after GOOGLE_REQUEST_TIMEOUT_MS, so past this no insert of that
// reservation can still land.
export const CHOICE_IN_FLIGHT_MS = 6 * GOOGLE_REQUEST_TIMEOUT_MS;

// The group's one event ID: its 32 hex digits, with event_attempt appended in
// base 32 once Google holds an earlier ID as a deleted event.
export function groupEventId(group: Pick<GroupRow, "id" | "event_attempt">) {
  return `${eventIdFor(group.id)}${group.event_attempt > 0 ? group.event_attempt.toString(32) : ""}`;
}

// Whether the host still fits the option: the engine over exactly its time and
// place, for the host alone, with fresh calendar reads.
async function hostStillFits(tx: Transaction | Database, deps: GroupCloseDependencies, group: GroupRow & { readonly host_account_id: string }, host: HostContext, option: StoredOption) {
  const base = await hostSearch(tx, deps, group, host);
  const hash = endpointHasher(deps.tokenKeys[0]!);
  const place = option.place ? { key: hash(option.place), text: option.place } : null;
  const input = {
    allowances: [],
    bookedStarts: base.bookedStarts,
    host: base.host,
    hostBusy: base.hostBusy,
    meetAvailable: base.meetAvailable,
    now: base.now,
    request: {
      durationMinutes: group.duration_minutes,
      linkPlan: option.mode === "online" ? { kind: "google_meet" as const } : null,
      location: place,
      // A hosted meeting's options are in person or online, never unplaced.
      mode: option.mode === "in_person" ? ("in_person" as const) : ("online" as const),
      timezone: group.timezone,
      travelMode: null,
      windows: [{ end: option.end, start: option.start }],
    },
    requesterBusy: null,
  };
  const estimates = await estimator(deps, base.now)(travelQueries(input));
  const result = evaluateFeasibility({ ...input, estimate: (query) => estimates.get(legQueryKey(query)) });
  return result.candidates.some((candidate) => Date.parse(candidate.start) === option.start.getTime());
}

// Where the group's event is, or would be, written.
type EventPlace = { readonly calendarId: string; readonly eventId: string };

type Reserved =
  | { readonly kind: "done"; readonly outcome: ChoiceOutcome }
  // Another option's event is being written: only the calendar says which one is booked.
  | { readonly kind: "other"; readonly group: GroupRow }
  | {
      readonly kind: "write";
      readonly attempt: string;
      readonly group: GroupRow;
      readonly option: StoredOption;
      readonly host: HostContext;
      readonly place: EventPlace;
      readonly participants: readonly ParticipantRecord[];
    };

type Invitee = GroupInvitee & { readonly name: string };

// The host's own addresses, whose calendar holds the event: never mailed.
async function hostAddresses(tx: Transaction, hostAccountId: string | null, organizerEmail?: string | null) {
  const rows = hostAccountId ? await tx<{ email: string }[]>`select email from app.google_identities where host_account_id = ${hostAccountId}` : [];
  return new Set([organizerEmail, ...rows.map((row) => row.email)].filter((value): value is string => Boolean(value)).map((value) => value.toLowerCase()));
}

// Who is invited, and how, each address once (group-chat-scheduling design
// 20). A participation that did not paint has the address Google, or the
// host's own account, gave it: on a hosted meeting it is a guest of the
// host's Google event, exactly as before design 20 (guests). A painted
// answer's typed address is never put on that event, since the event shows
// its guests to one another (Google's default, which the event keeps), so a
// typed address would be shown every member's name and address, and its typed
// name would be shown as a guest to the address's owner and to everyone else.
// It gets the service's own invitation instead (mailed), as every address of a
// meeting with no host does. Several answers may hold one address: one that
// did not paint is kept over a painted one, so a typed address already a
// guest gets nothing more, and otherwise the first to be done.
function invitees(participants: readonly ParticipantRecord[], hosted: boolean) {
  const byAddress = new Map<string, Invitee & { readonly painted: boolean }>();
  for (const row of participants) {
    if (!row.email) continue;
    const key = row.email.toLowerCase();
    const held = byAddress.get(key);
    if (!held || (held.painted && !row.painted)) byAddress.set(key, { email: row.email, name: row.name, painted: row.painted, requestId: row.request_id, typed: row.painted });
  }
  const all = [...byAddress.values()];
  const plain = (rows: typeof all): Invitee[] => rows.map(({ email, name, requestId, typed }) => ({ email, name, requestId, typed }));
  return hosted ? { guests: plain(all.filter((row) => !row.painted)), mailed: plain(all.filter((row) => row.painted)) } : { guests: [], mailed: plain(all) };
}

// The done participants who get no invitation: painted with no email.
function uninvited(participants: readonly ParticipantRecord[]) {
  return participants.filter((row) => !row.email).length;
}

async function bookedOutcome(tx: Transaction, group: GroupRow, options: readonly StoredOption[]): Promise<ChoiceOutcome> {
  const booked = options.find((entry) => entry.position === group.chosen_position);
  if (!booked) return { booked: false, problem: "not_closed" };
  const participants = await doneParticipants(tx, group.id);
  const { guests, mailed } = invitees(participants, group.host_account_id !== null);
  // Counted as the first booking counted it: not the host's own address.
  const own = await hostAddresses(tx, group.host_account_id);
  return { already: true, attendees: guests.length, booked: true, mailed: mailed.filter((invitee) => !own.has(invitee.email.toLowerCase())).length, option: booked, painted: uninvited(participants) };
}

// Step 1, in one transaction: the group locked, the choice recorded as being
// booked under a new attempt. A group already being booked keeps the option,
// the attempt and the event ID it was reserved with.
async function reserveChoice(tx: Transaction, groupId: string, position: number): Promise<Reserved> {
  const group = await readGroup(tx, groupId, { lock: true });
  if (!group) return { kind: "done", outcome: { booked: false, problem: "not_closed" } };
  const options = await readOptions(tx, group.id);
  if (group.state === "booked") return { kind: "done", outcome: await bookedOutcome(tx, group, options) };
  if (group.state === "booking" && group.chosen_position !== position) return { group, kind: "other" };
  if (group.state !== "closed" && group.state !== "booking") return { kind: "done", outcome: { booked: false, problem: "not_closed" } };
  const option = options.find((entry) => entry.position === position);
  if (!option) return { kind: "done", outcome: { booked: false, problem: "no_such_option" } };
  const host = group.host_account_id ? await hostContext(tx, group.host_account_id) : null;
  if (!host) return { kind: "done", outcome: { booked: false, problem: "host_unavailable" } };
  const participants = await doneParticipants(tx, group.id);
  if (participants.length === 0) return { kind: "done", outcome: { booked: false, problem: "not_closed" } };

  const resumed = group.state === "booking" && group.calendar_id && group.event_id && group.choice_attempt;
  const place = resumed ? { calendarId: group.calendar_id!, eventId: group.event_id! } : { calendarId: host.settings.bookingCalendar.id, eventId: groupEventId(group) };
  const attempt = resumed ? group.choice_attempt! : randomUUID();
  await tx`
    update app.group_meetings set state = 'booking', chosen_position = ${position}, calendar_id = ${place.calendarId},
           event_id = ${place.eventId}, choice_attempt = ${attempt}, choice_started_at = now(), updated_at = now()
    where id = ${group.id}
  `;
  return { attempt, group, host, kind: "write", option, participants, place };
}

type Written =
  | { readonly kind: "event"; readonly event: CreatedEvent; readonly place: EventPlace }
  // Google holds the ID as a deleted event: it can never be written again.
  | { readonly kind: "removed" }
  | { readonly kind: "rejected" }
  | { readonly kind: "uncertain" };

// What the calendar holds under the group's event ID.
async function readGroupEvent(calendar: HostCalendar, place: EventPlace): Promise<Written | { readonly kind: "absent" }> {
  const read = await calendar.getEvent(place.calendarId, place.eventId);
  if (read.outcome === "absent") return { kind: "absent" };
  if (read.outcome !== "found") return { kind: "uncertain" };
  return read.event.status === "cancelled" ? { kind: "removed" } : { event: read.event, kind: "event", place };
}

// Step 2, in no transaction: the one event, or the one that is already there.
async function writeGroupEvent(deps: GroupCloseDependencies, reserved: Extract<Reserved, { kind: "write" }>): Promise<Written> {
  const { group, host, option, participants, place } = reserved;
  const [first, ...rest] = invitees(participants, true).guests;
  // A group's event is titled by its purpose, so the first attendee names
  // nothing; with no participant who answered with Google the event has no
  // attendee at all.
  const payload = {
    ...buildEventPayload({
      // Never a participant's name: a painted answer's is typed by whoever painted it.
      attendees: [first ?? { email: "", name: "" }, ...rest],
      bookingId: group.id,
      end: option.end.toISOString(),
      hostTimezone: host.settings.timezone,
      linkPlan: option.mode === "online" ? { kind: "google_meet" } : null,
      location: option.place,
      mode: option.mode === "in_person" ? "in_person" : "online",
      purpose: group.purpose,
      start: option.start.toISOString(),
    }),
    ...(first ? {} : { attendees: [] }),
    id: place.eventId,
  };
  // Reserved only for a meeting with a host (reserveChoice).
  const calendar = await openHostCalendar({ config: deps.calendar, db: deps.db, tokenKeys: deps.tokenKeys }, group.host_account_id!);
  const written = await calendar.insertEvent(place.calendarId, payload);
  if (written.outcome === "created") return { event: { ...written.event, startAt: written.event.startAt ?? option.start.toISOString() }, kind: "event", place };
  if (written.outcome === "rejected") return { kind: "rejected" };
  const read = await readGroupEvent(calendar, place);
  return read.kind === "absent" ? { kind: "uncertain" } : read;
}

// Undoes a reservation, only the one named by its attempt: the group waits for
// a choice again. removed also moves to the next event ID.
export async function releaseChoice(tx: Transaction, groupId: string, attempt: string, removed: boolean) {
  const released = await tx`
    update app.group_meetings set state = 'closed', chosen_position = null, calendar_id = null, event_id = null,
           choice_attempt = null, choice_started_at = null,
           event_attempt = least(event_attempt + ${removed ? 1 : 0}, 31), updated_at = now()
    where id = ${groupId} and state = 'booking' and choice_attempt = ${attempt}
  `;
  if (released.count === 0) return false;
  // Everyone may have left while the choice was being booked, when their own
  // lapse jobs found the group busy: it waits for a choice nobody can make.
  if ((await doneCount(tx, groupId)) === 0) {
    await publishJob(tx, { dedupeKey: `${groupId}:released:${attempt}`, kind: GROUP_LAPSE_JOB, payload: { groupId } });
  }
  return true;
}

// Step 3, in one transaction: what the calendar holds is what is recorded. An
// event that exists books the option at its time, whoever's write made it and
// whatever was named now, even when the reservation that wrote it was undone
// meanwhile. Every other result changes only the caller's own reservation
// (attempt); a caller whose reservation is gone changes nothing.
async function recordChoice(
  tx: Transaction,
  deps: Pick<GroupCloseDependencies, "origin" | "tokenKeys">,
  groupId: string,
  position: number,
  attempt: string | null,
  written: Written,
): Promise<ChoiceOutcome> {
  // The room's row before the meeting's, the order the room's commands take,
  // since booking ends the room's binding.
  await lockRoomOf(tx, groupId);
  const group = await readGroup(tx, groupId, { lock: true });
  if (!group) return { booked: false, problem: "not_closed" };
  const options = await readOptions(tx, group.id);
  if (group.state === "booked") return bookedOutcome(tx, group, options);
  if (group.state !== "booking" && group.state !== "closed") return { booked: false, problem: "not_closed" };

  if (written.kind === "event") {
    const { event, place } = written;
    const startAt = event.startAt ? Date.parse(event.startAt) : Number.NaN;
    const reservedOption = group.state === "booking" && group.event_id === place.eventId ? options.find((entry) => entry.position === group.chosen_position) : undefined;
    const option = (Number.isNaN(startAt) ? undefined : options.find((entry) => entry.start.getTime() === startAt)) ?? reservedOption;
    if (!option) return { booked: false, problem: "calendar_uncertain" };
    await tx`
      update app.group_meetings set state = 'booked', booked_at = now(), chosen_position = ${option.position},
             calendar_id = ${place.calendarId}, event_id = ${place.eventId},
             event_evidence = ${tx.json({ htmlLink: event.htmlLink, iCalUID: event.iCalUID, joinUrl: event.joinUrl, status: event.status })},
             updated_at = now()
      where id = ${group.id}
    `;
    const participants = await doneParticipants(tx, group.id);
    for (const participant of participants) await closeRequest(tx, participant.request_id, "booked");
    const { guests, mailed } = invitees(participants, true);
    // A typed address gets the service's invitation with the event's own UID,
    // its place or Meet link, as the room's calendar file has them (design
    // 20); not the host's own address, whose calendar holds the event.
    const own = await hostAddresses(tx, group.host_account_id, event.organizerEmail);
    const typed = mailed.filter((invitee) => !own.has(invitee.email.toLowerCase()));
    await enqueueGroupInvitations(tx, {
      calendarUrl: calendarUrlOf(deps, group),
      end: option.end,
      group,
      invitees: typed,
      joinUrl: option.mode === "online" ? googleMeetLink(event.joinUrl) : null,
      place: option.mode === "online" ? null : option.place,
      start: option.start,
      tokenKey: deps.tokenKeys[0]!,
      uid: event.iCalUID ?? groupMeetingUid(group.id),
    });
    await confirmInRoom(tx, deps, group, option, event.joinUrl ?? null);
    alertGroupBooked(tx, group, option, participants.length);
    return { already: option.position !== position, attendees: guests.length, booked: true, mailed: typed.length, option, painted: uninvited(participants) };
  }

  const mine = attempt !== null && group.state === "booking" && group.choice_attempt === attempt;
  if (!mine) return { booked: false, problem: group.state === "booking" ? "booking_in_progress" : "calendar_uncertain" };
  if (written.kind === "uncertain") return { booked: false, problem: "calendar_uncertain" };
  // Google refused the write or holds the ID as deleted, so no event exists:
  // the group waits for a choice again.
  await releaseChoice(tx, group.id, attempt, written.kind === "removed");
  return { booked: false, problem: "calendar_rejected" };
}

// The team's channel hears of a booked group meeting once its transaction
// commits (#702).
function alertGroupBooked(tx: Transaction, group: GroupRow, option: StoredOption, participants: number) {
  alertScheduleConfirmed(tx, { end: option.end, id: group.id, kind: "group", mode: option.mode, participants, start: option.start, timezone: group.timezone });
}

// The calendar file on the meeting's shared link (/g/<token>/calendar).
function calendarUrlOf(deps: Pick<GroupCloseDependencies, "origin" | "tokenKeys">, group: GroupRow) {
  return `${groupUrl(deps.origin ?? appOrigin(), openGroupToken(deps.tokenKeys, group))}/calendar`;
}

// A booked room meeting's binding ends, and a live room gets the one
// confirmation (group-chat-scheduling design 6): the time, the place or the
// Meet link, and the calendar file, which a member who painted their times
// and left no email uses instead of an invitation.
async function confirmInRoom(tx: Transaction, deps: Pick<GroupCloseDependencies, "origin" | "tokenKeys">, group: GroupRow, option: StoredOption, joinUrl: string | null) {
  const binding = await endRoomBinding(tx, group.id);
  if (!binding || binding.detached) return false;
  const calendarUrl = calendarUrlOf(deps, group);
  const when = roomTimeText(option.start, option.end, group.timezone);
  // A meeting with no host: the members with an address get the service's
  // invitation by email (design 20), and everyone else adds the file.
  if (group.host_account_id === null) {
    return postRoomLine(tx, roomKeys(deps), binding.group_id, `${binding.id}:confirmed`, ROOM_LINES.confirmationNoHost({ calendarUrl, place: option.place, purpose: group.purpose, when }));
  }
  const text = ROOM_LINES.confirmation({
    calendarUrl,
    joinUrl,
    online: option.mode === "online",
    place: option.place,
    purpose: group.purpose,
    when,
  });
  return postRoomLine(tx, roomKeys(deps), binding.group_id, `${binding.id}:confirmed`, text);
}

// The organizer's choice of a meeting with no host (group-chat-scheduling
// design 12), in one transaction and with no Google call: the option is
// recorded as booked with no event, the counted participants' requests close
// as booked, each address among them gets one invitation by email (design
// 20), the binding ends and the room gets its one confirmation. A second
// choice finds it booked and books, and sends, nothing more.
async function bookWithNoHost(tx: Transaction, deps: Pick<GroupCloseDependencies, "origin" | "tokenKeys">, groupId: string, position: number): Promise<ChoiceOutcome> {
  // The room's row before the meeting's, the order the room's commands take.
  await lockRoomOf(tx, groupId);
  const group = await readGroup(tx, groupId, { lock: true });
  if (!group || group.host_account_id !== null) return { booked: false, problem: "not_closed" };
  const options = await readOptions(tx, group.id);
  if (group.state === "booked") return bookedOutcome(tx, group, options);
  if (group.state !== "closed") return { booked: false, problem: "not_closed" };
  const option = options.find((entry) => entry.position === position);
  if (!option) return { booked: false, problem: "no_such_option" };
  const participants = await doneParticipants(tx, group.id);
  if (participants.length === 0) return { booked: false, problem: "not_closed" };
  await tx`
    update app.group_meetings set state = 'booked', booked_at = now(), chosen_position = ${option.position}, updated_at = now()
    where id = ${group.id}
  `;
  for (const participant of participants) await closeRequest(tx, participant.request_id, "booked");
  const { mailed } = invitees(participants, false);
  await enqueueGroupInvitations(tx, {
    calendarUrl: calendarUrlOf(deps, group),
    end: option.end,
    group,
    invitees: mailed,
    // The meeting's place, when its call named one (design 24).
    place: option.place,
    start: option.start,
    tokenKey: deps.tokenKeys[0]!,
  });
  await confirmInRoom(tx, deps, group, option, null);
  alertGroupBooked(tx, group, option, participants.length);
  return { already: false, attendees: 0, booked: true, mailed: mailed.length, option, painted: uninvited(participants) };
}

// The host's choice. No transaction and no row lock is held while Google is
// called: the host's calendars are read first, the choice is reserved in one
// transaction, the event is written outside any, and the result is recorded in
// another. A choice left as being booked (an uncertain write) is resumed by
// naming the same option. Naming another one asks the calendar whether the
// earlier event exists and books that one if it does; if it does not, the
// earlier reservation is undone only once no write of it can still be in
// flight (CHOICE_IN_FLIGHT_MS), and until then the answer is
// booking_in_progress.
export async function chooseGroupOption(deps: GroupCloseDependencies, groupId: string, position: number, retried = false): Promise<ChoiceOutcome> {
  const seen = await readGroup(deps.db, groupId);
  if (!seen) return { booked: false, problem: "not_closed" };
  if (seen.host_account_id === null) return deps.db.begin((tx) => bookWithNoHost(tx, deps, groupId, position));
  if (seen.state === "closed") {
    const option = (await readOptions(deps.db, seen.id)).find((entry) => entry.position === position);
    if (!option) return { booked: false, problem: "no_such_option" };
    const host = await hostContext(deps.db, seen.host_account_id);
    if (!host) return { booked: false, problem: "host_unavailable" };
    if (!(await hostStillFits(deps.db, deps, { ...seen, host_account_id: seen.host_account_id }, host, option))) return { booked: false, problem: "host_busy" };
  }

  const reserved = await deps.db.begin((tx) => reserveChoice(tx, groupId, position));
  if (reserved.kind === "done") return reserved.outcome;
  if (reserved.kind === "write") {
    const written = await writeGroupEvent(deps, reserved);
    const outcome = await deps.db.begin((tx) => recordChoice(tx, deps, groupId, position, reserved.attempt, written));
    // A deleted event freed the group under its next event ID: book again, once.
    return written.kind === "removed" && !retried ? chooseGroupOption(deps, groupId, position, true) : outcome;
  }

  // Another option was reserved and its write never settled.
  const { group } = reserved;
  if (!group.host_account_id || !group.calendar_id || !group.event_id || !group.choice_attempt) return { booked: false, problem: "calendar_uncertain" };
  const calendar = await openHostCalendar({ config: deps.calendar, db: deps.db, tokenKeys: deps.tokenKeys }, group.host_account_id);
  const read = await readGroupEvent(calendar, { calendarId: group.calendar_id, eventId: group.event_id });
  if (read.kind === "event") return deps.db.begin((tx) => recordChoice(tx, deps, groupId, position, null, read));
  if (read.kind === "uncertain" || read.kind === "rejected" || retried) return { booked: false, problem: "calendar_uncertain" };
  // Absent proves nothing while the earlier write may still be on its way.
  const age = (deps.now ?? Date.now)() - (group.choice_started_at?.getTime() ?? 0);
  if (read.kind === "absent" && age < CHOICE_IN_FLIGHT_MS) return { booked: false, problem: "booking_in_progress" };
  const released = await deps.db.begin((tx) => releaseChoice(tx, group.id, group.choice_attempt!, read.kind === "removed"));
  return released ? chooseGroupOption(deps, groupId, position, true) : { booked: false, problem: "booking_in_progress" };
}

// A room meeting's choice stuck in booking, before its organizer's cancel
// (group-chat-scheduling design 6, as built): once no write of it can still be
// in flight, the calendar says what happened. An event it holds is recorded as
// booked (and the room confirmed); with none the choice is released, and the
// meeting waits for a choice or a cancel again. Nothing changes while the
// write may still land, or when the calendar does not answer.
export async function settleStuckChoice(deps: GroupCloseDependencies, groupId: string): Promise<"booked" | "released" | "in_flight" | "not_booking" | "uncertain"> {
  const group = await readGroup(deps.db, groupId);
  // A meeting with no host is never being booked (bookWithNoHost).
  if (!group || group.state !== "booking" || group.host_account_id === null) return "not_booking";
  if (!group.calendar_id || !group.event_id || !group.choice_attempt || group.chosen_position === null) return "uncertain";
  const age = (deps.now ?? Date.now)() - (group.choice_started_at?.getTime() ?? 0);
  if (age < CHOICE_IN_FLIGHT_MS) return "in_flight";
  const calendar = await openHostCalendar({ config: deps.calendar, db: deps.db, tokenKeys: deps.tokenKeys }, group.host_account_id);
  const read = await readGroupEvent(calendar, { calendarId: group.calendar_id, eventId: group.event_id });
  if (read.kind === "event") {
    const outcome = await deps.db.begin((tx) => recordChoice(tx, deps, groupId, group.chosen_position!, null, read));
    return outcome.booked ? "booked" : "uncertain";
  }
  if (read.kind === "absent" || read.kind === "removed") {
    const released = await deps.db.begin((tx) => releaseChoice(tx, groupId, group.choice_attempt!, read.kind === "removed"));
    return released ? "released" : "uncertain";
  }
  return "uncertain";
}
