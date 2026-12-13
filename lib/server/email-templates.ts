import type { RequestLanguage } from "../contracts/request";
import {
  ACCOUNT_EMAIL_TEMPLATES,
  type AccountEmailParameters,
  isAccountEmailTemplate,
  renderAccountEmail,
} from "./account-emails";
import {
  BOOKING_EMAIL_TEMPLATES,
  type BookingEmailParameters,
  isBookingEmailTemplate,
  renderBookingEmail,
  whenLine,
} from "./booking-emails";
import { googleMeetLink, roomPlace, roomPurpose } from "./channel-texts";
import { emailSignatureHtml } from "./email-signature";
import { EMAIL_FONT_FAMILY, EMAIL_FONT_STYLES } from "./email-typography";

// The transactional email templates use English copy and render as HTML with
// a plain-text alternative. Templates render at dispatch from the
// delivery's frozen non-secret parameters and its sealed secret parameters (the
// booking link and the confirmation link), so neither link is stored usable.

export const EMAIL_TEMPLATES = [
  "request_creation",
  "link_resend",
  "agreement_receipt",
  ...BOOKING_EMAIL_TEMPLATES,
  ...ACCOUNT_EMAIL_TEMPLATES,
  "group_invitation",
] as const;
export type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

export function isEmailTemplate(value: string): value is EmailTemplate {
  return (EMAIL_TEMPLATES as readonly string[]).includes(value);
}

type RequestEmailParameters = {
  // The host's public display name.
  readonly hostName?: string;
  readonly requesterName?: string;
};

export type AgreementEmailParameters = {
  readonly version: number;
  readonly changesBooking: boolean;
  readonly hostName: string;
  readonly requesterName: string;
  readonly purpose: string | null;
  readonly start: string;
  readonly end: string;
  readonly timezone: string;
  readonly durationMinutes: number;
  readonly mode: "online" | "in_person";
  readonly location: string | null;
};

// The service's own invitation to a room meeting (group-chat-scheduling
// design 20): to every address of a meeting with no host, and to an address
// typed on a painted answer of a hosted one, when the meeting is booked. The
// meeting as the room's confirmation gives it, frozen at the booking. It names
// no member, and not the recipient either: the name on a painted answer is
// typed by whoever painted it, so it never reaches the address's inbox.
export type GroupInvitationParameters = {
  // The meeting it is about, which decides whether it is still current.
  readonly groupId: string;
  readonly purpose: string;
  readonly start: string;
  readonly end: string;
  readonly timezone: string;
  // A hosted meeting's place, or its Google Meet link when online.
  readonly place?: string | null;
  readonly joinUrl?: string | null;
};

export type EmailParameters =
  | RequestEmailParameters
  | AgreementEmailParameters
  | BookingEmailParameters
  | AccountEmailParameters
  | GroupInvitationParameters;

export type EmailSecrets = {
  // Absent only on the host's copy of a booking email, which links to /app.
  readonly bookingUrl?: string;
  // Present only on a creation email whose address is not already confirmed.
  readonly confirmUrl?: string;
  // A group invitation's calendar file, on the meeting's shared link.
  readonly calendarUrl?: string;
};

export type RenderedEmail = {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
};

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

type Copy = {
  readonly subject: string;
  readonly preheader: string;
  readonly eyebrow: string;
  readonly title: string;
  readonly greeting?: string;
  readonly paragraphs: readonly string[];
  readonly bookingAction: string;
  readonly confirm?: { readonly title: string; readonly lead: string; readonly action: string };
  readonly footer: string;
  readonly details?: readonly { readonly label: string; readonly value: string }[];
  // The heading above the details, "Meeting details" unless given.
  readonly detailsTitle?: string;
  readonly compactGreeting?: boolean;
};

const FALLBACK_HOST = "your host";

function creationCopy(parameters: RequestEmailParameters, confirm: boolean): Copy {
  const host = parameters.hostName || FALLBACK_HOST;
  const name = parameters.requesterName;

  return {
    bookingAction: "Continue my request",
    confirm: confirm
      ? {
          action: "Confirm email address",
          lead: "Confirm this address if it is yours. This step is optional, and scheduling will continue without it.",
          title: "Optional email confirmation",
        }
      : undefined,
    eyebrow: "MEETING REQUEST",
    footer: "This private link opens your request. Keep it to yourself. If you did not start this request, you can ignore this email.",
    greeting: name ? `Hi ${name},` : "Hi,",
    paragraphs: [
      `Your request to meet with ${host} is open. Continue the conversation and coordinate a time using your private link. The meeting is not booked until a time is confirmed.`,
    ],
    preheader: "Your request is open. Continue the conversation and coordinate a time.",
    subject: confirm
      ? `Confirm your email address for your meeting request with ${host}`
      : `Continue your meeting request with ${host}`,
    title: "Continue your meeting request",
  };
}

function resendCopy(parameters: RequestEmailParameters): Copy {
  const host = parameters.hostName || FALLBACK_HOST;

  return {
    bookingAction: "Continue my request",
    eyebrow: "YOUR BOOKING LINK",
    footer: "This private link opens your request. Keep it to yourself. If you did not ask for this email, you can ignore it.",
    greeting: "Hi,",
    paragraphs: [
      `As requested, here is the private link to continue your request to meet with ${host}. The meeting is not booked until a time is confirmed.`,
    ],
    preheader: "Continue your meeting request with your private link.",
    subject: `Your booking link for your meeting with ${host}`,
    title: "Continue your meeting request",
  };
}

function agreementCopy(parameters: AgreementEmailParameters): Copy {
  const changesBooking = parameters.changesBooking;
  return {
    bookingAction: "View request",
    compactGreeting: true,
    details: [
      { label: "You", value: parameters.requesterName },
      { label: "With", value: parameters.hostName },
      { label: "Purpose", value: parameters.purpose?.trim() || "Meeting" },
      { label: "When", value: whenLine(parameters.start, parameters.end, parameters.timezone, "en") },
      { label: "Duration", value: `${parameters.durationMinutes} minutes` },
      { label: "Meeting type", value: parameters.mode === "online" ? "Online" : "In person" },
      { label: "Where", value: parameters.mode === "online" ? "Online meeting" : parameters.location?.trim() || "In person" },
    ],
    eyebrow: "MEETING REQUEST",
    footer: "This private link opens your request. Keep it to yourself. If you did not start this request, you can ignore this email.",
    greeting: `Hi ${parameters.requesterName},`,
    paragraphs: [changesBooking
      ? "Your change request was successfully sent to the host and is awaiting approval. Your existing booking remains confirmed until the host approves the change, and we’ll email you when the updated booking is confirmed."
      : "Your request was successfully sent to the host and is awaiting approval. The booking is not confirmed yet, and we’ll let you know once the host approves it and the booking is confirmed."],
    preheader: changesBooking ? "Your change request is awaiting host approval." : "Your request was sent and is awaiting host approval.",
    subject: changesBooking ? "Your change request is awaiting host approval" : "Your request is awaiting host approval",
    title: changesBooking ? "Your change request is awaiting host approval" : "Your request is awaiting host approval",
  };
}

// A group invitation (group-chat-scheduling design 20), in the meeting's
// language: what, when and, for a hosted meeting, where, that it was arranged
// in the KakaoTalk group, the calendar file, and that the address was given
// when answering the meeting (on its page, or by a host from their own chat).
// Nothing about anyone else.
function groupInvitationCopy(parameters: GroupInvitationParameters, language: RequestLanguage): Copy {
  const purpose = roomPurpose(parameters.purpose);
  const when = whenLine(parameters.start, parameters.end, parameters.timezone, language);
  const meet = googleMeetLink(parameters.joinUrl);
  // A place is cleaned as the room's lines clean it; one that is not shown
  // there ("장소 미정") is not shown here either.
  const place = parameters.place ? roomPlace({ online: false, place: parameters.place }) : null;
  const where = place
    ? place === "장소 미정" && language !== "ko"
      ? "To be confirmed"
      : place
    : meet
      ? `${language === "ko" ? "온라인" : "Online"} (Google Meet: ${meet})`
      : null;
  if (language === "ko") {
    return {
      bookingAction: "캘린더에 추가하기",
      details: [
        { label: "무엇", value: purpose },
        { label: "언제", value: when },
        ...(where ? [{ label: "어디", value: where }] : []),
      ],
      detailsTitle: "모임 정보",
      eyebrow: "카카오톡 단체 모임",
      footer: "모임에 답할 때 제공된 주소로 보냈으니, 본인이 제공하지 않았다면 이 메일은 무시해 주세요. 이 발신 주소는 답장을 받지 않습니다.",
      paragraphs: [
        "카카오톡 단체방에서 정한 일정입니다. 캘린더 초대 파일을 첨부했으며, 아래 버튼에서도 일정을 확인하고 추가할 수 있습니다.",
      ],
      preheader: `일정 확정: ${purpose} · ${when}`,
      subject: `일정 확정: ${purpose}`,
      title: "모임 일정이 확정되었습니다",
    };
  }
  return {
    bookingAction: "Add to calendar",
    details: [
      { label: "What", value: purpose },
      { label: "When", value: when },
      ...(where ? [{ label: "Where", value: where }] : []),
    ],
    eyebrow: "KAKAOTALK GROUP MEETING",
    footer: "We sent this to the address provided when answering the meeting. If you did not provide it, you can ignore this email. This sending address does not accept replies.",
    paragraphs: [
      "Your KakaoTalk group has settled on a time. A calendar invitation is attached, and you can review and add the meeting with the button below.",
    ],
    preheader: `Meeting confirmed: ${purpose} · ${when}`,
    subject: `Meeting confirmed: ${purpose}`,
    title: "Your meeting is confirmed",
  };
}

function button(url: string, label: string, variant: "primary" | "secondary") {
  const primary = variant === "primary";
  const background = primary ? "#2C3E63" : "#FFFFFF";
  const color = primary ? "#FFFFFF" : "#2C3E63";
  const border = primary ? "1px solid #2C3E63" : "1px solid #7B8BA8";
  return [
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;margin:0">`,
    `<tr><td bgcolor="${background}" style="background-color:${background};border:${border};border-radius:10px;text-align:center">`,
    `<a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;color:${color};font-family:${EMAIL_FONT_FAMILY};font-size:14px;font-weight:600;line-height:20px;text-decoration:none">${escapeHtml(label)}</a>`,
    `</td></tr></table>`,
  ].join("");
}

function render(language: RequestLanguage, copy: Copy, secrets: EmailSecrets & { readonly bookingUrl: string }): RenderedEmail {
  const html = [
    `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>${escapeHtml(copy.subject)}</title>${EMAIL_FONT_STYLES}</head>`,
    `<body style="margin:0;padding:0;background-color:#F6F7F9;color:#1E2430;font-family:${EMAIL_FONT_FAMILY};line-height:1.55">`,
    `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(copy.preheader)}</div>`,
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F6F7F9" style="width:100%;border-collapse:collapse;background-color:#F6F7F9"><tr><td align="center" style="padding:32px 16px">`,
    `<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse">`,
    `<tr><td style="padding:0 8px 18px;color:#2C3E63;font-family:${EMAIL_FONT_FAMILY};font-size:21px;font-weight:600;letter-spacing:-0.4px;line-height:1.25">Find Me a Time</td></tr>`,
    `<tr><td bgcolor="#FFFFFF" style="background-color:#FFFFFF;border:1px solid #D4D9E2;border-top:4px solid #2C3E63;border-radius:16px;padding:30px 32px 28px;font-family:${EMAIL_FONT_FAMILY}">`,
    `<p style="margin:0 0 10px;color:#586172;font-family:${EMAIL_FONT_FAMILY};font-size:11px;font-weight:600;letter-spacing:1px;line-height:16px">${escapeHtml(copy.eyebrow)}</p>`,
    `<h1 style="margin:0 0 18px;color:#1E2430;font-family:${EMAIL_FONT_FAMILY};font-size:25px;font-weight:600;letter-spacing:-0.5px;line-height:1.25">${escapeHtml(copy.title)}</h1>`,
    // Thyme signs in above the greeting, as the sender of the card.
    emailSignatureHtml("0 0 18px"),
    ...(copy.greeting ? [`<p style="margin:0 0 14px;color:#1E2430;font-size:${copy.compactGreeting ? 14 : 15}px;line-height:22px">${escapeHtml(copy.greeting)}</p>`] : []),
    ...copy.paragraphs.map((paragraph) => `<p style="margin:0 0 18px;color:#3E444E;font-size:14px;line-height:22px">${escapeHtml(paragraph)}</p>`),
    ...(copy.details ? [
      `<h2 style="margin:4px 0 10px;color:#1E2430;font-family:${EMAIL_FONT_FAMILY};font-size:17px;font-weight:600;line-height:24px">${escapeHtml(copy.detailsTitle ?? "Meeting details")}</h2>`,
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse">`,
      ...copy.details.map(({ label, value }) => `<tr><td valign="top" style="width:112px;padding:9px 8px 9px 0;border-top:1px solid #E3E6EB;color:#586172;font-size:13px;line-height:20px">${escapeHtml(label)}</td><td valign="top" style="padding:9px 0;border-top:1px solid #E3E6EB;color:#1E2430;font-size:14px;line-height:20px">${escapeHtml(value)}</td></tr>`),
      `</table>`,
    ] : []),
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 0"><tr><td>${button(secrets.bookingUrl, copy.bookingAction, "primary")}</td></tr></table>`,
    ...(copy.confirm && secrets.confirmUrl
      ? [
          `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#F6F7F9" style="width:100%;margin-top:28px;border-collapse:separate;background-color:#F6F7F9;border:1px solid #D4D9E2;border-radius:12px"><tr><td style="padding:20px 20px 18px">`,
          `<p style="margin:0 0 7px;color:#2C3E63;font-size:13px;font-weight:700;line-height:19px">${escapeHtml(copy.confirm.title)}</p>`,
          `<p style="margin:0 0 16px;color:#586172;font-size:13px;line-height:20px">${escapeHtml(copy.confirm.lead)}</p>`,
          button(secrets.confirmUrl, copy.confirm.action, "secondary"),
          `</td></tr></table>`,
        ]
      : []),
    `<p style="margin:26px 0 0;color:#586172;font-size:12px;line-height:19px">${escapeHtml(copy.footer)}</p>`,
    `</td></tr>`,
    `</table></td></tr></table>`,
    `</body></html>`,
  ].join("");
  const text = [
    ...(copy.greeting ? [copy.greeting, ""] : []),
    copy.title,
    "",
    ...copy.paragraphs.flatMap((paragraph) => [paragraph, ""]),
    ...(copy.details ? [copy.detailsTitle ?? "Meeting details", ...copy.details.map(({ label, value }) => `${label}: ${value}`), ""] : []),
    `${copy.bookingAction}: ${secrets.bookingUrl}`,
    "",
    ...(copy.confirm && secrets.confirmUrl ? [copy.confirm.title, copy.confirm.lead, `${copy.confirm.action}: ${secrets.confirmUrl}`, ""] : []),
    copy.footer,
    "",
    "Find Me a Time",
  ].join("\n");

  return { html, subject: copy.subject, text };
}

export function renderEmail(
  template: EmailTemplate,
  language: RequestLanguage,
  parameters: EmailParameters,
  secrets: EmailSecrets,
): RenderedEmail {
  if (isAccountEmailTemplate(template)) {
    return renderAccountEmail(template, language, parameters as AccountEmailParameters);
  }

  if (isBookingEmailTemplate(template)) {
    return renderBookingEmail(template, language, parameters as BookingEmailParameters, secrets);
  }

  if (template === "group_invitation") {
    if (!secrets.calendarUrl) throw new Error("A group invitation needs its calendar link.");
    return render(language, groupInvitationCopy(parameters as GroupInvitationParameters, language), { bookingUrl: secrets.calendarUrl });
  }

  const request = parameters as RequestEmailParameters;
  if (template === "agreement_receipt") {
    if (!secrets.bookingUrl) throw new Error("An agreement email needs its booking link.");
    return render("en", agreementCopy(parameters as AgreementEmailParameters), { bookingUrl: secrets.bookingUrl });
  }
  const copy =
    template === "request_creation"
      ? creationCopy(request, Boolean(secrets.confirmUrl))
      : resendCopy(request);

  if (!secrets.bookingUrl) throw new Error("A request email needs its booking link.");
  return render("en", copy, { ...secrets, bookingUrl: secrets.bookingUrl });
}
