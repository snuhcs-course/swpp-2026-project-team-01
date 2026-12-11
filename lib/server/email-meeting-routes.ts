import { z } from "zod";
import { EMAIL_MEETING_ACTIONS, type EmailMeetingItem } from "../contracts/email-meeting";
import { type ChatRouteDependencies, chatDependenciesFromEnvironment, json } from "./chat-routes";
import type { Queryable } from "./database";
import { type BookingDependencies, bookingDependenciesFromEnvironment, cancelMeeting, meetingSubject, settleOffer } from "./email-meeting-booking";
import { attendeeNames } from "./email-meetings";
import { authenticatedHost } from "./host-request-routes";
import { crossSiteRefusal } from "./same-origin";
import type { TokenKey } from "./token-encryption";

// Web routes for the host's email meetings in /app (host-email-cc task 5.3):
//   GET  /api/host/email-meetings                    the list
//   POST /api/host/email-meetings/{meetingId}        Name this time or Cancel
// Each authenticates the host as the request routes do; another host's
// meeting and an unknown ID answer the same 404. No participant address leaves.

export async function listEmailMeetings(q: Queryable, keys: readonly TokenKey[], hostAccountId: string): Promise<EmailMeetingItem[]> {
  const rows = await q<
    {
      id: string;
      state: EmailMeetingItem["state"];
      timezone: string;
      subject_ciphertext: string | null;
      sealed_key_id: string;
      settled_start: Date | null;
      settled_end: Date | null;
      booked_start: Date | null;
      booked_end: Date | null;
      created_at: Date;
    }[]
  >`
    select m.id, m.state, m.timezone, m.subject_ciphertext, m.sealed_key_id, o.starts_at as settled_start, o.ends_at as settled_end,
           m.booked_start, m.booked_end, m.created_at
    from app.email_meetings m left join app.email_meeting_offers o on o.id = m.settled_offer_id
    where m.host_account_id = ${hostAccountId}
    order by m.created_at desc
    limit 100
  `;
  return Promise.all(
    rows.map(async (row) => ({
      attendees: await attendeeNames(q, keys, row.id),
      booked: row.booked_start && row.booked_end ? { end: row.booked_end.toISOString(), start: row.booked_start.toISOString() } : null,
      createdAt: row.created_at.toISOString(),
      id: row.id,
      settled: row.state === "awaiting_host" && row.settled_start && row.settled_end ? { end: row.settled_end.toISOString(), start: row.settled_start.toISOString() } : null,
      state: row.state,
      subject: meetingSubject(keys, row),
      timezone: row.timezone,
    })),
  );
}

export function createEmailMeetingListHandler(load: () => ChatRouteDependencies = chatDependenciesFromEnvironment, booking: () => Pick<BookingDependencies, "tokenKeys"> = bookingDependenciesFromEnvironment) {
  return async (request: Request) => {
    const deps = load();
    const host = await authenticatedHost(deps, request);
    if (!host.hostAccountId) return host.refusal!;
    return json({ meetings: await listEmailMeetings(deps.db, booking().tokenKeys, host.hostAccountId) });
  };
}

const actionBody = z.object({ action: z.enum(EMAIL_MEETING_ACTIONS) }).strict();
type Context = { readonly params: Promise<{ readonly meetingId: string }> };

export function createEmailMeetingActionHandler(load: () => ChatRouteDependencies = chatDependenciesFromEnvironment, booking: () => BookingDependencies = bookingDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: true });
    if (refused) return refused;
    const host = await authenticatedHost(deps, request);
    if (!host.hostAccountId) return host.refusal!;

    const id = z.uuid().safeParse((await context.params).meetingId);
    const body = actionBody.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ code: "invalid_input", error: "Choose Name this time or Cancel." }, 400);
    const [meeting] = id.success
      ? await deps.db<{ id: string; state: string; settled_offer_id: string | null }[]>`
          select id, state, settled_offer_id from app.email_meetings where id = ${id.data} and host_account_id = ${host.hostAccountId}
        `
      : [];
    if (!meeting) return json({ code: "meeting_unavailable", error: "This email meeting is not available." }, 404);

    const services = booking();
    if (body.data.action === "settle") {
      if (meeting.state !== "awaiting_host" || !meeting.settled_offer_id) return json({ code: "meeting_closed", error: "This meeting is not waiting for you." }, 409);
      const outcome = await deps.db.begin((tx) => settleOffer(tx, services, meeting.id, meeting.settled_offer_id!, true));
      if (outcome !== "booking") return json({ code: "meeting_closed", error: "That time can no longer be booked." }, 409);
    } else {
      const cancelled = await cancelMeeting(services, meeting.id);
      if (!cancelled) return json({ code: "meeting_closed", error: "This meeting could not be cancelled. Try again." }, 409);
    }
    const [item] = (await listEmailMeetings(deps.db, services.tokenKeys, host.hostAccountId)).filter((entry) => entry.id === meeting.id);
    return json({ meeting: item ?? null });
  };
}
