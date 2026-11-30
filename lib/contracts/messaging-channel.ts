// The host's messaging channels (host-whatsapp-channel D5 to D7,
// host-telegram-channel D5 to D7, host-kakaotalk-channel D6): a host links one
// of them at a time.
// Browser-safe: the card and the link step pick the channel a device is offered
// here, and build WhatsApp's and Telegram's one-tap links.

export const MESSAGING_CHANNELS = ["imessage", "whatsapp", "telegram", "sms", "kakaotalk"] as const;

export type MessagingChannel = (typeof MESSAGING_CHANNELS)[number];

// The channels the receipts, links, bindings and outbox can record: since Lane B
// of host-telegram-channel, every channel the screens offer.
export type StoredChannel = MessagingChannel;

// WhatsApp is hidden from every screen while its connection is unstable (issue
// #221): unless WHATSAPP_OFFERED is "1", no card, start, link step, guest card
// or chat link offers it, so the screens offer iMessage and Telegram only.
// Bindings already linked keep receiving and sending.
export function whatsappOffered(env: Readonly<Record<string, string | undefined>>) {
  return env.WHATSAPP_OFFERED?.trim() === "1";
}

export function isMessagingChannel(value: unknown): value is MessagingChannel {
  return (MESSAGING_CHANNELS as readonly unknown[]).includes(value);
}

// The kind of device the screens run on (D7): Android has no iMessage; an
// iPhone, iPad or Mac has Messages; any other computer gets SMS when it is
// configured (sms-channel D8) and otherwise asks which app the host uses on
// their phone.
export type DeviceKind = "android" | "apple" | "other";

export function deviceKind(userAgent: string): DeviceKind {
  if (/Android/.test(userAgent)) return "android";
  // An iPad may report a Macintosh user agent; both have Messages.
  if (/iPhone|iPad|iPod|Macintosh/.test(userAgent)) return "apple";
  return "other";
}

export const WHATSAPP_NUMBER = /^[1-9]\d{7,14}$/;

// WhatsApp's one-tap link (D6): wa.me with the line's number as digits and the
// message percent-encoded. It opens WhatsApp on a phone and WhatsApp Web or the
// desktop app on a computer, and the QR code carries the same URL.
export function whatsAppLinkFor(number: string, text: string) {
  const digits = number.replace(/^\+/, "");
  if (!WHATSAPP_NUMBER.test(digits)) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

// A WhatsApp number as the card shows it: the digits with a leading plus.
export function displayWhatsAppNumber(number: string) {
  return `+${number.replace(/^\+/, "")}`;
}

// A bot username as Telegram allows it, and a start payload: up to 64 of
// A-Z a-z 0-9 _ - (host-telegram-channel design 6).
export const TELEGRAM_USERNAME = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;
const START_PAYLOAD = /^[A-Za-z0-9_-]{1,64}$/;

// Telegram's start link (D6): telegram.me/<bot>?start=<code>. On a phone it opens
// Telegram at the bot with Start, which sends /start <code> from the host's own
// account; on a computer it opens Telegram Desktop or Telegram Web, and the QR
// code carries the same URL.
export function telegramLinkFor(username: string, code: string) {
  const bot = username.replace(/^@/, "");
  if (!TELEGRAM_USERNAME.test(bot) || !START_PAYLOAD.test(code)) return null;
  return `${telegramChatLinkFor(bot)}?start=${code}`;
}

// Where a computer opens an app link (issue #369). Telegram's start link is a
// web page (telegram.me's launch page with START BOT), so in the same tab it
// replaced the Find Me a Time page that waits for the Start and then shows
// Confirm and link; it opens in a new tab instead. WhatsApp and Messages keep
// the same tab. A phone hands every app link to the app, so it keeps the tab.
export function appLinkTarget(channel: MessagingChannel, phone: boolean): { readonly target?: "_blank"; readonly rel?: string } {
  return channel === "telegram" && !phone ? { rel: "noopener noreferrer", target: "_blank" } : {};
}

// The bot's chat with no code, for a host already linked. Every Telegram link
// uses telegram.me, Telegram's own alias of t.me with the same paths and
// ?start=: some networks' DNS (the SNU campus Wi-Fi among them) send t.me
// alone to an address that never answers, so t.me timed out there.
export function telegramChatLinkFor(username: string) {
  return `https://telegram.me/${username.replace(/^@/, "")}`;
}

// What a deployment can link to, null where a channel is not configured: the
// iMessage line's number, the WhatsApp number as digits, the Telegram bot's
// username (TELEGRAM_BOT_USERNAME) and the product's KakaoTalk ID
// (KAKAOTALK_ACCOUNT_ID).
// KakaoTalk is left out, rather than null, where it is not configured, so a
// deployment without it answers exactly as before (host-kakaotalk-channel).
// SMS is the gateway phone's number (SMS_NUMBER), and like KakaoTalk is left
// out where it is not configured. The server also leaves it out while the
// gateway is stale (sms-channel D16, smsGatewayHealthy), so a stale phone is
// offered nowhere.
export type ConfiguredChannels = { readonly [Channel in Exclude<MessagingChannel, "kakaotalk" | "sms">]: string | null } & {
  readonly kakaotalk?: string | null;
  readonly sms?: string | null;
};

// The SMS gateway phone counts as alive while its latest heartbeat
// (system:ping or app:started) is at most staleMinutes old (sms-channel D16).
export const SMS_GATEWAY_STALE_MINUTES = 30;

export function smsGatewayHealthy(lastSeenAt: Date | string | null, now: Date = new Date(), staleMinutes = SMS_GATEWAY_STALE_MINUTES) {
  if (!lastSeenAt) return false;
  const seen = typeof lastSeenAt === "string" ? new Date(lastSeenAt) : lastSeenAt;
  if (Number.isNaN(seen.getTime())) return false;
  return now.getTime() - seen.getTime() <= staleMinutes * 60_000;
}

// The configured channels in the order the screens list them.
export function configuredChannels(channels: ConfiguredChannels): MessagingChannel[] {
  return MESSAGING_CHANNELS.filter((channel) => Boolean(channels[channel]));
}

// The channels each device kind is offered, first channel first (D7, sms-channel
// D8): an Apple device gets iMessage, then Telegram, WhatsApp and SMS; every
// other device gets SMS first when it is configured, then Android WhatsApp,
// else Telegram, and another computer the rest, by its host's answer.
// KakaoTalk is never a device's default (host-kakaotalk-channel D6, Q4): it is
// offered as "Use KakaoTalk instead" beside the default on every device.
const OFFERED: Readonly<Record<DeviceKind, readonly MessagingChannel[]>> = {
  android: ["sms", "whatsapp", "telegram"],
  apple: ["imessage", "telegram", "whatsapp", "sms"],
  other: ["sms", "imessage", "whatsapp", "telegram"],
};

function offered(device: DeviceKind, channels: ConfiguredChannels) {
  const list = OFFERED[device].filter((channel) => Boolean(channels[channel]));
  // A deployment whose only channel the device would not be offered still shows it.
  return list.length > 0 ? list : configuredChannels(channels);
}

// The device's channels with KakaoTalk beside them, when it is configured.
function offeredWithKakaoTalk(device: DeviceKind, channels: ConfiguredChannels) {
  const list = offered(device, channels);
  return channels.kakaotalk && !list.includes("kakaotalk") ? [...list, "kakaotalk" as const] : list;
}

// The channels "Which app do you use on your phone?" lists: every configured
// one but KakaoTalk, which is only ever offered as "Use KakaoTalk instead"
// (host-kakaotalk-channel D6). With one or none there is no question.
export function askChannels(channels: ConfiguredChannels) {
  return configuredChannels(channels).filter((channel) => channel !== "kakaotalk");
}

// The channel a card or link step shows before any attempt exists (D7): the
// host's choice, else the device's first configured channel; null when another
// computer must first ask which app the host uses, or nothing is configured. A
// computer with SMS configured goes straight to SMS (sms-channel D8). An
// attempt or a binding names its own channel, which wins over this.
export function shownChannel(device: DeviceKind, channels: ConfiguredChannels, chosen: MessagingChannel | null = null): MessagingChannel | null {
  const list = offered(device, channels);
  if (list.length === 0) return null;
  if (chosen && channels[chosen]) return chosen;
  if (list.length === 1) return list[0]!;
  return device === "other" && list[0] !== "sms" ? null : list[0]!;
}

// The other channels a device may switch to from `current`, each as "Use …
// instead" (D7): on Android the others of SMS, WhatsApp and Telegram; on an
// Apple device or another computer every other configured channel.
export function switchChannels(device: DeviceKind, channels: ConfiguredChannels, current: MessagingChannel): MessagingChannel[] {
  return offeredWithKakaoTalk(device, channels).filter((channel) => channel !== current);
}

// The channel's name as the screens show it.
export function channelName(channel: MessagingChannel) {
  if (channel === "whatsapp") return "WhatsApp";
  if (channel === "telegram") return "Telegram";
  if (channel === "kakaotalk") return "KakaoTalk";
  if (channel === "sms") return "SMS";
  return "iMessage";
}

// Forwarded text is marked, so the shared transcript and the assistant know
// where it came from (host-imessage-channel D11). A host's words approve a
// proposal only in a message that carries one of these (D23).
export const IMESSAGE_PREFIX = "[iMessage] ";
export const WHATSAPP_PREFIX = "[WhatsApp] ";
// A linked Telegram chat (host-telegram-channel D12).
export const TELEGRAM_PREFIX = "[Telegram] ";
// A linked KakaoTalk chat (host-kakaotalk-channel).
export const KAKAOTALK_PREFIX = "[KakaoTalk] ";
// A linked SMS number (sms-channel D13).
export const SMS_PREFIX = "[SMS] ";
// A requester's email in their thread (requester-email-channel).
export const EMAIL_PREFIX = "[Email] ";

export function cameFromMessagingChannel(message: string) {
  return [IMESSAGE_PREFIX, WHATSAPP_PREFIX, TELEGRAM_PREFIX, SMS_PREFIX, KAKAOTALK_PREFIX].some((prefix) => message.startsWith(prefix));
}

// The markers belong to forwarded input only. The model sometimes copies one to
// the start of its reply (#410), so every outgoing channel reply drops any
// leading marker, repeated or bolded ones included, whatever the model wrote.
const MARKER_NAMES = [IMESSAGE_PREFIX, WHATSAPP_PREFIX, TELEGRAM_PREFIX, SMS_PREFIX, KAKAOTALK_PREFIX, EMAIL_PREFIX].map((prefix) => prefix.trim().slice(1, -1));
const LEADING_MARKER = new RegExp(`^\\s*(?:\\*\\*)?\\[(?:${MARKER_NAMES.join("|")})\\](?:\\*\\*)?[ \\t]*:?\\s*`, "i");

export function stripChannelMarkers(text: string) {
  let rest = text;
  while (LEADING_MARKER.test(rest)) rest = rest.replace(LEADING_MARKER, "");
  return rest;
}
