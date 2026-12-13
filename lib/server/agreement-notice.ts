import { isValidTimeZone } from "../contracts/timezone";
import type { RequestLanguage } from "../contracts/request";
import { bookingUrl } from "./booking-links";
import { type Queryable, type Transaction } from "./database";
import { enqueueEmail } from "./email-delivery";
import { openRequestBookingId } from "./request-start";
import { appOriginsFromEnvironment } from "./same-origin";
import { type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// What the guest sent the host when they agreed to a proposal
// (guest-email-and-agree-notices design 4; issue #179). One summary, read from
// the agreed proposal version's own records, feeds every channel's notice: the
// linked iMessage or WhatsApp text here, and the agreement email
// (#178) can render the same fields. It carries no booking link.

export type AgreementSummary = {
  readonly version: number;
  readonly language: RequestLanguage;
  readonly hostName: string;
  readonly hostNameFallback: boolean;
  readonly requesterName: string;
  readonly requesterNameFallback: boolean;
  readonly purpose: string | null;
  readonly start: Date;
  readonly end: Date;
  // The guest's timezone, named in the time line.
  readonly timezone: string;
  readonly durationMinutes: number;
  readonly mode: "online" | "in_person";
  // The place of an in-person meeting, or null.
  readonly location: string | null;
  // A change to a booked meeting: the booked meeting stands until the host
  // approves this version.
  readonly changesBooking: boolean;
};

// The agreed version's summary, or null when that version has no agreement or
// the request is gone.
export async function readAgreementSummary(q: Queryable, requestId: string, version: number): Promise<AgreementSummary | null> {
  const [row] = await q<
    {
      changes_booking: boolean;
      end_at: Date;
      host_name: string | null;
      language: string | null;
      location: string | null;
      mode: string | null;
      purpose: string | null;
      requester_name: string | null;
      start_at: Date;
      timezone: string | null;
    }[]
  >`
    select p.start_at, p.end_at, p.details ->> 'mode' as mode, p.details ->> 'location' as location,
           r.requester_name, r.details ->> 'purpose' as purpose, r.details ->> 'timezone' as timezone,
           r.details ->> 'language' as language,
           s.settings ->> 'displayName' as host_name,
           exists (select 1 from app.bookings b where b.request_id = r.id and b.state = 'confirmed') as changes_booking
    from app.proposals p
    join app.requests r on r.id = p.request_id
    left join app.host_settings s on s.host_account_id = r.host_account_id
    where p.request_id = ${requestId} and p.version = ${version}
      and exists (select 1 from app.agreements a where a.proposal_id = p.id)
  `;
  if (!row) return null;

  const mode = row.mode === "in_person" ? "in_person" : "online";
  const language = row.language === "ko" ? "ko" : "en";
  const hostName = row.host_name?.trim();
  const requesterName = row.requester_name?.trim();
  return {
    changesBooking: row.changes_booking,
    durationMinutes: Math.round((row.end_at.getTime() - row.start_at.getTime()) / 60_000),
    end: row.end_at,
    hostName: hostName || (language === "ko" ? "호스트" : "Your host"),
    hostNameFallback: !hostName,
    language,
    location: mode === "in_person" ? row.location?.trim() || null : null,
    mode,
    purpose: row.purpose?.trim() || null,
    requesterName: requesterName || (language === "ko" ? "게스트" : "You"),
    requesterNameFallback: !requesterName,
    start: row.start_at,
    timezone: row.timezone && isValidTimeZone(row.timezone) ? row.timezone : "UTC",
    version,
  };
}

// The date and time in the guest's timezone, with the zone named.
export function agreementWhen(summary: Pick<AgreementSummary, "start" | "end" | "timezone" | "language">) {
  const zone = summary.timezone;
  if (summary.language === "ko") {
    const day = new Intl.DateTimeFormat("ko-KR", { day: "numeric", month: "long", timeZone: zone, weekday: "short", year: "numeric" }).format(summary.start);
    const clock = new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit", timeZone: zone });
    return `${day} ${clock.format(summary.start)}–${clock.format(summary.end)} (${zone})`;
  }
  const day = new Intl.DateTimeFormat("en-US", { day: "numeric", month: "short", timeZone: zone, weekday: "short", year: "numeric" }).format(summary.start);
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: zone });
  return `${day}, ${clock.format(summary.start)}–${clock.format(summary.end)} (${zone})`;
}

export function agreementWhere(summary: Pick<AgreementSummary, "mode" | "location" | "language">) {
  if (summary.mode === "online") return summary.language === "ko" ? "온라인" : "Online";
  if (summary.language === "ko") return summary.location ? `대면 · ${summary.location}` : "대면";
  return summary.location ? `In person at ${summary.location}` : "In person";
}

// The fixed lines of the notice, in the request's language.
export function agreementDetailLines(summary: AgreementSummary) {
  if (summary.language === "ko") return [
    `참석자: ${summary.hostName}, ${summary.requesterName}`,
    ...(summary.purpose ? [`목적: ${summary.purpose}`] : []),
    `시간: ${agreementWhen(summary)}`,
    `소요 시간: ${summary.durationMinutes}분`,
    `장소: ${agreementWhere(summary)}`,
  ];
  return [
    `People: ${summary.hostName} and ${summary.requesterName}`,
    ...(summary.purpose ? [`Purpose: ${summary.purpose}`] : []),
    `When: ${agreementWhen(summary)}`,
    `Length: ${summary.durationMinutes} minutes`,
    `Where: ${agreementWhere(summary)}`,
  ];
}

// The chat text: what was sent, that it waits for the host's approval and is
// not booked (or, for a change, that the booked meeting stands), without a link.
export function agreementNoticeText(summary: AgreementSummary) {
  if (summary.language === "ko") {
    const status = summary.changesBooking
      ? `${summary.hostName}님의 승인을 기다리고 있어요. 그동안 기존 예약은 그대로 유지돼요.`
      : "호스트의 승인을 기다리고 있어요. 아직 예약되지 않았어요.";
    return [
      `🔔 ${summary.hostName}님에게 일정 제안을 보냈어요:`,
      ...agreementDetailLines(summary).map((line) => `- ${line}`),
      "",
      status,
      "결정되면 이 대화로 알려드릴게요.",
    ].join("\n");
  }
  const status = summary.changesBooking
    ? `It is waiting for ${summary.hostName}'s approval. Your booked meeting stays as it is until then.`
    : `It is waiting for ${summary.hostName}'s approval and is not booked yet.`;
  return [
    `🔔 You sent this to ${summary.hostName}:`,
    ...agreementDetailLines(summary).map((line) => `- ${line}`),
    "",
    status,
    "I'll tell you here when they decide.",
  ].join("\n");
}

export type AgreementEmailDependencies = { readonly origin: string; readonly tokenKey: TokenKey; readonly tokenKeys?: readonly TokenKey[] };

export function agreementEmailDependenciesFromEnvironment(): AgreementEmailDependencies {
  return { origin: appOriginsFromEnvironment().appOrigin, tokenKey: tokenKeyFromEnvironment() };
}

// Record the guest's copy with the agreement, one frozen delivery per version.
export async function enqueueAgreementEmail(tx: Transaction, requestId: string, version: number, deps: AgreementEmailDependencies) {
  const summary = await readAgreementSummary(tx, requestId, version);
  const [request] = await tx<{ contact_email: string | null; language: string | null }[]>`
    select contact_email, details ->> 'language' as language from app.requests where id = ${requestId}
  `;
  const bookingId = await openRequestBookingId(tx, deps.tokenKeys ?? [deps.tokenKey], requestId);
  if (!summary || !request?.contact_email || !bookingId) throw new Error("An agreed request needs its email recipient and booking link.");

  return enqueueEmail(tx, {
    dedupeKey: `${requestId}:v${version}`,
    kind: "agreement_receipt",
    language: "en",
    parameters: {
      version,
      changesBooking: summary.changesBooking,
      hostName: summary.hostName,
      requesterName: summary.requesterName,
      purpose: summary.purpose,
      start: summary.start.toISOString(),
      end: summary.end.toISOString(),
      timezone: summary.timezone,
      durationMinutes: summary.durationMinutes,
      mode: summary.mode,
      location: summary.location,
    },
    recipient: request.contact_email,
    requestId,
    secrets: { bookingUrl: bookingUrl(deps.origin, bookingId) },
    tokenKey: deps.tokenKey,
  });
}
