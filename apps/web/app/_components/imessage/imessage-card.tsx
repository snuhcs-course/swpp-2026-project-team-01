"use client";

import {
  deepLinkFor,
  type ImessageDelivery,
  type ImessageOperation,
  type ImessageStatus,
  messagesPlatform,
  type MessagesPlatform,
  qrDeepLink,
  smsQrPayload,
} from "@lib/contracts/imessage";
import {
  appLinkTarget,
  askChannels,
  channelName,
  deviceKind,
  type DeviceKind,
  displayWhatsAppNumber,
  type MessagingChannel,
  shownChannel,
  switchChannels,
  telegramLinkFor,
  whatsAppLinkFor,
} from "@lib/contracts/messaging-channel";
import { AlertCircleIcon, CheckIcon, CopyIcon, MessageCircleIcon, RotateCcwIcon } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { renderSVG } from "uqr";
import { channelCopy, COPY } from "@/app/_components/ink/copy";
import { NumberForm } from "@/app/_components/ink/number-form";
import { SmsConsent } from "@/app/_components/sms/sms-consent";
import { CardActions, cardHeadingId, HEADING_CLASS, QuietButton } from "@/app/_components/setup/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

// The Connect iMessage card (host-imessage-channel design 4 to 6 and 11, D4): one
// inline conversation card whose content follows the server's status.
//   - none: Connect iMessage asks the server for a one-time code and, on a phone,
//     opens Messages at once with the line's number and the exact link message
//     in the input (iOS `&body=`, Android `?body=`); elsewhere it shows the
//     number, the code, Copy and a QR code of the same deep link. Maybe later is
//     a quiet action. Send me a code instead is not offered (D16): the line can
//     only answer a host's first message on Photon's shared lines.
//   - pending: the message to send, with Open Messages to try again on a phone;
//     the card polls until the message arrives. Opening Messages changes nothing.
//     The message links on arrival (link-on-code D1), so the card goes straight to
//     linked, and what linking agrees to (WhatsApp's notice, Telegram's privacy)
//     is said here, beside the code.
//   - fallback: the masked number, the send's state and a protected code field,
//     for an attempt the server already holds.
//   - linked: a small status pill naming the channel and the masked sender; it
//     opens to the latest failed or uncertain message, Add to contacts and Unlink
//     behind an inline confirmation, and starts open while a message failed. A
//     link the card just watched arrive opens with Not my number — unlink, one
//     tap that ends it and shows the start again (link-on-code D2).
// A command whose answer was lost offers Try again with the same retry key.
// The same card links WhatsApp (host-whatsapp-channel design 5 and 6, D5 to D7,
// D12): which channel "none" offers follows the device (Android gets WhatsApp
// only; iPhone, iPad and Mac get iMessage with Use WhatsApp instead; any other
// computer first asks which app the host uses), an attempt or a binding shows
// its own channel, WhatsApp opens wa.me on a phone and shows its QR code on a
// computer, the code says what Thyme will send on WhatsApp, and a WhatsApp
// binding offers no Add to contacts or fallback code.
// Telegram links the same way (host-telegram-channel design 6, D6, D7, D13): Connect Telegram makes the code and,
// on a phone, opens telegram.me/<bot>?start=<code> at once, where Start sends /start <code>; on a computer the card shows
// Open Telegram, the link's QR code and Copy. Every device can switch to Telegram (Use Telegram instead), the app
// question lists each configured channel, the linked sender is the Telegram name, and the card says where
// Telegram keeps bot chats beside the code.
// iMessage asks for the host's number first (imessage-number-registration D1, D3): Photon's shared lines read
// only registered numbers, so "none" on iMessage is the number field, the server registers the number, and the
// code is addressed to the number Photon assigned. The number is kept while the card is open.
// WhatsApp asks for the number the same way (guest-whatsapp-link D3): it is registered, and the code stays
// addressed to the WhatsApp number. Each channel's number is kept apart.
// KakaoTalk (host-kakaotalk-channel design 6, D6) is never a device's default: where it is configured every
// device gets Use KakaoTalk instead beside its default. Its code takes no number and opens no app; the card says
// first that the chat passes through Kakao and the relay phone and, when the host is linked elsewhere, that
// linking KakaoTalk ends that link, then shows Thyme's KakaoTalk ID with Copy and the code with Copy code. It
// links on arrival like the others, and the linked sender is the KakaoTalk profile name.
// SMS (sms-channel design 5, D6, D8) is every non-Apple device's first channel where it is configured and its
// gateway is healthy. Connect SMS shows the SMS consent checkbox unticked with the encryption and rates sentence,
// and Get my code, disabled until it is ticked; the code is then sent to the SMS number from Messages (the sms:
// deep link on a phone, the number, code, Copy and QR code on a computer). No number is asked for.

export const IMESSAGE_CARD_ID = "imessage-card";

// Maybe later on the card or Go to your workspace on the /app link step,
// which this browser remembers.
const IMESSAGE_LATER_KEY = "fmat:imessage-later";

export function rememberedLater() {
  try {
    return window.localStorage.getItem(IMESSAGE_LATER_KEY) === "1";
  } catch {
    return false;
  }
}

export function rememberLater() {
  try {
    window.localStorage.setItem(IMESSAGE_LATER_KEY, "1");
  } catch {
    // Without storage the card simply shows again next visit.
  }
}
const POLL_MS = 3000;

type CommandFailure = { readonly category: string; readonly message: string };
type Pending = { readonly operation: ImessageOperation; readonly input: unknown; readonly retryKey: string };

const ERRORS: Readonly<Record<string, string>> = {
  invalid_input: "That didn't work. Check what you entered and try again.",
  rate_limited: "Too many tries for now. Wait a little and try again.",
  stale_revision: "That step has expired. Start again.",
  unavailable_configuration: "That app isn't available right now.",
};

export async function readStatus(): Promise<ImessageStatus | null> {
  const response = await fetch("/api/host/imessage", { cache: "no-store" }).catch(() => null);
  return response?.ok ? ((await response.json()) as ImessageStatus) : null;
}

export async function sendCommand(pending: Pending) {
  const response = await fetch("/api/host/imessage/commands", {
    body: JSON.stringify(pending),
    headers: { "content-type": "application/json" },
    method: "POST",
  }).catch(() => null);
  if (!response) return { lost: true as const };
  const body = (await response.json().catch(() => null)) as { status?: ImessageStatus; result?: unknown; error?: CommandFailure } | null;
  if (!body || response.status >= 500) return { lost: true as const, status: body?.status };
  return { error: body.error ?? null, lost: false as const, result: body.result, status: body.status ?? null };
}

function when(iso: string) {
  return new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

export function useMessagesPlatform(): MessagesPlatform {
  const [platform, setPlatform] = useState<MessagesPlatform>("other");
  useEffect(() => {
    setPlatform(messagesPlatform(navigator.userAgent, navigator.maxTouchPoints));
  }, []);
  return platform;
}

// The kind of device the card runs on (D7), known once it runs in the browser.
export function useDeviceKind(): DeviceKind | null {
  const [device, setDevice] = useState<DeviceKind | null>(null);
  useEffect(() => setDevice(deviceKind(navigator.userAgent)), []);
  return device;
}

// The link that opens the channel's app with the message written: wa.me for
// WhatsApp, the platform's sms: link for iMessage, and for Telegram the telegram.me
// start link, whose message is the bare code.
export function appLinkFor(channel: MessagingChannel, platform: MessagesPlatform, lineNumber: string, message: string) {
  // KakaoTalk has no link that adds a friend by ID or writes a message: the host sends the code themselves.
  if (channel === "kakaotalk") return null;
  if (channel === "whatsapp") return whatsAppLinkFor(lineNumber, message);
  if (channel === "telegram") return telegramLinkFor(lineNumber, message);
  return deepLinkFor(platform, lineNumber, message);
}

export function ImessageCard({ onLater, expandedInitially = false }: { readonly onLater?: () => void; readonly expandedInitially?: boolean }) {
  const [status, setStatus] = useState<ImessageStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState<ImessageOperation | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lost, setLost] = useState<Pending | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  // The card watched this code link (pending, then linked), so it offers the one-tap way back (link-on-code D2).
  const [justLinked, setJustLinked] = useState(false);
  // A linked channel shows as a small status pill until the host opens it.
  const [expanded, setExpanded] = useState(expandedInitially);
  const platform = useMessagesPlatform();
  const device = useDeviceKind();
  // The channel the host chose with the app question or Use ... instead.
  const [chosen, setChosen] = useState<MessagingChannel | null>(null);
  // The numbers entered for iMessage and WhatsApp while the card is open, and the channel whose number the
  // card is asking for.
  const [numbers, setNumbers] = useState<Partial<Record<MessagingChannel, string>>>({});
  const [askNumber, setAskNumber] = useState<MessagingChannel | null>(null);

  const reload = useCallback(async () => {
    const next = await readStatus();
    setLoadFailed(next === null);
    if (next) setStatus(next);
    return next;
  }, []);

  // A pending code that turns linked while the card is open: open the card with the way back.
  const shownState = status?.state;
  const previousState = useRef(shownState);
  useEffect(() => {
    if (previousState.current === "pending" && shownState === "linked") {
      setJustLinked(true);
      setExpanded(true);
    }
    previousState.current = shownState;
  }, [shownState]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Waiting for the host's message, the fallback code's send or the contact
  // card's send: poll.
  const waiting =
    status?.state === "pending" ||
    (status?.state === "fallback" && status.send === "queued") ||
    (status?.state === "linked" && status.contactCard?.state === "queued");
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void reload(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [reload, waiting]);

  const run = useCallback(async (pending: Pending) => {
    setBusy(pending.operation);
    setError(null);
    setLost(null);
    const outcome = await sendCommand(pending);
    setBusy(null);
    if (outcome.status) setStatus(outcome.status);
    if (outcome.lost) {
      setLost(pending);
      setError("The answer was lost. Try again; it won't be repeated.");
      return null;
    }
    if (outcome.error) {
      setError(ERRORS[outcome.error.category] ?? outcome.error.message);
      return null;
    }
    return outcome;
  }, []);

  const command = useCallback(
    (operation: ImessageOperation, input: unknown = {}) => run({ input, operation, retryKey: crypto.randomUUID() }),
    [run],
  );

  const openOnPhone = (next: ImessageStatus | null | undefined) => {
    const phone = platform === "ios" || platform === "android";
    if (phone && next?.state === "pending") {
      const link = appLinkFor(next.channel, platform, next.lineNumber, next.message);
      if (link) window.location.assign(link);
    }
  };

  // Connect iMessage or Connect WhatsApp: the code first, then the app at once on a phone. iMessage or
  // WhatsApp without a number asks for it.
  const connect = async (channel: MessagingChannel) => {
    setChosen(channel);
    const number = numbers[channel];
    if (needsNumber(channel) && !number) {
      setAskNumber(channel);
      return;
    }
    setAskNumber(null);
    const outcome = await command("imessage.link.create", needsNumber(channel) ? { channel, number } : { channel });
    openOnPhone(outcome?.status);
  };

  // The number field's submit: a refused number shows under the field, anything else as the card's notice.
  const submitNumber = async (channel: MessagingChannel, e164: string) => {
    setBusy("imessage.link.create");
    setError(null);
    setLost(null);
    const outcome = await sendCommand({ input: { channel, number: e164 }, operation: "imessage.link.create", retryKey: crypto.randomUUID() });
    setBusy(null);
    if (outcome.status) setStatus(outcome.status);
    if (!outcome.lost && !outcome.error) {
      setNumbers((entered) => ({ ...entered, [channel]: e164 }));
      setAskNumber(null);
      openOnPhone(outcome.status);
      return null;
    }
    if (!outcome.lost && outcome.error?.category === "invalid_input") return "invalid" as const;
    if (!outcome.lost && outcome.error?.category === "rate_limited") {
      setError(ERRORS.rate_limited ?? outcome.error.message);
      return null;
    }
    return "other" as const;
  };

  if (!status || (status.state === "none" && !device)) {
    return (
      <CardShell title="Use Find Me a Time from iMessage">
        <p className="text-sm text-muted-foreground" role="status">
          {loadFailed ? "iMessage status couldn't be loaded." : "Loading..."}
        </p>
        {loadFailed ? (
          <CardActions>
            <Button onClick={() => void reload()} type="button" variant="outline">
              <RotateCcwIcon aria-hidden />
              Try again
            </Button>
          </CardActions>
        ) : null}
      </CardShell>
    );
  }

  const notice = error ? (
    <div className="flex items-start gap-2 rounded-xl bg-[color-mix(in_srgb,var(--destructive)_8%,var(--surface))] px-3 py-2 text-sm" role="alert">
      <AlertCircleIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
      <p className="min-w-0 flex-1">{error}</p>
      {lost ? (
        <Button className="min-h-9" disabled={busy !== null} onClick={() => void run(lost)} size="sm" type="button" variant="outline">
          <RotateCcwIcon aria-hidden />
          Try again
        </Button>
      ) : null}
    </div>
  ) : null;

  const switchers = (others: readonly MessagingChannel[], onSwitch: (channel: MessagingChannel) => void, disabled = false) =>
    others.map((other) => (
      <QuietButton disabled={disabled} key={other} onClick={() => onSwitch(other)}>{`Use ${channelName(other)} instead`}</QuietButton>
    ));

  const numberCard = (channel: MessagingChannel, others: readonly MessagingChannel[]) => (
    <CardShell
      description={`Find Me a Time reads messages only from numbers it knows. Enter the number your ${channelName(channel)} uses, then send one message from it to link it.`}
      label={channelName(channel)}
      title={`Use Find Me a Time from ${channelName(channel)}`}
    >
      {notice}
      <NumberForm
        id="card-number"
        key={channel}
        look="card"
        onSubmit={(e164) => submitNumber(channel, e164)}
        t={{ ...channelCopy(COPY.en, channel).number, submit: `Connect ${channelName(channel)}` }}
      />
      <CardActions>
        {switchers(others, (other) => {
          setAskNumber(null);
          setChosen(other);
        })}
        {onLater ? <QuietButton onClick={onLater}>Maybe later</QuietButton> : null}
      </CardActions>
    </CardShell>
  );

  if (askNumber && (status.state === "none" || status.state === "pending")) {
    return numberCard(askNumber, device ? switchChannels(device, status.channels, askNumber) : []);
  }

  switch (status.state) {
    case "unavailable":
      return (
        <CardShell title="iMessage isn't available yet">
          <p className="text-sm text-muted-foreground">Keep using Find Me a Time here on the web.</p>
        </CardShell>
      );

    case "none": {
      const channel = shownChannel(device!, status.channels, chosen);
      if (!channel) {
        // Another computer: which app the host uses decides the card (D7), among the configured channels.
        return (
          <CardShell
            description="Find Me a Time links to it, so you can get request summaries and approve meetings there."
            label="Messaging"
            title="Which app do you use on your phone?"
          >
            <CardActions>
              {askChannels(status.channels).map((option) => (
                <Button key={option} onClick={() => setChosen(option)} type="button" variant="outline">
                  {channelName(option)}
                </Button>
              ))}
              {onLater ? <QuietButton onClick={onLater}>Maybe later</QuietButton> : null}
            </CardActions>
          </CardShell>
        );
      }
      const name = channelName(channel);
      const others = switchChannels(device!, status.channels, channel);
      if (needsNumber(channel) && !numbers[channel]) return numberCard(channel, others);
      if (channel === "sms") {
        return (
          <CardShell
            description="Get request summaries and approve meetings by text message, from any phone. You text Thyme a code to link your number."
            label={name}
            title="Use Find Me a Time by text message"
          >
            {notice}
            <SmsConsent
              busy={busy !== null}
              label={busy === "imessage.link.create" ? "Getting your code..." : "Get my code"}
              onStart={(consentVersion) =>
                void command("imessage.link.create", { channel: "sms", consentVersion }).then((outcome) => openOnPhone(outcome?.status))
              }
            />
            <CardActions>
              {switchers(others, setChosen)}
              {onLater ? <QuietButton onClick={onLater}>Maybe later</QuietButton> : null}
            </CardActions>
          </CardShell>
        );
      }
      return (
        <CardShell
          description={
            channel === "telegram"
              ? "Get request summaries and approve meetings from your own Telegram. You start Thyme's bot to link it."
              : channel === "kakaotalk"
                ? "Get request summaries and approve meetings from your own KakaoTalk. You send Thyme a code to link it."
                : `Get request summaries and approve meetings from your own ${name}. You send one message to link it.`
          }
          label={name}
          title={`Use Find Me a Time from ${name}`}
        >
          {notice}
          <CardActions>
            <Button disabled={busy !== null} onClick={() => void connect(channel)} type="button">
              <MessageCircleIcon aria-hidden />
              {busy === "imessage.link.create" ? "Getting your code..." : `Connect ${name}`}
            </Button>
            {switchers(others, setChosen)}
            {onLater ? <QuietButton onClick={onLater}>Maybe later</QuietButton> : null}
          </CardActions>
        </CardShell>
      );
    }

    case "pending": {
      const others = device ? switchChannels(device, status.channels, status.channel) : [];
      return (
        <PendingCode
          busy={busy !== null}
          // Each channel's code is its own component, so switching never changes the hooks in place.
          key={status.channel}
          notice={notice}
          onCancel={() => void command("imessage.link.cancel")}
          platform={platform}
          status={status}
          switchers={switchers(
            others,
            (other) =>
              // SMS needs the consent box first, so switching to it ends this code and shows the box.
              other === "sms" ? void command("imessage.link.cancel").then(() => setChosen("sms")) : void connect(other),
            busy !== null,
          )}
        />
      );
    }

    case "fallback":
      return (
        <FallbackCode
          busy={busy}
          notice={notice}
          onCancel={() => void command("imessage.link.cancel")}
          onResend={() => void command("imessage.link.send_code", { resend: true })}
          onVerify={(code) => command("imessage.link.verify_code", { code })}
          status={status}
        />
      );

    case "linked": {
      const name = channelName(status.channel);
      if (!expanded && !status.delivery && !error) {
        return (
          <section aria-labelledby={cardHeadingId(IMESSAGE_CARD_ID)} className="flex min-w-0" data-imessage-card id={IMESSAGE_CARD_ID}>
            <button
              aria-expanded={false}
              className="inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full bg-card px-3 text-xs text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              id={cardHeadingId(IMESSAGE_CARD_ID)}
              onClick={() => setExpanded(true)}
              type="button"
            >
              <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
              <span className="truncate">
                {`${name} linked `}
                <span className="tabular-nums">{status.sender}</span>
              </span>
            </button>
          </section>
        );
      }
      return (
        <CardShell label={name} title={`${name} is linked`}>
          {notice}
          <p className="text-sm">
            Linked on {name} <span className="font-medium tabular-nums">{status.sender}</span>.
          </p>
          {status.delivery ? (
            <p className="rounded-xl bg-[color-mix(in_srgb,var(--destructive)_8%,var(--surface))] px-3 py-2 text-sm" role="status">
              {deliveryNotice(status.delivery, name)}
            </p>
          ) : null}
          {/* WhatsApp shows the business's verified name, so it has no contact card (D11). */}
          {status.channel === "imessage" ? (
            <ContactCardLine
              busy={busy !== null}
              onCheck={() => void reload()}
              onShare={() => void command("imessage.contact_card.share")}
              state={status.contactCard?.state ?? null}
            />
          ) : null}
          {justLinked ? (
            <CardActions>
              <Button
                className="border border-primary/60 bg-card text-primary"
                disabled={busy !== null}
                onClick={async () => {
                  if (await command("imessage.unlink")) {
                    setJustLinked(false);
                    setExpanded(false);
                  }
                }}
                type="button"
                variant="outline"
              >
                {busy === "imessage.unlink"
                  ? "Unlinking..."
                  : status.channel === "telegram" || status.channel === "kakaotalk"
                    ? `Not my ${name} — unlink`
                    : "Not my number — unlink"}
              </Button>
              <Button className="border border-primary/60 bg-card text-primary" onClick={() => setExpanded(false)} type="button" variant="outline">Hide</Button>
            </CardActions>
          ) : confirmUnlink ? (
            <CardActions>
              <span className="text-sm">Unlink {status.sender}? You'll stop getting messages there.</span>
              <Button
                disabled={busy !== null}
                onClick={async () => {
                  await command("imessage.unlink");
                  setConfirmUnlink(false);
                  setExpanded(false);
                }}
                type="button"
                variant="destructive"
              >
                {busy === "imessage.unlink" ? "Unlinking..." : "Unlink"}
              </Button>
              <QuietButton onClick={() => setConfirmUnlink(false)}>Keep it</QuietButton>
            </CardActions>
          ) : (
            <CardActions>
              <Button className="border border-primary/60 bg-card text-primary" onClick={() => setConfirmUnlink(true)} type="button" variant="outline">{`Unlink ${name}`}</Button>
              <Button className="border border-primary/60 bg-card text-primary" onClick={() => setExpanded(false)} type="button" variant="outline">Hide</Button>
            </CardActions>
          )}
        </CardShell>
      );
    }
  }
}

// The latest message that failed or may not have arrived, as the linked card says it. WhatsApp's closed
// window and an unavailable template have their own words (host-whatsapp-channel design 7 and 8).
export function deliveryNotice(delivery: ImessageDelivery, name: string) {
  if (delivery.reason === "window_closed") {
    return "Not sent on WhatsApp: you haven't written for a day. Send Thyme any message to pick up here, or check your requests below.";
  }
  if (delivery.reason === "template_unavailable") return "A WhatsApp notice couldn't be sent. Your requests are all here in Find Me a Time.";
  return `${
    delivery.state === "failed"
      ? `A message to your ${name} couldn't be delivered at ${when(delivery.at)}.`
      : `A message to your ${name} at ${when(delivery.at)} may not have arrived.`
  } Continue here; nothing about your requests changed.`;
}

// Where Telegram keeps the chat, said beside the code, since it links on arrival (host-telegram-channel D13,
// link-on-code D1).
export const TELEGRAM_PRIVACY = COPY.en.link.privacyTelegram;

// What Thyme sends on WhatsApp, said beside the code (D12, link-on-code D1).
export const WHATSAPP_OPT_IN =
  "Thyme will message you on WhatsApp about your requests. If you have not written for a day, it sends a short notice instead.";

function CardShell({
  children,
  description,
  label = "iMessage",
  title,
}: {
  readonly children?: React.ReactNode;
  readonly description?: React.ReactNode;
  // The channel the card is about, or "Messaging" while the host chooses.
  readonly label?: string;
  readonly title: string;
}) {
  return (
    <section
      aria-labelledby={cardHeadingId(IMESSAGE_CARD_ID)}
      className="setup-card-enter relative flex min-w-0 scroll-mt-4 scroll-mb-4 flex-col overflow-hidden rounded-3xl bg-card px-5 py-4 text-sm text-card-foreground"
      data-imessage-card
      id={IMESSAGE_CARD_ID}
    >
      <div className="flex shrink-0 flex-col gap-0.5">
        <p className="min-h-6 text-xs leading-6 font-medium text-muted-foreground">{label}</p>
        <h3 className={HEADING_CLASS} id={cardHeadingId(IMESSAGE_CARD_ID)} tabIndex={-1}>
          {title}
        </h3>
        {description ? <div className="text-sm text-muted-foreground">{description}</div> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-3 pt-2.5">{children}</div>
    </section>
  );
}

export function CopyButton({ text, label, title = "Copy" }: { readonly text: string; readonly label: string; readonly title?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), 2500);
    return () => window.clearTimeout(timer);
  }, [state]);
  return (
    <>
      <Button
        aria-label={label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setState("copied");
          } catch {
            setState("failed");
          }
        }}
        type="button"
        variant="outline"
      >
        {state === "copied" ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
        {title}
      </Button>
      <span aria-live="polite" className="text-sm text-muted-foreground" role="status">
        {state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy; select the message instead." : ""}
      </span>
    </>
  );
}

export function PendingCode({
  busy,
  notice,
  onCancel,
  platform,
  status,
  switchers,
}: {
  readonly busy: boolean;
  readonly notice: React.ReactNode;
  readonly onCancel: () => void;
  readonly platform: MessagesPlatform;
  readonly status: Extract<ImessageStatus, { state: "pending" }>;
  // Use ... instead: a new attempt on another channel, which ends this one.
  readonly switchers: React.ReactNode;
}) {
  if (status.channel === "kakaotalk") return <PendingKakaoTalk busy={busy} notice={notice} onCancel={onCancel} status={status} switchers={switchers} />;
  if (status.channel === "telegram") return <PendingTelegram busy={busy} notice={notice} onCancel={onCancel} platform={platform} status={status} switchers={switchers} />;
  const whatsapp = status.channel === "whatsapp";
  const sms = status.channel === "sms";
  const phone = platform === "ios" || platform === "android";
  // A Mac gets the QR code too (D17): only a phone opens Messages from this card. WhatsApp's link opens
  // WhatsApp Web or the desktop app on a computer, so it is offered everywhere, beside the QR code.
  const link = whatsapp ? whatsAppLinkFor(status.lineNumber, status.message) : phone ? deepLinkFor(platform, status.lineNumber, status.message) : null;
  const qr = useMemo(
    () =>
      phone
        ? null
        : renderSVG(
            whatsapp ? (whatsAppLinkFor(status.lineNumber, status.message) ?? "") : sms ? smsQrPayload(status.lineNumber, status.message) : qrDeepLink(status.lineNumber, status.message),
            { border: 2 },
          ),
    [phone, sms, status, whatsapp],
  );
  const description = whatsapp
    ? phone
      ? "WhatsApp should open with the message written. Tap send there."
      : "Send this message from WhatsApp on your phone, or open WhatsApp on this computer."
    : link
      ? "Messages should open with the text written. Tap send there."
      : sms
        ? "Text this message to the number from your phone's Messages to link it."
        : "Send this message from your iPhone's Messages to link it.";

  return (
    <CardShell description={description} label={channelName(status.channel)} title={sms ? "Text the code from your phone" : `Send the message from your ${channelName(status.channel)}`}>
      {notice}
      <div className="flex min-w-0 flex-col gap-1 rounded-xl bg-secondary px-3 py-2">
        <p className="text-xs font-medium text-muted-foreground">To</p>
        <p className="font-mono text-sm tabular-nums">{whatsapp ? displayWhatsAppNumber(status.lineNumber) : status.lineNumber}</p>
        <p className="pt-1 text-xs font-medium text-muted-foreground">Message</p>
        <p className="font-mono text-sm break-all" data-testid="imessage-link-message">
          {status.message}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {link ? (
            <Button asChild>
              <a href={link}>
                <MessageCircleIcon aria-hidden />
                {whatsapp ? "Open WhatsApp" : "Open Messages"}
              </a>
            </Button>
          ) : null}
          <CopyButton label="Copy the link message" text={status.message} />
        </div>
      </div>
      {qr ? (
        <figure className="flex flex-col items-start gap-1">
          <div
            aria-label={whatsapp ? "QR code that opens WhatsApp with this message on your phone" : sms ? "QR code that opens Messages with this text on your phone" : "QR code that opens Messages with this message on your iPhone"}
            className="size-40 rounded-lg bg-white p-1 [&_svg]:size-full"
            data-testid="imessage-qr"
            // The SVG is generated locally from the line number and the message.
            dangerouslySetInnerHTML={{ __html: qr }}
            role="img"
          />
          <figcaption className="text-xs text-muted-foreground">
            {whatsapp ? "Scan with your phone's camera to open WhatsApp." : sms ? "Scan with your phone's camera to open Messages." : "Scan with your iPhone's camera to open Messages."}
          </figcaption>
        </figure>
      ) : null}
      {whatsapp ? <p className="text-sm text-muted-foreground">{WHATSAPP_OPT_IN}</p> : null}
      <p className="text-sm text-muted-foreground" role="status">
        Waiting for your message. The code works until {when(status.expiresAt)}.
      </p>
      <CardActions>
        {switchers}
        <QuietButton disabled={busy} onClick={onCancel}>
          Cancel
        </QuietButton>
      </CardActions>
    </CardShell>
  );
}

// A Telegram code (host-telegram-channel design 6): the bot's start link, which a phone opened already; a
// computer gets Open Telegram (Telegram Desktop or Telegram Web), the link's QR code and Copy. On a computer
// Open Telegram opens a new tab, so this card stays to show Confirm and link once Start arrives (#369). A
// host who opens the bot another way can send the code itself.
function PendingTelegram({
  busy,
  notice,
  onCancel,
  platform,
  status,
  switchers,
}: {
  readonly busy: boolean;
  readonly notice: React.ReactNode;
  readonly onCancel: () => void;
  readonly platform: MessagesPlatform;
  readonly status: Extract<ImessageStatus, { state: "pending" }>;
  readonly switchers: React.ReactNode;
}) {
  const phone = platform === "ios" || platform === "android";
  const link = telegramLinkFor(status.lineNumber, status.message);
  const qr = useMemo(() => (phone || !link ? null : renderSVG(link, { border: 2 })), [link, phone]);

  return (
    <CardShell
      description={
        phone ? "Telegram should open at Thyme's bot. Tap Start there." : "Open Thyme's bot in Telegram on your phone or this computer, and tap Start."
      }
      label="Telegram"
      title="Start Thyme's bot in Telegram"
    >
      {notice}
      <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border px-3 py-2">
        <p className="text-xs font-medium text-muted-foreground">Bot</p>
        <p className="font-mono text-sm">@{status.lineNumber}</p>
        <p className="pt-1 text-xs font-medium text-muted-foreground">Code</p>
        <p className="font-mono text-sm break-all" data-testid="imessage-link-message">
          {status.message}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {link ? (
            <Button asChild>
              <a href={link} {...appLinkTarget("telegram", phone)}>
                <MessageCircleIcon aria-hidden />
                Open Telegram
              </a>
            </Button>
          ) : null}
          {link ? <CopyButton label="Copy the Telegram link" text={link} /> : null}
        </div>
      </div>
      {qr ? (
        <figure className="flex flex-col items-start gap-1">
          <div
            aria-label="QR code that opens Thyme's bot in Telegram on your phone"
            className="size-40 rounded-lg bg-white p-1 [&_svg]:size-full"
            data-testid="imessage-qr"
            // The SVG is generated locally from the bot's start link.
            dangerouslySetInnerHTML={{ __html: qr }}
            role="img"
          />
          <figcaption className="text-xs text-muted-foreground">Scan with your phone&apos;s camera to open Telegram.</figcaption>
        </figure>
      ) : null}
      <p className="text-sm text-muted-foreground">{TELEGRAM_PRIVACY}</p>
      <p className="text-sm text-muted-foreground" role="status">
        Waiting for you to tap Start. The code works until {when(status.expiresAt)}.
      </p>
      <CardActions>
        {switchers}
        <QuietButton disabled={busy} onClick={onCancel}>
          Cancel
        </QuietButton>
      </CardActions>
    </CardShell>
  );
}

// A KakaoTalk code (host-kakaotalk-channel design 6): the privacy sentence and what linking ends come first,
// then Thyme's KakaoTalk ID to add as a friend and the code to send in that 1:1 chat. KakaoTalk has no
// friend-add link for an ID, so the ID is shown with Copy. The card polls and moves to linked by itself.
function PendingKakaoTalk({
  busy,
  notice,
  onCancel,
  status,
  switchers,
}: {
  readonly busy: boolean;
  readonly notice: React.ReactNode;
  readonly onCancel: () => void;
  readonly status: Extract<ImessageStatus, { state: "pending" }>;
  readonly switchers: React.ReactNode;
}) {
  const t = COPY.en.kt.code;
  return (
    <CardShell description={COPY.en.kt.link.lede} label="KakaoTalk" title="Send Thyme your code on KakaoTalk">
      {notice}
      <p className="text-sm text-muted-foreground">{t.privacy}</p>
      {status.replaces ? <p className="text-sm">{t.replaces(channelName(status.replaces))}</p> : null}
      <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-border px-3 py-2">
        <p className="text-xs font-medium text-muted-foreground">{t.idLabel}</p>
        <p className="font-mono text-sm break-all" data-testid="kakaotalk-id">
          {status.lineNumber}
        </p>
        <p className="text-xs text-muted-foreground">{t.idHelp}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <CopyButton label={t.copyIdLabel} text={status.lineNumber} title={t.copyId} />
        </div>
        <p className="pt-1 text-xs font-medium text-muted-foreground">{t.codeLabel}</p>
        <p className="font-mono text-sm break-all" data-testid="imessage-link-message">
          {status.message}
        </p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <CopyButton label={t.copyCodeLabel} text={status.message} title={t.copyCode} />
        </div>
      </div>
      <p className="text-sm text-muted-foreground" role="status">
        {t.waiting(when(status.expiresAt))}
      </p>
      <CardActions>
        {switchers}
        <QuietButton disabled={busy} onClick={onCancel}>
          Cancel
        </QuietButton>
      </CardActions>
    </CardShell>
  );
}

function FallbackCode({
  busy,
  notice,
  onCancel,
  onResend,
  onVerify,
  status,
}: {
  readonly busy: ImessageOperation | null;
  readonly notice: React.ReactNode;
  readonly onCancel: () => void;
  readonly onResend: () => void;
  readonly onVerify: (code: string) => Promise<{ result?: unknown } | null>;
  readonly status: Extract<ImessageStatus, { state: "fallback" }>;
}) {
  const id = useId();
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const canResend = status.resendAt !== null && Date.parse(status.resendAt) <= now;

  const sendText: Readonly<Record<typeof status.send, string>> = {
    failed: "The code couldn't be sent. Check the number or use Connect iMessage instead.",
    queued: "Sending your code...",
    sent: "Code sent.",
    uncertain: "The code may still arrive. Wait a moment before asking for another.",
  };

  return (
    <CardShell description={`To ${status.number}. ${sendText[status.send]}`} title="Enter the code we texted you">
      {notice}
      <form
        className="flex flex-col gap-2"
        onSubmit={async (event: FormEvent) => {
          event.preventDefault();
          const outcome = await onVerify(code);
          const result = outcome?.result as { status?: string; attemptsLeft?: number } | undefined;
          setWrong(result?.status === "wrong" ? (result.attemptsLeft ?? 0) : null);
          setCode("");
        }}
      >
        <label className="text-sm font-medium" htmlFor={id}>
          Six-digit code
        </label>
        <Input
          aria-describedby={wrong !== null ? `${id}-wrong` : undefined}
          aria-invalid={wrong !== null}
          autoComplete="one-time-code"
          id={id}
          inputMode="numeric"
          maxLength={6}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
          pattern="\d{6}"
          required
          value={code}
        />
        {wrong !== null ? (
          <p className={cn("text-sm", "text-destructive")} id={`${id}-wrong`}>
            {wrong > 0 ? `That code isn't right. ${wrong} ${wrong === 1 ? "try" : "tries"} left.` : "That code no longer works. Ask for a new one."}
          </p>
        ) : null}
        <CardActions>
          <Button disabled={busy !== null || code.length !== 6} type="submit">
            <CheckIcon aria-hidden />
            {busy === "imessage.link.verify_code" ? "Checking..." : "Confirm and link"}
          </Button>
          {status.sendsLeft > 0 ? (
            <QuietButton disabled={busy !== null || !canResend} onClick={onResend}>
              Send a new code
            </QuietButton>
          ) : null}
          <QuietButton disabled={busy !== null} onClick={onCancel}>
            Use a different way
          </QuietButton>
        </CardActions>
      </form>
    </CardShell>
  );
}

export function ContactCardLine({
  busy,
  onCheck,
  onShare,
  state,
}: {
  readonly busy: boolean;
  readonly onCheck: () => void;
  readonly onShare: () => void;
  readonly state: "queued" | "sent" | "failed" | "uncertain" | null;
}) {
  if (state === "queued") return <p className="text-sm text-muted-foreground" role="status">Sending your contact card...</p>;
  if (state === "uncertain") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">The contact card may have arrived. Check your conversation.</span>
        <QuietButton disabled={busy} onClick={onCheck}>
          Check contact status
        </QuietButton>
      </div>
    );
  }
  // A sent card can be shared again: linking already sends one (D22), and the
  // host may not have saved it.
  return (
    <div className="flex flex-col gap-1">
      {state === "sent" ? <p className="text-sm text-muted-foreground">Contact card sent.</p> : null}
      {state === "failed" ? <p className="text-sm text-muted-foreground">The contact card couldn&apos;t be sent.</p> : null}
      <CardActions>
        <Button disabled={busy} onClick={onShare} type="button" variant="outline">
          Add to contacts
        </Button>
      </CardActions>
    </div>
  );
}

// The channels whose link code needs the host's number first (imessage-number-registration D1, guest-whatsapp-link D3).
function needsNumber(channel: MessagingChannel) {
  return channel === "imessage" || channel === "whatsapp";
}
