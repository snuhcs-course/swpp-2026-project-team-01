// The booking page's Get updates in iMessage card (guest-flow-completion design
// 1 and 2), as GET /api/requests/{bookingId}/imessage answers it. The card opens
// Messages with guestLinkMessage(code) addressed to the line, with the helpers
// in imessage.ts; a sender is only ever shown masked. Its commands go through
// the requester commands route.
// The card links WhatsApp too (guest-whatsapp-link design 2): "none" names each
// configured channel's number, and a code, sender or binding names its channel.
// A WhatsApp code opens wa.me with the same message (messaging-channel.ts).
// The code links as soon as it arrives (link-on-code D1): "pending" goes straight
// to "linked", whose sender is masked (maskedSender).

// SMS joins as a third guest channel (guest-sms-channel): "none" names the
// gateway phone's number in smsNumber, and an SMS code is sent from Messages to
// that number like an iMessage code.
// KakaoTalk joins as a start channel only (guest-kakaotalk-start): the guest
// adds Thyme's KakaoTalk ID as a friend and sends the bare code in a 1:1 chat.
export type GuestChannel = "imessage" | "whatsapp" | "sms" | "kakaotalk";

export const GUEST_CHANNELS = ["imessage", "whatsapp", "sms", "kakaotalk"] as const satisfies readonly GuestChannel[];

// The channels a guest can start on from the host's shared page, before any
// name or email (guest-imessage-first; design 5 adds SMS): Thyme
// asks for the name, the email and Calendar in that conversation.
// guest-kakaotalk-start adds KakaoTalk.
export const GUEST_START_CHANNELS = ["imessage", "sms", "kakaotalk"] as const satisfies readonly GuestChannel[];

export function isGuestStartChannel(channel: string): channel is (typeof GUEST_START_CHANNELS)[number] {
  return (GUEST_START_CHANNELS as readonly string[]).includes(channel);
}

export const REQUESTER_IMESSAGE_OPERATIONS = {
  emailOnly: "request.notifications.email_only",
  create: "request.imessage_link.create",
  unlink: "request.imessage_link.unlink",
  shareContactCard: "request.imessage_contact_card.share",
} as const;

export type RequesterImessageStatus =
  // No channel is configured for this deployment.
  | { readonly state: "unavailable" }
  // lineNumber is the iMessage line ("" without one); whatsappNumber the WhatsApp
  // digits, null without one.
  // kakaotalkId is Thyme's KakaoTalk ID, present only where KakaoTalk is configured.
  | { readonly state: "none"; readonly lineNumber: string; readonly whatsappNumber: string | null; readonly smsNumber?: string | null; readonly kakaotalkId?: string | null; readonly emailOnly?: boolean }
  // A link code to send from the guest's iMessage, WhatsApp or SMS, as shown, to
  // lineNumber.
  | {
      readonly state: "pending";
      readonly channel: GuestChannel;
      readonly lineNumber: string;
      readonly code: string;
      readonly message: string;
      readonly expiresAt: string;
    }
  | { readonly state: "linked"; readonly channel: GuestChannel; readonly lineNumber: string; readonly sender: string; readonly linkedAt: string; readonly contactCard: { readonly state: "queued" | "sent" | "failed" | "uncertain" } | null };

export const GUEST_LINK_MESSAGE_PREFIX = "Get Find Me a Time updates:";

export function guestLinkMessage(code: string) {
  return `${GUEST_LINK_MESSAGE_PREFIX} ${code}`;
}
