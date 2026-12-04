import type { RequestLanguage } from "../contracts/request";
import { fold, icsDate, icsText } from "./booking-emails";
import { roomPurpose } from "./channel-texts";
import type { Transaction } from "./database";
import { enqueueEmail, frozenSender, senderAddress } from "./email-delivery";
import type { GroupInvitationParameters } from "./email-templates";
import type { TokenKey } from "./token-encryption";

// Invitations by email at confirmation (group-chat-scheduling design 20). When
// a room meeting is booked the service emails one invitation of its own to
// each address it does not leave to Google: in a meeting with no host, every
// done participant's address (the one Google verified, or the one typed on a
// painted answer); in a hosted meeting, an address typed on a painted answer,
// which is never put on the host's Google event. The invitation gives what and
// when, the place or Meet link when there is one, the calendar file, and a
// calendar part that merges with that file. Each address once per meeting
// (the caller passes each address once), each participation at most one (the
// dedupe key), at most GROUP_INVITATIONS_PER_ADDRESS_DAY to one address in 24
// hours across meetings, and the delivery is sent only while the meeting
// stays booked and the address is still that participation's
// (email-delivery.ts).

// The most group invitations one address gets in 24 hours, across meetings. A
// typed address is not verified, so this bounds what anyone with meetings'
// links can make the service send one address. Past it the address is simply
// not emailed; nothing tells anyone.
export const GROUP_INVITATIONS_PER_ADDRESS_DAY = 3;

// The UID a meeting with no host's calendar file and its invitations share. A
// hosted meeting's file, and its invitations, take its Google event's iCalUID
// instead, when Google gave one.
export function groupMeetingUid(groupId: string) {
  return `${groupId}@findmeatime.com`;
}

// The calendar part of a group invitation: a METHOD:REQUEST for one attendee,
// the recipient, with no reply asked for, organized by the product's sending
// address, which takes no replies, with the room's calendar file's UID and its
// place or Meet link. No other member is on it, and the recipient carries no
// name, since a painted answer's name is typed by whoever painted it.
export function groupInvitationFile(meeting: {
  readonly uid: string;
  readonly purpose: string;
  readonly start: string;
  readonly end: string;
  readonly stamp: string;
  readonly location: string | null;
  readonly organizer: string;
  readonly attendee: string;
}) {
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//Find Me a Time//Group meeting//EN",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${meeting.uid}`,
    `DTSTAMP:${icsDate(meeting.stamp)}`,
    `DTSTART:${icsDate(meeting.start)}`,
    `DTEND:${icsDate(meeting.end)}`,
    `SUMMARY:${icsText(roomPurpose(meeting.purpose))}`,
    ...(meeting.location ? [`LOCATION:${icsText(meeting.location)}`] : []),
    "STATUS:CONFIRMED",
    "SEQUENCE:0",
    `ORGANIZER;CN=Thyme:mailto:${meeting.organizer}`,
    `ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:${meeting.attendee}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(fold).join("\r\n")}\r\n`;
}

// typed: the address was typed on a painted answer, never verified; the cap is on these alone.
export type GroupInvitee = { readonly requestId: string; readonly email: string; readonly typed: boolean };

// One group_invitation per invitee, in the booking's transaction, keyed by the
// meeting and the participation, so a repeated confirmation records none
// twice. A typed address that already got GROUP_INVITATIONS_PER_ADDRESS_DAY
// invitations as a typed one in the last 24 hours is skipped. An address its
// owner answered with through Google is never capped and never counted, so
// nobody can use up a member's invitation by typing their address elsewhere.
// Each typed address is locked (in address order, so two
// bookings never wait on each other in a circle) before it is counted, so two
// bookings at once cannot both take its last one. Returns how many it
// recorded.
export async function enqueueGroupInvitations(
  tx: Transaction,
  options: {
    readonly group: { readonly id: string; readonly purpose: string; readonly timezone: string; readonly language: RequestLanguage };
    readonly start: Date;
    readonly end: Date;
    readonly calendarUrl: string;
    readonly invitees: readonly GroupInvitee[];
    readonly tokenKey: TokenKey;
    // A hosted meeting's: its event's UID, and its place or Google Meet link.
    readonly uid?: string;
    readonly place?: string | null;
    readonly joinUrl?: string | null;
  },
) {
  const { group } = options;
  const parameters: GroupInvitationParameters = {
    end: options.end.toISOString(),
    groupId: group.id,
    joinUrl: options.joinUrl ?? null,
    place: options.place ?? null,
    purpose: group.purpose,
    start: options.start.toISOString(),
    timezone: group.timezone,
  };
  const stamp = new Date().toISOString();
  const byAddress = [...options.invitees].sort((a, b) => (a.email.toLowerCase() < b.email.toLowerCase() ? -1 : 1));
  let recorded = 0;
  for (const invitee of byAddress) {
    if (invitee.typed) {
      const address = invitee.email.toLowerCase();
      await tx`select pg_advisory_xact_lock(hashtextextended(${`app.group_invitation_address:${address}`}, 0))`;
      const [sent] = await tx<{ count: number }[]>`
        select count(*)::int as count from app.email_deliveries d join app.requests r on r.id = d.request_id
        where d.kind = 'group_invitation' and d.created_at > now() - interval '24 hours' and lower(d.recipients[1]) = ${address}
          and r.edit_token_hash is not null
      `;
      if ((sent?.count ?? 0) >= GROUP_INVITATIONS_PER_ADDRESS_DAY) continue;
    }
    const file = groupInvitationFile({
      ...parameters,
      attendee: invitee.email,
      location: parameters.place ?? parameters.joinUrl ?? null,
      organizer: senderAddress(),
      stamp,
      uid: options.uid ?? groupMeetingUid(group.id),
    });
    const { created } = await enqueueEmail(tx, {
      attachments: [{ content: Buffer.from(file, "utf8").toString("base64"), filename: "invite.ics", type: "text/calendar; method=REQUEST; charset=UTF-8" }],
      dedupeKey: `${group.id}:${invitee.requestId}`,
      from: frozenSender(),
      kind: "group_invitation",
      language: group.language,
      parameters,
      recipient: invitee.email,
      requestId: invitee.requestId,
      secrets: { calendarUrl: options.calendarUrl },
      tokenKey: options.tokenKey,
    });
    if (created) recorded += 1;
  }
  return recorded;
}
