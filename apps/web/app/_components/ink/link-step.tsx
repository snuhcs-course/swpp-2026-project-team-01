"use client";

import type { ImessageOperation, ImessageStatus } from "@lib/contracts/imessage";
import {
  askChannels,
  channelName,
  shownChannel,
  deviceKind,
  type DeviceKind,
  type MessagingChannel,
  prefersKorean,
  switchChannels,
} from "@lib/contracts/messaging-channel";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { appLinkFor, readStatus, rememberedLater, sendCommand } from "@/app/_components/imessage/imessage-card";
import { Brand, CopyButton, InkStage } from "./chrome";
import { channelCopy, COPY, type Locale } from "./copy";
import { AppGlyph, ExternalIcon, StatusMark } from "./icons";
import { KakaoTalkFriendGuide } from "./kakaotalk-friend-guide";
import { NumberForm } from "./number-form";
import { SmsConsent } from "@/app/_components/sms/sms-consent";
import { clock, isPhone, MessagePreview, type SendCode, SendPanel, shownNumber, useNow, usePlatform } from "./send";

// After Google sign-in, an incomplete host chooses a configured messaging app and verifies its sender before
// setup continues in that conversation. A pending attempt resumes here, including one started from the landing
// page. The code links as soon as its message arrives (link-on-code D1): the step polls while it is pending and
// moves to Linked by itself, naming the sender with Not my number — unlink as the way back (D2).
// An iMessage code needs the host's number first (imessage-number-registration D1, D3): Photon's shared lines
// read only registered numbers, so the step asks for it, the server registers it, and the code it makes is
// addressed to the number Photon assigned. The number is kept for this visit, so a new code needs no new entry.
// A WhatsApp code asks for the number the same way (guest-whatsapp-link D3); it is registered, and the code
// stays addressed to the WhatsApp number. Each channel's number is kept apart.
// KakaoTalk (host-kakaotalk-channel design 6, D6) is one of the app question's choices on every device where it
// is configured, recommended and listed first when the browser asks for Korean first. Its code has a screen of
// its own on every device: the privacy sentence and what linking ends, then Thyme's KakaoTalk ID and the code,
// each with Copy, since no link adds a friend by ID or writes the message.
// SMS (sms-channel design 5, D8) is the first choice on every non-Apple device where it is configured and its
// gateway is healthy. Its code needs no number but the SMS consent first: the step shows the checkbox unticked
// with the encryption and rates sentence and Get my code, disabled until it is ticked, and the code is then sent
// from Messages to the SMS number like an iMessage code.

const POLL_MS = 2000;

// `calendarConnected` marks the return from Google consent begun at Thyme's Calendar link (host-imessage-channel
// D19), which the sign-in callback sends only once the Calendar grant is usable: a linked host then reads that
// Calendar is connected and that setup carries on in the conversation, not the link confirmation again.
export function LinkStep({
  calendarConnected = false,
  children,
  locale,
  ready,
}: {
  readonly calendarConnected?: boolean;
  readonly children: ReactNode;
  readonly locale: Locale;
  readonly ready: boolean;
}) {
  const base = COPY[locale];
  const platform = usePlatform();
  const phone = isPhone(platform);
  const [shown, setShown] = useState<"loading" | "step" | "chat">("loading");
  const [status, setStatus] = useState<ImessageStatus | null>(null);
  // The latest code, kept after the server stops showing it so the screen can say it ran out.
  const [code, setCode] = useState<SendCode | null>(null);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState<ImessageOperation | null>(null);
  const [error, setError] = useState("");
  // What this device is offered, the app question while it is open, and the channel last asked for.
  const [device, setDevice] = useState<DeviceKind>("other");
  // The browser asks for Korean first: KakaoTalk is recommended (host-kakaotalk-channel D6).
  const [korean, setKorean] = useState(false);
  const [asking, setAsking] = useState(false);
  const [wanted, setWanted] = useState<MessagingChannel | null>(null);
  // The numbers entered for iMessage and WhatsApp on this visit, and whether the step is asking for the
  // wanted channel's.
  const [numbers, setNumbers] = useState<Partial<Record<MessagingChannel, string>>>({});
  const [askingNumber, setAskingNumber] = useState(false);
  // SMS asks for the consent before its code.
  const [askingConsent, setAskingConsent] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const idRef = useRef<HTMLSpanElement>(null);
  const codeRef = useRef<HTMLSpanElement>(null);
  const now = useNow(shown === "step");

  const take = useCallback((next: ImessageStatus | null | undefined) => {
    if (!next) return;
    setStatus(next);
    if (next.state === "pending") setCode({ channel: next.channel, expiresAt: next.expiresAt, lineNumber: next.lineNumber, message: next.message });
  }, []);

  const command = useCallback(
    async (operation: ImessageOperation, input: unknown = {}) => {
      setBusy(operation);
      setError("");
      const outcome = await sendCommand({ input, operation, retryKey: crypto.randomUUID() });
      setBusy(null);
      take(outcome.status);
      if (outcome.lost) setError(base.send.lost);
      else if (outcome.error) setError(outcome.error.category === "rate_limited" ? base.send.limited : base.send.error);
      return !outcome.lost && !outcome.error;
    },
    [base, take],
  );

  // A code for the channel; the app question closes once it is made. iMessage and WhatsApp ask for the
  // number first.
  const newCode = useCallback(
    async (channel: MessagingChannel) => {
      setOpened(false);
      setWanted(channel);
      if (channel === "sms") {
        // A code on another channel ends here, so only the SMS one can link after the consent.
        if (status?.state === "pending" && status.channel !== "sms" && !(await command("imessage.link.cancel"))) return;
        setAsking(false);
        setAskingNumber(false);
        setAskingConsent(true);
        return;
      }
      setAskingConsent(false);
      const entered = numbers[channel];
      if (needsNumber(channel) && !entered) {
        setAsking(false);
        setAskingNumber(true);
        return;
      }
      if (await command("imessage.link.create", needsNumber(channel) ? { channel, number: entered } : { channel })) {
        setAsking(false);
        setAskingNumber(false);
      }
    },
    [command, numbers, status],
  );

  // Get my code on the SMS consent screen.
  const smsCode = useCallback(
    async (consentVersion: string) => {
      if (await command("imessage.link.create", { channel: "sms", consentVersion })) {
        setAskingConsent(false);
        setOpened(false);
      }
    },
    [command],
  );

  // The number form's submit: a refused number shows under the field, anything else as the step's notice.
  const submitNumber = useCallback(
    async (e164: string) => {
      const channel = wanted ?? "imessage";
      setBusy("imessage.link.create");
      setError("");
      const outcome = await sendCommand({ input: { channel, number: e164 }, operation: "imessage.link.create", retryKey: crypto.randomUUID() });
      setBusy(null);
      take(outcome.status);
      if (!outcome.lost && !outcome.error) {
        setNumbers((entered) => ({ ...entered, [channel]: e164 }));
        setAskingNumber(false);
        setAsking(false);
        setOpened(false);
        return null;
      }
      if (!outcome.lost && outcome.error?.category === "invalid_input") return "invalid" as const;
      if (!outcome.lost && outcome.error?.category === "rate_limited") {
        setError(base.send.limited);
        return null;
      }
      return "other" as const;
    },
    [base, take, wanted],
  );

  // New hosts must choose and verify a messaging channel before setup continues
  // there. Existing hosts with completed setup can still open the workspace.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      const first = await readStatus();
      const kind = deviceKind(navigator.userAgent);
      setDevice(kind);
      setKorean(prefersKorean([...(navigator.languages ?? []), navigator.language]));
      // Legacy setup E2E suites still exercise the web workspace. Only their
      // isolated test server may honor the old fixture flag; deployed builds
      // never set this variable and cannot defer linking.
      if (process.env.NEXT_PUBLIC_E2E_TEST === "1" && rememberedLater()) {
        setShown("chat");
        return;
      }
      if (ready && first?.state !== "pending") {
        setShown("chat");
        return;
      }
      // A returning KakaoTalk host must reach the web review, not the Linked
      // screen which sends them back to chat. Fresh links still show Linked.
      if (!calendarConnected && first?.state === "linked" && first.channel === "kakaotalk") {
        setShown("chat");
        return;
      }
      if (first) take(first);
      setShown("step");
      if (first?.state === "none") setAsking(true);
    })();
  }, [ready, take]);

  // The Calendar return's words belong to this visit only: drop the flag from the address, so a reload or a
  // later visit through history does not say Calendar is connected again.
  useEffect(() => {
    if (calendarConnected) window.history.replaceState(window.history.state, "", "/app");
  }, [calendarConnected]);

  const state = status?.state;
  useEffect(() => {
    if (shown !== "step" || state !== "pending") return;
    const id = window.setInterval(() => void readStatus().then(take), POLL_MS);
    return () => window.clearInterval(id);
  }, [shown, state, take]);

  const expired = state !== "linked" && code !== null && Date.parse(code.expiresAt) <= now;
  const screen =
    state === "linked"
      ? "connected"
      : asking
        ? "ask"
        : askingConsent
          ? "consent"
          : askingNumber
          ? "number"
          : !code
            ? "nocode"
            : code.channel === "kakaotalk"
              ? expired
                ? "expired"
                : "kakaotalk"
              : expired && phone
              ? "expired"
              : phone
                ? opened
                  ? "waiting"
                  : "send"
                : "panel";

  // The heading moves with the screen, so a screen reader hears each change.
  useEffect(() => heading.current?.focus({ preventScroll: true }), [screen, expired]);

  if (shown === "chat") return <>{children}</>;
  if (shown === "loading") {
    return (
      <p className="sr-only" role="status">
        Loading your workspace...
      </p>
    );
  }
  if (!status || status.state === "unavailable" || status.state === "fallback" ||
    (status.state === "none" && askChannels(status.channels).filter((option) => device !== "android" || option !== "imessage").length === 0)) {
    return (
      <InkStage locale={locale}>
        <div className="inner" data-screen="imessage-link">
          <header className="top site-header"><Brand href="/app" /></header>
          <main className="handoff">
            <h1>{base.link.unavailableTitle}</h1>
            <p className="lede small">{base.link.unavailableLede}</p>
            <div className="verify-actions">
              <button className="primary-btn" onClick={() => window.location.reload()} type="button">{base.link.retry}</button>
              {status?.state === "fallback" ? (
                <button className="link-btn" onClick={async () => {
                  if (await command("imessage.link.cancel")) setAsking(true);
                }} type="button">{base.link.chooseAnother}</button>
              ) : null}
            </div>
          </main>
        </div>
      </InkStage>
    );
  }

  // The channel on screen: the binding's, the one whose number is asked, else the code's, else the one
  // asked for.
  const channel: MessagingChannel =
    status.state === "linked"
      ? status.channel
      : screen === "number" || screen === "consent"
        ? (wanted ?? "imessage")
        : (code?.channel ?? wanted ?? "imessage");
  const c = channelCopy(base, channel);
  // The device's own channel comes first and is recommended (sms-channel D8): iMessage on Apple devices and,
  // where it is configured, SMS on every other device; KakaoTalk where the browser asks for Korean first
  // (host-kakaotalk-channel D6).
  // A computer with neither SMS nor a Korean browser recommends its first other channel, never KakaoTalk.
  const listed = askChannels(status.channels).filter((option) => device !== "android" || option !== "imessage");
  const recommended = shownChannel(device, status.channels, null, korean) ?? listed.find((option) => option !== "kakaotalk") ?? listed[0];
  const availableChannels = listed.sort((a, b) => Number(b === recommended) - Number(a === recommended));
  const others =
    screen === "number" || screen === "consent"
      ? switchChannels(device, status.channels, channel, korean)
      : code && (screen === "panel" || screen === "send" || screen === "waiting" || screen === "kakaotalk")
        ? switchChannels(device, status.channels, code.channel, korean)
        : [];

  const toChat = () => {
    if (!ready) return;
    setShown("chat");
    window.scrollTo({ top: 0 });
  };

  const skip = (alt: string) => !ready ? null : (
    <span>
      {alt}{" "}
      <button className="link-btn" onClick={toChat} type="button">
        {c.link.skip}
      </button>
    </span>
  );
  // Use another channel instead: a code on that channel, which ends this one.
  const switcher =
    others.length > 0
      ? others.map((other) => (
          <button className="link-btn" disabled={busy !== null} key={other} onClick={() => void newCode(other)} type="button">
            {c.link.switchTo(channelName(other))}
          </button>
        ))
      : null;
  // Nothing is confirmed after the code arrives (link-on-code D1), so the screens that show the code say
  // what linking agrees to: WhatsApp's notice outside the 24-hour window.
  const terms = channel === "whatsapp" ? <p className="lede small">{c.link.optIn}</p> : null;
  const notice = error ? (
    <p className="field-help error" role="alert">
      {error}
    </p>
  ) : null;

  let body: ReactNode;
  switch (screen) {
    case "panel":
      return (
        <InkStage locale={locale}>
          <div className="inner" data-screen="imessage-link">
            <header className="top site-header">
              <Brand href="/app" />
            </header>
            <main className="panel-page">
              <section aria-labelledby="connect-h" className="modal">
                <SendPanel
                  busy={busy !== null}
                  code={code!}
                  foot={
                    <>
                      {terms}
                      {switcher}
                      {skip(c.link.altDesktop)}
                      <span className="fine" style={{ maxWidth: "64ch" }}>
                        {c.send.fine}
                      </span>
                      {notice}
                    </>
                  }
                  headingRef={heading}
                  labels={c.copy}
                  lede={c.link.lede}
                  locale={locale}
                  now={now}
                  onNewCode={() => void newCode(channel)}
                  pageHeading
                  platform={platform}
                  t={c.send}
                  title={c.link.heading}
                  titleId="connect-h"
                />
              </section>
            </main>
          </div>
        </InkStage>
      );

    case "kakaotalk": {
      const replaces = status.state === "pending" ? status.replaces : undefined;
      body = (
        <main className="handoff">
          <h1 ref={heading} tabIndex={-1}>
            {c.link.heading}
          </h1>
          <p className="lede small">{c.link.lede}</p>
          <p className="lede small">{c.kt.code.privacy}</p>
          {replaces ? <p className="lede small">{c.kt.code.replaces(channelName(replaces))}</p> : null}
          <p className="sent-to">{c.kt.code.idLabel}</p>
          <div className="copyrow kakao-copyrow" style={{ width: "100%" }}>
            <span className="val" data-testid="kakaotalk-id" ref={idRef}>
              {code!.lineNumber}
            </span>
            <CopyButton className="copy" fallbackTarget={idRef} labels={{ ...c.copy, idle: c.kt.code.copyId }} text={code!.lineNumber} />
          </div>
          <KakaoTalkFriendGuide id={code!.lineNumber} t={c.kt.code.guide} />
          <p className="sent-to">{c.kt.code.codeLabel}</p>
          <div className="copyrow kakao-copyrow" style={{ width: "100%" }}>
            <span className="val" data-testid="imessage-link-message" ref={codeRef}>
              {code!.message}
            </span>
            <CopyButton className="copy" fallbackTarget={codeRef} labels={{ ...c.copy, idle: c.kt.code.copyCode }} text={code!.message} />
          </div>
          <span className="code-left" role="status">{c.send.left(clock(Date.parse(code!.expiresAt) - now))}</span>
          {notice}
          <p className="fine">{c.send.fine}</p>
          {switcher ? <p className="opens">{switcher}</p> : null}
          <p className="alt">{skip(phone ? c.link.altPhone : c.link.altDesktop)}</p>
        </main>
      );
      break;
    }

    case "ask":
      // Another computer: which app the host uses on their phone decides the code (D7).
      body = (
        <main className="handoff">
          <h1 ref={heading} tabIndex={-1}>
            {c.link.askTitle}
          </h1>
          <p className="lede small">{c.link.askLede}</p>
          <div className={`choices choices-${availableChannels.length}`}>
            {availableChannels.map((option) => (
              <div className="choice-wrap" key={option}>
                {option === recommended ? (
                  <span className="choice-badge" id="channel-recommended">Recommended</span>
                ) : null}
                <button
                  aria-describedby={option === recommended ? "channel-recommended" : undefined}
                  aria-disabled={busy !== null}
                  className="secondary-btn choice-btn"
                  onClick={() => busy === null && void newCode(option)}
                  type="button"
                >
                  <AppGlyph channel={option} />
                  {channelName(option)}
                </button>
              </div>
            ))}
          </div>
          {notice}
          <p className="alt">{skip(c.link.altDesktop)}</p>
        </main>
      );
      break;

    case "consent":
      body = (
        <main className="handoff">
          <h1 ref={heading} tabIndex={-1}>
            {c.link.heading}
          </h1>
          <p className="lede small">{c.link.lede}</p>
          <SmsConsent busy={busy !== null} onStart={(consentVersion) => void smsCode(consentVersion)} />
          {notice}
          {switcher ? <p className="opens">{switcher}</p> : null}
          <p className="alt">{skip(phone ? c.link.altPhone : c.link.altDesktop)}</p>
        </main>
      );
      break;

    case "number":
      body = (
        <main className="handoff">
          <h1 ref={heading} tabIndex={-1}>
            {c.number.heading}
          </h1>
          <p className="lede small">{c.number.lede}</p>
          <NumberForm cta="host_link_messenger" id="link-number" key={channel} look="ink" onSubmit={submitNumber} t={c.number} />
          {notice}
          <p className="fine">{c.number.fine}</p>
          {switcher ? <p className="opens">{switcher}</p> : null}
          <p className="alt">{skip(phone ? c.link.altPhone : c.link.altDesktop)}</p>
        </main>
      );
      break;

    case "send": {
      const link = appLinkFor(code!.channel, platform, code!.lineNumber, code!.message);
      body = (
        <main className="handoff">
          <h1 ref={heading} tabIndex={-1}>
            {c.link.heading}
          </h1>
          <p className="lede small">{c.link.ledePhone}</p>
          <MessagePreview code={code!} t={c.send} />
          {terms}
          <a className="primary-btn wide" href={link ?? "#"} onClick={() => setOpened(true)}>
            <AppGlyph channel={code!.channel} />
            {c.send.open}
          </a>
          <p className="opens">
            <ExternalIcon />
            <span>{c.send.opensNote}</span>
          </p>
          {notice}
          <p className="fine">{c.send.fine}</p>
          {switcher ? <p className="opens">{switcher}</p> : null}
          <p className="alt">{skip(c.link.altPhone)}</p>
        </main>
      );
      break;
    }

    case "waiting":
      body = (
        <main className="handoff verify">
          <StatusMark state="busy" />
          <h1 ref={heading} tabIndex={-1}>
            {c.send.waiting}
          </h1>
          <p className="lede">{c.send.waitingLede}</p>
          <p className="sent-to">
            {c.send.to} <b>Thyme · {shownNumber(code!)}</b>
          </p>
          <span className="code-left">{c.send.left(clock(Date.parse(code!.expiresAt) - now))}</span>
          <div className="verify-help">
            <a className="link-btn" href={appLinkFor(code!.channel, platform, code!.lineNumber, code!.message) ?? "#"}>
              {c.send.reopen}
            </a>
            {switcher}
            {skip(c.link.altPhone)}
          </div>
          {notice}
        </main>
      );
      break;

    case "expired":
      body = (
        <main className="handoff verify">
          <StatusMark state="failed" />
          <h1 ref={heading} tabIndex={-1}>
            {c.link.expired}
          </h1>
          <p className="lede">{c.link.expiredLede}</p>
          <div className="verify-actions">
            <button aria-disabled={busy !== null} className="primary-btn" onClick={() => busy === null && void newCode(channel)} type="button">
              {c.link.again}
            </button>
            {ready ? <button className="link-btn" onClick={toChat} type="button">{c.link.skip}</button> : null}
          </div>
          {notice}
        </main>
      );
      break;

    case "connected": {
      const linked = status as Extract<ImessageStatus, { state: "linked" }>;
      const appUrl = linked.channel === "kakaotalk"
        ? null
        : linked.channel === "whatsapp"
          ? "https://wa.me/" + linked.lineNumber.replace(/^\+/, "")
          : linked.channel === "sms" && (platform === "ios" || platform === "android") ? "sms:" + linked.lineNumber
          : platform === "ios" || platform === "mac" ? "sms:" + linked.lineNumber : null;
      body = (
        <main className="handoff verify">
          <StatusMark state="done" />
          <h1 ref={heading} tabIndex={-1}>
            {calendarConnected ? c.link.calendarConnected : c.link.connected}
          </h1>
          <p className="lede">{calendarConnected ? c.link.calendarConnectedLede : c.link.connectedLede}</p>
          <p className="sent-to">
            {c.link.linkedTo} <b>{linked.sender}</b>
          </p>
          <div className="verify-actions">
            {appUrl ? <a className="primary-btn" href={appUrl}>{c.link.openConnected(channelName(linked.channel))}</a> : null}
            <a className="link-btn faint" href="/app?view=dashboard">{c.link.goHome}</a>
          </div>
          {/* The sender is on screen at once, so a code that leaked and linked someone else ends here; the
              channel choice comes back for a new code (link-on-code D2). */}
          <p className="alt">
            <button
              className="link-btn"
              disabled={busy !== null}
              onClick={async () => {
                if (await command("imessage.unlink")) {
                  setCode(null);
                  setOpened(false);
                  setAsking(true);
                }
              }}
              type="button"
            >
              {busy === "imessage.unlink" ? c.link.unlinking : c.link.notMine}
            </button>
          </p>
          {notice}
        </main>
      );
      break;
    }

    default:
      // No code could be made (for example too many tries): show the retry action.
      body = (
        <main className="handoff">
          <h1 ref={heading} tabIndex={-1}>
            {c.link.heading}
          </h1>
          {notice}
          <div className="verify-actions" style={{ alignItems: "flex-start" }}>
            <button aria-disabled={busy !== null} className="primary-btn" onClick={() => busy === null && void newCode(channel)} type="button">
              {c.send.newCode}
            </button>
          </div>
          <p className="alt">{skip(phone ? c.link.altPhone : c.link.altDesktop)}</p>
        </main>
      );
  }

  return (
    <InkStage locale={locale}>
      <div className="inner" data-screen="imessage-link">
        <header className="top site-header">
          <Brand href="/app" />
        </header>
        {body}
      </div>
    </InkStage>
  );
}

// The channels whose link code needs the person's number first (imessage-number-registration D1, guest-whatsapp-link D3).
function needsNumber(channel: MessagingChannel) {
  return channel === "imessage" || channel === "whatsapp";
}
