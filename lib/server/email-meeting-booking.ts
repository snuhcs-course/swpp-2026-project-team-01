import type { ConfirmedSettings } from "../contracts/setup";
import type { RequestLanguage } from "../contracts/request";
import { lockHost } from "./bookings";
import { buildEventPayload, eventIdFor } from "./calendar-events";
import { EMAIL_MEETING_NOTICES } from "./channel-texts";
import { database, type Queryable, type Transaction } from "./database";
import { readPeople } from "./email-meeting-people";
import { type Offer, type OfferDependencies, offerText, offerTimes, readOffers, readTerms, timeFits } from "./email-meeting-offers";
import { attendeeNames, MEETING_REPLIES, rearmExpiry, recordMeetingReply, sendMeetingNotice, stopRequested } from "./email-meetings";
import { type CreatedEvent, googleCalendarConfigFromEnvironment, type HostCalendar, openHostCalendar } from "./google-calendar";
import { type JobHandler, publishJob } from "./jobs";
import { openToken, type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// Booking an email meeting (host-email-cc design 5), on the group meeting's
// path rather than app.bookings: the meeting holds its own calendar_id,
// event_id and event_attempt, and its event ID is the meeting's 32 hex digits
// with event_attempt in base 32, fixed before dispatch, as groupEventId does.
//
// settleOffer moves an open meeting to booking (or, with check_first and
// agreement alone, to awaiting_host with one host notice) and publishes the
// booking job. The job, in three steps:
//   1. under the meeting row and the host's booking lock, rechecks the time
//      against the host's calendars with requests, group meetings and other
//      email meetings as busy, and fixes the event's calendar and ID;
//   2. inserts the event with the attendees as guests, so Google emails the
//      invitations; a duplicate or uncertain insert is read back by its ID;
//   3. records what the calendar holds: booked, with one reply in the thread
//      and one host notice; or, for a time that no longer fits or a refused
//      write, the offer gone, the meeting offering again and new times in one
//      reply. An unknown outcome fails the attempt, so the job reconciles.

export const EMAIL_MEETING_BOOKING_JOB = "email_meeting_booking";
const BOOKING_ATTEMPTS = 8;

export type BookingDependencies = OfferDependencies & { readonly tokenKey: TokenKey };

export function bookingDependenciesFromEnvironment(): BookingDependencies {
  const tokenKey = tokenKeyFromEnvironment();
  return { calendar: googleCalendarConfigFromEnvironment(), db: database(), tokenKey, tokenKeys: [tokenKey] };
}

export function meetingEventId(meeting: { readonly id: string; readonly event_attempt: number }) {
  return `${eventIdFor(meeting.id)}${meeting.event_attempt > 0 ? meeting.event_attempt.toString(32) : ""}`;
}

type Locked = {
  readonly id: string;
  readonly host_account_id: string;
  readonly state: string;
  readonly check_first: boolean;
  readonly settled_offer_id: string | null;
  readonly booking_attempt: string | null;
  readonly calendar_id: string | null;
  readonly event_id: string | null;
  readonly event_attempt: number;
  readonly language: RequestLanguage;
  readonly timezone: string;
  readonly subject_ciphertext: string | null;
  readonly sealed_key_id: string;
  readonly location_mode: "online" | "in_person" | null;
  readonly place: string | null;
};

async function lockMeeting(tx: Transaction, meetingId: string) {
  const [row] = await tx<Locked[]>`
    select id, host_account_id, state, check_first, settled_offer_id, booking_attempt, calendar_id, event_id, event_attempt,
           language, timezone, subject_ciphertext, sealed_key_id, location_mode, place
    from app.email_meetings where id = ${meetingId} for update
  `;
  return row ?? null;
}

export type SettleOutcome = "booking" | "awaiting_host" | "not_open" | "no_offer";

// The zones a time is shown in: the host's, then each one a person named.
export async function meetingZones(q: Queryable, meetingId: string) {
  const rows = await q<{ timezone: string | null }[]>`
    select m.timezone from app.email_meetings m where m.id = ${meetingId}
    union all
    select p.timezone from app.email_meeting_people p where p.meeting_id = ${meetingId} and p.timezone is not null
  `;
  return [...new Set(rows.map((row) => row.timezone).filter((zone): zone is string => Boolean(zone)))];
}

// Settles an open offer (design 5). With `byHost` false the caller found every
// present attendee agreeing: a meeting whose host asked to check first waits
// for the host instead, and the host is told once.
export async function settleOffer(tx: Transaction, deps: Pick<BookingDependencies, "tokenKeys">, meetingId: string, offerId: string, byHost: boolean): Promise<SettleOutcome> {
  const meeting = await lockMeeting(tx, meetingId);
  if (!meeting || (meeting.state !== "offering" && meeting.state !== "awaiting_host")) return "not_open";
  const [offer] = await tx<{ id: string; starts_at: Date; ends_at: Date }[]>`
    select id, starts_at, ends_at from app.email_meeting_offers where id = ${offerId} and meeting_id = ${meetingId} and state = 'open'
  `;
  if (!offer) return "no_offer";

  if (!byHost && meeting.check_first) {
    await tx`
      update app.email_meetings set state = 'awaiting_host', settled_offer_id = ${offer.id}, updated_at = now() where id = ${meetingId}
    `;
    const names = (await attendeeNames(tx, deps.tokenKeys, meetingId)).join(", ");
    const time = offerText(offer.starts_at, offer.ends_at, [meeting.timezone])[0];
    await sendMeetingNotice(
      tx,
      deps,
      meeting.host_account_id,
      EMAIL_MEETING_NOTICES[meeting.language].awaitingHost(names, time!),
      `email_meeting_awaiting:${meetingId}:${offer.id}`,
    );
    return "awaiting_host";
  }

  const [attempt] = await tx<{ id: string }[]>`select gen_random_uuid() as id`;
  await tx`
    update app.email_meetings
    set state = 'booking', settled_offer_id = ${offer.id}, booking_attempt = ${attempt!.id}, booking_started_at = now(), updated_at = now()
    where id = ${meetingId}
  `;
  await publishJob(tx, {
    dedupeKey: `${meetingId}:${attempt!.id}`,
    kind: EMAIL_MEETING_BOOKING_JOB,
    maxAttempts: BOOKING_ATTEMPTS,
    payload: { attempt: attempt!.id, meetingId },
  });
  return "booking";
}

// Records an attendee's agreement to an open offer and settles it when every
// attendee agrees (design 5). The meeting row is locked first, so two last
// agreements arriving together are counted one after the other and settle once.
export async function recordAgreement(
  tx: Transaction,
  deps: Pick<BookingDependencies, "tokenKeys">,
  agreement: { readonly meetingId: string; readonly offerId: string; readonly personId: string; readonly providerMessageId: string },
) {
  await tx`select id from app.email_meetings where id = ${agreement.meetingId} for update`;
  await tx`
    insert into app.email_meeting_agreements (meeting_id, offer_id, person_id, provider_message_id)
    values (${agreement.meetingId}, ${agreement.offerId}, ${agreement.personId}, ${agreement.providerMessageId})
    on conflict (offer_id, person_id) do nothing
  `;
  return settleIfAgreed(tx, deps, agreement.meetingId, agreement.offerId);
}

// Settles the offer when every attendee agrees; the caller holds the meeting row.
async function settleIfAgreed(tx: Transaction, deps: Pick<BookingDependencies, "tokenKeys">, meetingId: string, offerId: string) {
  const [row] = await tx<{ missing: number }[]>`
    select count(*)::int as missing from app.email_meeting_people p
    where p.meeting_id = ${meetingId} and p.role = 'attendee'
      and not exists (select 1 from app.email_meeting_agreements a where a.offer_id = ${offerId} and a.person_id = p.id)
  `;
  if (row!.missing > 0) return null;
  return settleOffer(tx, deps, meetingId, offerId, false);
}

type Written =
  | { readonly kind: "event"; readonly event: CreatedEvent }
  | { readonly kind: "removed" }
  | { readonly kind: "rejected" }
  | { readonly kind: "uncertain" };

async function readEvent(calendar: HostCalendar, calendarId: string, eventId: string): Promise<Written | { readonly kind: "absent" }> {
  const read = await calendar.getEvent(calendarId, eventId);
  if (read.outcome === "absent") return { kind: "absent" };
  if (read.outcome !== "found") return { kind: "uncertain" };
  return read.event.status === "cancelled" ? { kind: "removed" } : { event: read.event, kind: "event" };
}

// The meeting's subject, which titles its event.
export function meetingSubject(keys: readonly TokenKey[], meeting: Pick<Locked, "id" | "subject_ciphertext" | "sealed_key_id">) {
  if (!meeting.subject_ciphertext) return null;
  return openToken(keys, { ciphertext: meeting.subject_ciphertext, keyId: meeting.sealed_key_id }, `email_meeting_subject:${meeting.id}`);
}

// Releases the settled time (design 5): the offer is gone, the meeting offers
// again, and one reply gives new times.
async function release(tx: Transaction, deps: BookingDependencies, meeting: Locked, offer: Offer, removed: boolean) {
  await tx`update app.email_meeting_offers set state = 'gone', updated_at = now() where id = ${offer.id}`;
  // Stopped while it was booking: the stop reply was the last word.
  if (await stopRequested(tx, meeting.id)) {
    await tx`
      update app.email_meetings
      set state = 'stopped', ended_at = now(), settled_offer_id = null, booking_attempt = null, booking_started_at = null,
          calendar_id = null, event_id = null, updated_at = now()
      where id = ${meeting.id}
    `;
    return;
  }
  await tx`
    update app.email_meetings
    set state = 'offering', settled_offer_id = null, booking_attempt = null, booking_started_at = null, calendar_id = null,
        event_id = null, event_attempt = least(event_attempt + ${removed ? 1 : 0}, 31), updated_at = now()
    where id = ${meeting.id}
  `;
  await tx`delete from app.email_meeting_agreements where offer_id = ${offer.id}`;
  const zones = await meetingZones(tx, meeting.id);
  let fresh: Offer[] = [];
  try {
    fresh = await offerTimes(tx, deps, meeting.id);
  } catch {
    fresh = [];
  }
  const was = offerText(offer.start, offer.end, zones).join(" / ");
  const lines = fresh.map((entry, index) => `${index + 1}. ${offerText(entry.start, entry.end, zones).join(" / ")}`);
  const text =
    meeting.language === "ko"
      ? `${was}은(는) 이제 비어 있지 않습니다.${lines.length ? ` 대신 가능한 시간입니다:\n${lines.join("\n")}\n어느 시간이 좋은지 답해 주세요.` : " 다른 날짜를 알려 주세요."}`
      : `${was} is no longer free.${lines.length ? ` These times are:\n${lines.join("\n")}\nReply with the one that works.` : " Please suggest other days."}`;
  await recordMeetingReply(tx, deps, meeting.id, "offers", text, `offers:${offer.id}`);
  await rearmExpiry(tx, meeting.id, `release:${offer.id}`);
}

export type BookingOutcome = "booked" | "released" | "skipped";

export function createEmailMeetingBookingHandler(load: () => BookingDependencies = bookingDependenciesFromEnvironment): JobHandler {
  const handler: JobHandler = async (_tx, job): Promise<{ outcome: BookingOutcome }> => {
    const meetingId = typeof job.payload.meetingId === "string" ? job.payload.meetingId : null;
    const attempt = typeof job.payload.attempt === "string" ? job.payload.attempt : null;
    if (!meetingId || !attempt) return { outcome: "skipped" };
    const deps = load();

    // Step 1: recheck and fix the event's place, under the meeting row and the host lock.
    const reserved = await deps.db.begin(async (tx) => {
      const meeting = await lockMeeting(tx, meetingId);
      if (!meeting || meeting.state !== "booking" || meeting.booking_attempt !== attempt) return null;
      await lockHost(tx, meeting.host_account_id);
      const offer = (await readOffers(tx, meetingId, ["open", "booked"])).find((entry) => entry.id === meeting.settled_offer_id);
      if (!offer) return null;
      // A place already fixed was dispatched before: only reconciled, never rechecked.
      if (meeting.event_id && meeting.calendar_id) return { meeting, offer };

      const terms = (await readTerms(tx, meetingId))!;
      if (!(await timeFits(tx, deps, terms, offer.start, offer.end))) {
        await release(tx, deps, meeting, offer, false);
        return "released" as const;
      }
      const [settings] = await tx<{ settings: ConfirmedSettings }[]>`select settings from app.host_settings where host_account_id = ${meeting.host_account_id}`;
      const calendarId = settings!.settings.bookingCalendar.id;
      const eventId = meetingEventId(meeting);
      await tx`update app.email_meetings set calendar_id = ${calendarId}, event_id = ${eventId}, updated_at = now() where id = ${meetingId}`;
      return { meeting: { ...meeting, calendar_id: calendarId, event_id: eventId }, offer };
    });
    if (reserved === null) return { outcome: "skipped" };
    if (reserved === "released") return { outcome: "released" };
    const { meeting, offer } = reserved;

    // Step 2: the one event, or the one already there.
    const people = await readPeople(deps.db, deps.tokenKeys, meetingId);
    const attendees = people.filter((person) => person.role === "attendee").map((person) => ({ email: person.address, name: person.name ?? person.address }));
    const [first, ...rest] = attendees;
    const subject = meetingSubject(deps.tokenKeys, meeting);
    const mode = meeting.location_mode ?? "online";
    const payload = {
      ...buildEventPayload({
        attendees: [first ?? { email: "", name: "" }, ...rest],
        bookingId: meeting.id,
        end: offer.end.toISOString(),
        hostTimezone: meeting.timezone,
        linkPlan: mode === "online" ? { kind: "google_meet" } : null,
        location: meeting.place,
        mode,
        purpose: subject,
        start: offer.start.toISOString(),
      }),
      ...(first ? {} : { attendees: [] }),
      id: meeting.event_id!,
    };
    const calendar = await openHostCalendar({ config: deps.calendar, db: deps.db, tokenKeys: deps.tokenKeys }, meeting.host_account_id);
    const inserted = await calendar.insertEvent(meeting.calendar_id!, payload);
    let written: Written;
    if (inserted.outcome === "created") written = { event: inserted.event, kind: "event" };
    else if (inserted.outcome === "rejected") written = { kind: "rejected" };
    else {
      const read = await readEvent(calendar, meeting.calendar_id!, meeting.event_id!);
      written = read.kind === "absent" ? { kind: "uncertain" } : read;
    }
    if (written.kind === "uncertain") throw new Error("The email meeting's event write is uncertain.");

    // Step 3: what the calendar holds is what is recorded.
    return deps.db.begin(async (tx) => {
      const current = await lockMeeting(tx, meetingId);
      if (!current || current.state !== "booking" || current.booking_attempt !== attempt) return { outcome: "skipped" as const };
      if (written.kind !== "event") {
        await release(tx, deps, current, offer, written.kind === "removed");
        if (written.kind === "rejected") {
          const names = (await attendeeNames(tx, deps.tokenKeys, meetingId)).join(", ");
          await sendMeetingNotice(tx, deps, current.host_account_id, EMAIL_MEETING_NOTICES[current.language].rejected(names), `email_meeting_rejected:${meetingId}:${attempt}`);
        }
        return { outcome: "released" as const };
      }
      // Stopped while booking: the event stays and the host is told, but the
      // thread gets nothing more.
      const stopped = await stopRequested(tx, meetingId);
      await tx`
        update app.email_meetings
        set state = ${stopped ? "stopped" : "booked"}, ended_at = ${stopped ? new Date() : null},
            booked_start = ${offer.start}, booked_end = ${offer.end}, booked_at = now(),
            event_evidence = ${tx.json({ eventId: current.event_id, iCalUID: written.event.iCalUID } as Parameters<typeof tx.json>[0])},
            updated_at = now()
        where id = ${meetingId}
      `;
      await tx`update app.email_meeting_offers set state = 'booked', updated_at = now() where id = ${offer.id}`;
      const zones = await meetingZones(tx, meetingId);
      const time = offerText(offer.start, offer.end, zones).join(" / ");
      const names = (await attendeeNames(tx, deps.tokenKeys, meetingId)).join(", ");
      if (!stopped) {
        await recordMeetingReply(
          tx,
          deps,
          meetingId,
          "booked",
          current.language === "ko" ? `${time}로 예약했습니다. Google 캘린더 초대가 곧 도착합니다.` : `Booked for ${time}. The Google Calendar invitation is on its way.`,
          `booked:${meetingId}`,
        );
      }
      await sendMeetingNotice(tx, deps, current.host_account_id, EMAIL_MEETING_NOTICES[current.language].booked(names, offerText(offer.start, offer.end, [current.timezone])[0]!), `email_meeting_booked:${meetingId}`);
      return { outcome: "booked" as const };
    });
  };
  // Attempts spent (Google unreachable, a grant revoked, a write left
  // uncertain): the meeting must not stay booking, holding the time and
  // escaping stop, cancel, expiry and cleanup. The time is released with a new
  // event ID, the thread gets other times and the host is told.
  handler.onExhausted = async (tx, job) => {
    const meetingId = typeof job.payload.meetingId === "string" ? job.payload.meetingId : null;
    const attempt = typeof job.payload.attempt === "string" ? job.payload.attempt : null;
    if (!meetingId || !attempt) return;
    const meeting = await lockMeeting(tx, meetingId);
    if (!meeting || meeting.state !== "booking" || meeting.booking_attempt !== attempt) return;
    const offer = (await readOffers(tx, meetingId, ["open", "booked"])).find((entry) => entry.id === meeting.settled_offer_id);
    const deps = load();
    if (offer) await release(tx, deps, meeting, offer, true);
    else
      await tx`
        update app.email_meetings set state = 'offering', settled_offer_id = null, booking_attempt = null, booking_started_at = null,
          calendar_id = null, event_id = null, event_attempt = least(event_attempt + 1, 31), updated_at = now()
        where id = ${meetingId}
      `;
    const names = (await attendeeNames(tx, deps.tokenKeys, meetingId)).join(", ");
    await sendMeetingNotice(tx, deps, meeting.host_account_id, EMAIL_MEETING_NOTICES[meeting.language].bookingFailed(names), `email_meeting_failed:${meetingId}:${attempt}`);
  };
  return handler;
}

// Cancels a meeting for the host (design 8): a booked event is deleted
// through Google, which emails the cancellation, then the meeting ends as
// cancelled with one reply in the thread. An open meeting ends the same way
// with nothing to delete. Returns false for one already ended.
export async function cancelMeeting(deps: BookingDependencies, meetingId: string) {
  const [meeting] = await deps.db<{ state: string; host_account_id: string; calendar_id: string | null; event_id: string | null; booked_at: Date | null }[]>`
    select state, host_account_id, calendar_id, event_id, booked_at from app.email_meetings where id = ${meetingId}
  `;
  // A stopped meeting whose event was booked can still be cancelled by the host.
  const stoppedBooked = meeting?.state === "stopped" && meeting.booked_at !== null;
  if (!meeting || (!["offering", "awaiting_host", "booked"].includes(meeting.state) && !stoppedBooked)) return false;
  if ((meeting.state === "booked" || stoppedBooked) && meeting.calendar_id && meeting.event_id) {
    const calendar = await openHostCalendar({ config: deps.calendar, db: deps.db, tokenKeys: deps.tokenKeys }, meeting.host_account_id);
    const deleted = await calendar.deleteEvent(meeting.calendar_id, meeting.event_id);
    if (deleted.outcome === "uncertain") throw new Error("The email meeting's event deletion is uncertain.");
    if (deleted.outcome === "rejected") return false;
  }
  return deps.db.begin(async (tx) => {
    const [ended] = await tx<{ language: RequestLanguage; host_account_id: string }[]>`
      update app.email_meetings set state = 'cancelled', ended_at = now(), updated_at = now()
      where id = ${meetingId} and (state in ('offering', 'awaiting_host', 'booked') or (state = 'stopped' and booked_at is not null))
      returning language, host_account_id
    `;
    if (!ended) return false;
    // The thread was told Thyme stepped away; Google's cancellation is enough there.
    if (stoppedBooked) return true;
    const [host] = await tx<{ name: string | null }[]>`
      select coalesce(s.settings ->> 'displayName', a.display_name) as name
      from app.host_accounts a left join app.host_settings s on s.host_account_id = a.id where a.id = ${ended.host_account_id}
    `;
    await recordMeetingReply(tx, deps, meetingId, "cancelled", MEETING_REPLIES.cancelled[ended.language](host?.name?.trim() || "The host"), `cancelled:${meetingId}`);
    return true;
  });
}
