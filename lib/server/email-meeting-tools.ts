import { z } from "zod";
import { isValidTimeZone } from "../contracts/timezone";
import type { SessionPrincipal } from "./setup-tools";
import type { Queryable, Transaction } from "./database";
import { type BookingDependencies, bookingDependenciesFromEnvironment, meetingZones, recordAgreement, settleOffer } from "./email-meeting-booking";
import { MEETING_ATTENDEE_LIMIT, readPeople } from "./email-meeting-people";
import { type Offer, OFFERS_SHOWN, offerText, offerTimes, readOffers, readTerms, recordOffer, timeFits } from "./email-meeting-offers";
import { EMAIL_MEETING_NOTICES } from "./channel-texts";
import { attendeeNames, sendMeetingNotice, stopMeeting } from "./email-meetings";
import { resolveLocalTime } from "./feasibility";

// The email meeting conversation's tools (host-email-cc design 5). Each acts
// for the author of the input whose turn is running, read on the server from
// the session's current input, never from what the model says: only an
// attendee's own message records that attendee's agreement, only the host's
// message settles a time or changes terms and people, and anyone on the
// meeting may stop it.

export type MeetingToolCall = {
  readonly auth: SessionPrincipal | null | undefined;
  readonly sessionId: string;
  readonly callId: string;
};

export const EMAIL_MEETING_PREFIX = "email:";

export function isEmailMeetingSession(principal: SessionPrincipal | null | undefined) {
  return principal?.principalType === "user" && principal.attributes.audience === "email_meeting" && principal.principalId.startsWith(EMAIL_MEETING_PREFIX);
}

type Turn = {
  readonly meetingId: string;
  readonly hostAccountId: string;
  readonly state: string;
  readonly author: { readonly id: string; readonly role: "host" | "attendee" | "copied"; readonly label: string };
  readonly providerMessageId: string;
};

// The meeting and the author of the input this session is serving now.
export async function meetingTurn(q: Queryable, call: MeetingToolCall): Promise<Turn | null> {
  if (!isEmailMeetingSession(call.auth)) return null;
  const meetingId = call.auth!.principalId.slice(EMAIL_MEETING_PREFIX.length);
  const [row] = await q<{ host_account_id: string; state: string; person_id: string; role: Turn["author"]["role"]; label: string; provider_message_id: string }[]>`
    select m.host_account_id, m.state, p.id as person_id, p.role, p.label, e.provider_message_id
    from app.agent_sessions s
    join app.email_meeting_inputs e on e.input_id = s.current_input_id
    join app.email_meeting_people p on p.id = e.person_id
    join app.email_meetings m on m.id = e.meeting_id
    where s.session_id = ${call.sessionId} and s.principal_type = 'email_meeting' and s.principal_id = ${meetingId}
      and s.state = 'active' and m.id = ${meetingId}
  `;
  if (!row) return null;
  return {
    author: { id: row.person_id, label: row.label, role: row.role },
    hostAccountId: row.host_account_id,
    meetingId,
    providerMessageId: row.provider_message_id,
    state: row.state,
  };
}

const UNAVAILABLE = { note: "This meeting cannot be changed now. Say nothing about times being settled.", ok: false } as const;
const hostOnly = (what: string) => ({ note: `Only the host can ${what}. Nothing changed; do not say it did.`, ok: false });

// ---------------------------------------------------------------------------
// Inputs

const position = z.number().int().min(1).max(200);
const localDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");
const localTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Use YYYY-MM-DDTHH:MM.");
const zone = z.string().refine(isValidTimeZone, "Use an IANA timezone such as America/New_York.");

export const meetingToolInputs = {
  agree: z.object({ offer: position }).strict(),
  checkTime: z.object({ start: localTime, timezone: zone.optional() }).strict(),
  empty: z.object({}).strict(),
  offerTimes: z.object({ more: z.boolean().optional() }).strict(),
  setRole: z.object({ label: z.string().min(1).max(40), role: z.enum(["attendee", "copied"]) }).strict(),
  setTerms: z
    .object({
      durationMinutes: z.number().int().min(5).max(480).optional(),
      rangeStart: localDay.optional(),
      rangeEnd: localDay.optional(),
      mode: z.enum(["online", "in_person"]).optional(),
      place: z.string().trim().min(1).max(200).optional(),
      checkFirst: z.boolean().optional(),
    })
    .strict(),
  setTimezone: z.object({ label: z.string().min(1).max(40).optional(), timezone: zone }).strict(),
  settle: z.object({ offer: position.optional(), start: localTime.optional(), timezone: zone.optional() }).strict(),
  withdraw: z.object({ offer: position }).strict(),
} as const;

// ---------------------------------------------------------------------------
// Reading

async function offersView(q: Queryable, meetingId: string) {
  const zones = await meetingZones(q, meetingId);
  const offers = await readOffers(q, meetingId, ["open", "booked"]);
  const agreements = await q<{ offer_id: string; label: string }[]>`
    select a.offer_id, p.label from app.email_meeting_agreements a join app.email_meeting_people p on p.id = a.person_id
    where a.meeting_id = ${meetingId}
  `;
  return offers.map((offer) => ({
    agreedBy: agreements.filter((row) => row.offer_id === offer.id).map((row) => row.label),
    offer: offer.position,
    state: offer.state,
    times: offerText(offer.start, offer.end, zones),
  }));
}

export async function meetingStatusForTool(deps: Pick<BookingDependencies, "db" | "tokenKeys">, call: MeetingToolCall) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn) return UNAVAILABLE;
  const terms = (await readTerms(deps.db, turn.meetingId))!;
  const [meeting] = await deps.db<{ check_first: boolean }[]>`select check_first from app.email_meetings where id = ${turn.meetingId}`;
  const people = await readPeople(deps.db, deps.tokenKeys, turn.meetingId);
  return {
    checkFirst: meeting!.check_first,
    from: turn.author.label,
    ok: true,
    offers: await offersView(deps.db, turn.meetingId),
    people: people.map((person) => ({ label: person.label, name: person.name, onThread: person.present, role: person.role, timezone: person.timezone })),
    state: turn.state,
    terms: {
      durationMinutes: terms.duration_minutes,
      hostTimezone: terms.timezone,
      mode: terms.location_mode ?? "online",
      place: terms.place,
      rangeEnd: terms.range_end,
      rangeStart: terms.range_start,
    },
  };
}

// ---------------------------------------------------------------------------
// Offering

export async function offerTimesForTool(deps: BookingDependencies, call: MeetingToolCall, input: z.infer<typeof meetingToolInputs.offerTimes>) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn || turn.state !== "offering") return UNAVAILABLE;
  const made = (await deps.db.begin(async (tx) => {
    const open = await readOffers(tx, turn.meetingId, ["open"]);
    const count = input.more ? OFFERS_SHOWN : Math.max(0, OFFERS_SHOWN - open.length);
    return count > 0 ? offerTimes(tx, deps, turn.meetingId, count) : ([] as Offer[]);
  })) as Offer[];
  const offers = await offersView(deps.db, turn.meetingId);
  return {
    newOffers: made.map((offer) => offer.position),
    note:
      offers.length === 0
        ? "The host's calendar has no free time in this range. Ask whether other days work."
        : "Offer the open times by their number, each written exactly as given, every zone included.",
    ok: true,
    offers,
  };
}

function instantOf(start: string, timezone: string) {
  const [date, clock] = start.split("T");
  const [first] = resolveLocalTime(date!, clock!, timezone);
  return first === undefined ? null : new Date(first);
}

export async function checkTimeForTool(deps: BookingDependencies, call: MeetingToolCall, input: z.infer<typeof meetingToolInputs.checkTime>) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn || turn.state !== "offering") return UNAVAILABLE;
  if (turn.author.role === "copied") return { note: "Only an attendee or the host can propose a time. Nothing was recorded.", ok: false };
  const terms = (await readTerms(deps.db, turn.meetingId))!;
  const start = instantOf(input.start, input.timezone ?? terms.timezone);
  if (!start) return { fits: false, note: "That local time does not exist in that zone.", ok: true };
  const end = new Date(start.getTime() + terms.duration_minutes * 60_000);
  if (!(await timeFits(deps.db, deps, terms, start, end))) {
    return { fits: false, note: "That time does not fit the host's calendar. Offer the open times instead, or call offer_times with more.", ok: true };
  }
  const settled = await deps.db.begin(async (tx) => {
    const offerId = await recordOffer(tx, turn.meetingId, start, end, turn.author.role === "host" ? "host" : "attendee");
    if (turn.author.role !== "attendee") return null;
    return agree(tx, deps, turn, offerId);
  });
  return { ...(await settledNote(settled)), fits: true, offers: await offersView(deps.db, turn.meetingId), ok: true };
}

async function settledNote(settled: Awaited<ReturnType<typeof settleOffer>> | null) {
  if (settled === "booking") return { note: "Everyone agreed, so the service is booking this time now and will send its own reply with the booked time. Say only that you are booking it." };
  if (settled === "awaiting_host") return { note: "Everyone agreed. The host asked to check first, so nothing is booked until the host names this time; say so." };
  return { note: "Recorded. Offer it to the others by its number." };
}

// ---------------------------------------------------------------------------
// Agreement

async function offerByPosition(q: Queryable, meetingId: string, offer: number) {
  const [row] = await q<{ id: string }[]>`
    select id from app.email_meeting_offers where meeting_id = ${meetingId} and position = ${offer} and state = 'open'
  `;
  return row?.id ?? null;
}

const agree = (tx: Transaction, deps: Pick<BookingDependencies, "tokenKeys">, turn: Turn, offerId: string) =>
  recordAgreement(tx, deps, { meetingId: turn.meetingId, offerId, personId: turn.author.id, providerMessageId: turn.providerMessageId });

export async function agreeForTool(deps: BookingDependencies, call: MeetingToolCall, input: z.infer<typeof meetingToolInputs.agree>) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn || turn.state !== "offering") return UNAVAILABLE;
  if (turn.author.role !== "attendee") {
    return {
      note:
        turn.author.role === "host"
          ? "The host does not agree: the host settles. Call settle if the host named this time."
          : "Only an attendee's own message records their agreement; a copied person cannot agree for anyone. Nothing was recorded.",
      ok: false,
    };
  }
  const settled = await deps.db.begin(async (tx) => {
    const offerId = await offerByPosition(tx, turn.meetingId, input.offer);
    if (!offerId) return "no_offer" as const;
    return agree(tx, deps, turn, offerId);
  });
  if (settled === "no_offer") return { note: "There is no open offer with that number.", ok: false };
  return { ...(await settledNote(settled)), ok: true, offers: await offersView(deps.db, turn.meetingId) };
}

export async function withdrawForTool(deps: BookingDependencies, call: MeetingToolCall, input: z.infer<typeof meetingToolInputs.withdraw>) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn || turn.state !== "offering") return UNAVAILABLE;
  if (turn.author.role !== "attendee") return { note: "Only an attendee withdraws their own agreement.", ok: false };
  const offerId = await offerByPosition(deps.db, turn.meetingId, input.offer);
  if (!offerId) return { note: "There is no open offer with that number.", ok: false };
  await deps.db`delete from app.email_meeting_agreements where offer_id = ${offerId} and person_id = ${turn.author.id}`;
  return { note: "Withdrawn.", ok: true };
}

// ---------------------------------------------------------------------------
// The host's words

export async function settleForTool(deps: BookingDependencies, call: MeetingToolCall, input: z.infer<typeof meetingToolInputs.settle>) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn || (turn.state !== "offering" && turn.state !== "awaiting_host")) return UNAVAILABLE;
  if (turn.author.role !== "host") return hostOnly("settle the time");
  return settleForHost(deps, turn.meetingId, input);
}

// Settles a time the host named: an offer by its number, or a time that is
// first checked against the host's calendars.
export async function settleForHost(deps: BookingDependencies, meetingId: string, input: z.infer<typeof meetingToolInputs.settle>) {
  const terms = (await readTerms(deps.db, meetingId))!;
  let offerId: string | null = null;
  if (input.offer !== undefined) {
    offerId = await offerByPosition(deps.db, meetingId, input.offer);
  } else if (input.start) {
    const start = instantOf(input.start, input.timezone ?? terms.timezone);
    if (!start) return { note: "That local time does not exist in that zone.", ok: false };
    const end = new Date(start.getTime() + terms.duration_minutes * 60_000);
    if (!(await timeFits(deps.db, deps, terms, start, end))) return { note: "That time does not fit the host's calendar. Nothing was booked; offer other times.", ok: false };
    offerId = await deps.db.begin((tx) => recordOffer(tx, meetingId, start, end, "host"));
  }
  if (!offerId) return { note: "Name an open offer by its number, or a time.", ok: false };
  const settled = await deps.db.begin((tx) => settleOffer(tx, deps, meetingId, offerId!, true));
  if (settled !== "booking") return { note: "That time can no longer be settled.", ok: false };
  return { note: "The service is booking this time now and will reply in the thread with the booked time. Say only that you are booking it.", ok: true };
}

export async function setTermsForTool(deps: BookingDependencies, call: MeetingToolCall, input: z.infer<typeof meetingToolInputs.setTerms>) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn || turn.state !== "offering") return UNAVAILABLE;
  if (turn.author.role !== "host") return hostOnly("change the meeting's terms");
  const terms = (await readTerms(deps.db, turn.meetingId))!;
  const rangeStart = input.rangeStart ?? terms.range_start;
  const rangeEnd = input.rangeEnd ?? (input.rangeStart && input.rangeStart > terms.range_end ? input.rangeStart : terms.range_end);
  if (rangeEnd < rangeStart || (Date.parse(rangeEnd) - Date.parse(rangeStart)) / 86_400_000 > 60) {
    return { note: "The date range must end after it starts and span at most 60 days.", ok: false };
  }
  const changesTimes = input.durationMinutes !== undefined || input.rangeStart !== undefined || input.rangeEnd !== undefined || input.mode !== undefined || input.place !== undefined;
  await deps.db.begin(async (tx) => {
    await tx`
      update app.email_meetings set
        duration_minutes = ${input.durationMinutes ?? terms.duration_minutes},
        range_start = ${rangeStart}, range_end = ${rangeEnd},
        location_mode = ${input.mode ?? (input.place ? "in_person" : terms.location_mode)},
        place = ${input.place ?? terms.place},
        check_first = coalesce(${input.checkFirst ?? null}::boolean, check_first),
        updated_at = now()
      where id = ${turn.meetingId}
    `;
    // Times offered under other terms are no longer offered.
    if (changesTimes) {
      await tx`update app.email_meeting_offers set state = 'gone', updated_at = now() where meeting_id = ${turn.meetingId} and state = 'open'`;
    }
  });
  return { note: changesTimes ? "Saved. Earlier offers are withdrawn; call offer_times for new ones." : "Saved.", ok: true };
}

export async function setRoleForTool(deps: BookingDependencies, call: MeetingToolCall, input: z.infer<typeof meetingToolInputs.setRole>) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn || turn.state !== "offering") return UNAVAILABLE;
  if (turn.author.role !== "host") return hostOnly("change who must agree");
  const people = await readPeople(deps.db, deps.tokenKeys, turn.meetingId);
  const person = people.find((entry) => entry.label.toLowerCase() === input.label.toLowerCase());
  if (!person || person.role === "host") return { note: "No one on the meeting has that label.", ok: false };
  if (input.role === "attendee" && person.role !== "attendee" && people.filter((entry) => entry.role === "attendee").length >= MEETING_ATTENDEE_LIMIT) {
    return { note: `A meeting has at most ${MEETING_ATTENDEE_LIMIT} attendees.`, ok: false };
  }
  await deps.db`
    update app.email_meeting_people set role = ${input.role}, present = ${input.role === "attendee" ? true : person.present}, updated_at = now()
    where id = ${person.id}
  `;
  return { note: input.role === "attendee" ? `${person.label} is now an attendee, whose agreement is needed.` : `${person.label} is now only copied.`, ok: true };
}

export async function setTimezoneForTool(deps: BookingDependencies, call: MeetingToolCall, input: z.infer<typeof meetingToolInputs.setTimezone>) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn) return UNAVAILABLE;
  // A person names their own zone; the host may name anyone's.
  const label = input.label && turn.author.role === "host" ? input.label : turn.author.label;
  const updated = await deps.db`
    update app.email_meeting_people set timezone = ${input.timezone}, updated_at = now()
    where meeting_id = ${turn.meetingId} and lower(label) = ${label.toLowerCase()}
  `;
  return updated.count > 0 ? { note: "Saved. Times are now shown in this zone too.", ok: true } : { note: "No one on the meeting has that label.", ok: false };
}

export async function stopForTool(deps: BookingDependencies, call: MeetingToolCall) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn) return UNAVAILABLE;
  const stopped = await stopMeeting(deps, turn.meetingId, { by: turn.author.role === "host" ? "host" : "participant" });
  return stopped
    ? { note: "Stopped. The service sends its own short goodbye; write nothing else.", ok: true }
    : { note: "This meeting is not open, so nothing changed.", ok: false };
}

export async function requestCancelForTool(deps: BookingDependencies, call: MeetingToolCall) {
  const turn = await meetingTurn(deps.db, call);
  if (!turn || turn.state !== "booked") return { note: "Nothing is booked, so there is nothing to cancel.", ok: false };
  if (turn.author.role === "host") return { note: "The host cancels from their messenger or /app.", ok: false };
  const names = (await attendeeNames(deps.db, deps.tokenKeys, turn.meetingId)).join(", ");
  const language = await meetingLanguage(deps.db, turn.meetingId);
  await deps.db.begin((tx) =>
    sendMeetingNotice(tx, deps, turn.hostAccountId, EMAIL_MEETING_NOTICES[language].cancelRequested(names), `email_meeting_cancel_request:${turn.meetingId}:${turn.providerMessageId}`),
  );
  return { note: "The host has been asked. Say that the host was asked, and that only the host can cancel.", ok: true };
}

export function meetingToolDependencies(): BookingDependencies {
  return bookingDependenciesFromEnvironment();
}

async function meetingLanguage(q: Queryable, meetingId: string) {
  const [row] = await q<{ language: "en" | "ko" }[]>`select language from app.email_meetings where id = ${meetingId}`;
  return row?.language ?? "en";
}
