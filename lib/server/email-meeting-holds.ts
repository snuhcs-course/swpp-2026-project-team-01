import type { Queryable } from "./database";
import type { BusyInterval } from "./feasibility";

// The host's email meetings booked, or being booked with their event fixed
// under the host's booking lock, in a span (design 5), as
// busy time: a request's recheck and another email meeting's count them even
// before their event can be read. The event ID lets a caller drop one whose
// event it already reads from the calendar.
export async function emailMeetingHolds(q: Queryable, hostAccountId: string, span: { readonly start: Date; readonly end: Date }, exceptMeetingId: string | null = null) {
  const rows = await q<{ event_id: string | null; starts_at: Date; ends_at: Date }[]>`
    select m.event_id, coalesce(m.booked_start, o.starts_at) as starts_at, coalesce(m.booked_end, o.ends_at) as ends_at
    from app.email_meetings m left join app.email_meeting_offers o on o.id = m.settled_offer_id
    where m.host_account_id = ${hostAccountId} and m.id is distinct from ${exceptMeetingId} and (m.state = 'booked' or (m.state = 'stopped' and m.booked_at is not null) or (m.state = 'booking' and m.event_id is not null))
      and coalesce(m.booked_end, o.ends_at) > ${span.start} and coalesce(m.booked_start, o.starts_at) < ${span.end}
  `;
  return rows.map((row) => ({
    busy: {
      allDay: false,
      end: row.ends_at.getTime(),
      endpoint: { kind: "unknown", reason: "no_location" },
      meeting: false,
      start: row.starts_at.getTime(),
    } satisfies BusyInterval as BusyInterval,
    eventId: row.event_id,
  }));
}
