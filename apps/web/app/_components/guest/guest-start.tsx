"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowLeftIcon, SlidersHorizontalIcon } from "lucide-react";
import { InkStage, Brand, CopyButton } from "@/app/_components/ink/chrome";
import { COPY } from "@/app/_components/ink/copy";
import { ResendLinkForm } from "@/app/_components/requester/resend-link-form";
import { ImessageUpdates, type CommandOutcome, type RequesterCardContext } from "@/app/_components/requester/cards";
import { AuthoredMessages, useAuthoredMessageReveal } from "@/app/_components/setup/authored-messages";
import { ChatComposer } from "@/components/chat/composer";
import { ChatConversation, ChatConversationContent, ChatItem } from "@/components/chat/conversation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GuestCard, GuestCardActions } from "./guest-card";
import { COMPOSER_LOCKED, GuestFrame, openingMessages, RequestPanel } from "./guest-frame";
import { browserLanguage, useGuestTimezone } from "./timezone";
import { noticeOf } from "./notices";
import { REQUESTER_IMESSAGE_OPERATIONS } from "@lib/contracts/requester-imessage";
import { cta } from "@/lib/analytics";

// A ready host's booking link, /{handle} (guest-flow-completion U6 to U8).
//
// The landing offers one Messages start, optional KakaoTalk and folded agent
// instructions. Messages switches between iMessage and available Android/SMS
// before identity. The web intake remains for existing Google returns only.
//
// A signed-in account (host-as-guest-session, #183) is recognized: on another
// host's link the landing says so and offers **Continue your request** when the
// account already has an open request there, and the identity card offers
// **Continue as {name}**, which identifies the draft with the account's name
// and Google-verified address (request.identify_account) without another
// account. On the account's own link the landing says it is theirs.

// The signed-in account as the booking link sees it; null for anyone else.
export type GuestVisitor = {
  readonly name: string;
  readonly ownLink: boolean;
  readonly openRequestPath: string | null;
};

const GOOGLE_NOTICES: Readonly<Record<string, string>> = {
  cancelled: "Google sign-in was cancelled. Nothing was changed; continue with or without Google.",
};

// Where a draft starts: a ready host's page, or a group meeting's shared link
// (group-scheduling design 2).
export type StartTarget = { readonly kind: "host"; readonly handle: string } | { readonly kind: "group"; readonly token: string };

function nonceKey(target: StartTarget) {
  return target.kind === "host" ? `fmat.start-nonce:${target.handle}` : `fmat.start-nonce:g:${target.token}`;
}

function storedNonce(target: StartTarget, fresh = false) {
  try {
    const kept = fresh ? null : window.sessionStorage.getItem(nonceKey(target));
    if (kept) return kept;
    const nonce = crypto.randomUUID();
    window.sessionStorage.setItem(nonceKey(target), nonce);
    return nonce;
  } catch {
    return crypto.randomUUID();
  }
}

type StartOutcome = { readonly ok: true; readonly bookingId: string } | { readonly ok: false; readonly message: string };

// request.start under the tab's nonce: the same draft on a second try. A nonce
// whose draft is gone (deleted after a day) is replaced once. fresh starts a
// new draft at once, for a room member continuing with Google again from
// their own answer, whose tab's nonce may name that answer itself.
export async function startDraft(target: StartTarget, timezone: string, options: { readonly fresh?: boolean } = {}): Promise<StartOutcome> {
  for (const fresh of options.fresh ? [true] : [false, true]) {
    try {
      const nonce = storedNonce(target, fresh);
      const response = await fetch(target.kind === "host" ? "/api/requests/start" : "/api/requests/start-group", {
        body: JSON.stringify(
          target.kind === "host"
            ? { handle: target.handle, language: browserLanguage(), nonce, timezone }
            : { group: target.token, language: browserLanguage(), nonce, timezone },
        ),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const body = (await response.json().catch(() => ({}))) as { bookingId?: string; code?: string; error?: string };
      if (response.ok && body.bookingId) return { bookingId: body.bookingId, ok: true };
      if (body.code === "rate_limited") return { message: body.error ?? "Too many new requests right now. Try again later.", ok: false };
      if (body.code === "group_closed") return { message: body.error ?? "This group meeting is no longer taking answers.", ok: false };
    } catch {
      return { message: "That did not go through. Try again.", ok: false };
    }
  }
  return { message: target.kind === "host" ? "This page is not taking requests right now." : "This group meeting is no longer taking answers.", ok: false };
}

export function GuestStart({
  host,
  kakaotalk = false,
  sms = false,
  visitor = null,
}: {
  readonly host: { readonly displayName: string; readonly handle: string };
  // Whether the Messages start offers Android/SMS: SMS is
  // configured and its gateway is healthy.
  readonly sms?: boolean;
  // Whether the page offers **Start in KakaoTalk** (guest-kakaotalk-start):
  // KakaoTalk is configured.
  readonly kakaotalk?: boolean;
  readonly visitor?: GuestVisitor | null;
}) {
  const [web, setWeb] = useState(false);
  const [messengerFirst, setMessengerFirst] = useState<"imessage" | "sms" | "kakaotalk" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // A Google return lands on the web start, with its notice.
  useEffect(() => {
    const google = new URLSearchParams(window.location.search).get("google");
    if (!google) return;
    setWeb(true);
    setNotice(noticeOf(GOOGLE_NOTICES, google));
    window.history.replaceState(null, "", window.location.pathname);
  }, [host.handle]);

  const account = visitor && !visitor.ownLink ? visitor : null;
  if (messengerFirst) return <ImessageStart initialChannel={messengerFirst} host={host} sms={sms} onBack={() => setMessengerFirst(null)} />;
  if (web) return <WebStart account={account} host={host} notice={notice} />;
  return <BookingLanding host={host} onImessage={() => setMessengerFirst("imessage")} onKakaoTalk={kakaotalk ? () => setMessengerFirst("kakaotalk") : undefined} visitor={visitor} />;
}

// The messenger start's heading and line, before and after the code arrives.
function startCopy(channel: "imessage" | "sms" | "kakaotalk", linked: boolean, host: string) {
  if (channel === "kakaotalk") {
    return linked
      ? { lede: "Thyme will ask for your name in KakaoTalk. Continue the request there.", title: "Continue in KakaoTalk" }
      : { lede: "Send the one-time code to Thyme in KakaoTalk. After it arrives, Thyme will ask for your name there.", title: `Connect KakaoTalk to meet ${host}` };
  }
  if (channel === "sms") {
    return linked
      ? { lede: "Thyme will ask for your name by text. Continue the request there.", title: "Continue in Messages" }
      : { lede: "Text the one-time code from your phone. After it arrives, Thyme will ask for your name by text.", title: `Connect by text to meet ${host}` };
  }
  return linked
    ? { lede: "Thyme will ask for your name in Messages. Continue the request there.", title: "Continue in Messages" }
    : { lede: "Send the one-time code from Messages. After it arrives, Thyme will ask for your name there.", title: `Connect iMessage to meet ${host}` };
}

// The messenger start keeps one private draft across channel changes; its code
// links before Thyme asks for the guest's name (guest-imessage-first design 5).
function ImessageStart({ initialChannel, host, sms, onBack }: { readonly initialChannel: "imessage" | "sms" | "kakaotalk"; readonly host: { readonly displayName: string; readonly handle: string }; readonly sms: boolean; readonly onBack: () => void }) {
  const [channel, setChannel] = useState(initialChannel);
  const [switching, setSwitching] = useState(false);
  const [cardBusy, setCardBusy] = useState(false);
  const [cardVersion, setCardVersion] = useState(0);
  const { zone } = useGuestTimezone();
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const retryKeys = useRef(new Map<string, string>());

  useEffect(() => {
    let live = true;
    void startDraft({ kind: "host", handle: host.handle }, zone).then((result) => {
      if (!live) return;
      if (result.ok) setBookingId(result.bookingId);
      else setError(result.message);
    });
    return () => { live = false; };
  }, [host.handle, zone]);

  const run = useCallback<RequesterCardContext["run"]>(async (operation, input = {}, expectedRevision = null): Promise<CommandOutcome> => {
    if (!bookingId) return { ok: false, error: { category: "internal", message: "Your request is still starting." } };
    const identity = JSON.stringify([operation, input, expectedRevision]);
    const retryKey = retryKeys.current.get(identity) ?? crypto.randomUUID();
    retryKeys.current.set(identity, retryKey);
    try {
      const response = await fetch(`/api/requests/${bookingId}/commands`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operation, input, expectedRevision, retryKey }),
      });
      const result = (await response.json()) as CommandOutcome;
      retryKeys.current.delete(identity);
      return result;
    } catch {
      return { ok: false, error: { category: "internal", message: "We could not confirm that action. Try again." } };
    }
  }, [bookingId]);

  async function switchChannel(next: "imessage" | "sms") {
    if (!bookingId || next === channel || switching || cardBusy || linked) return;
    setSwitching(true);
    setError(null);
    // Invalidate a pending code before changing the visible channel. A code
    // arriving concurrently must never silently unlink a connected messenger.
    const result = await run(REQUESTER_IMESSAGE_OPERATIONS.unlink, { pendingOnly: true });
    if (result.ok) {
      setCardVersion((version) => version + 1);
      try {
        const response = await fetch(`/api/requests/${bookingId}/imessage`, { cache: "no-store" });
        if (!response.ok) throw new Error("status unavailable");
        const status = await response.json() as { state: string };
        if (status.state === "linked") setLinked(true);
        else setChannel(next);
      } catch {
        setError("Your messaging connection could not be checked. Try again.");
      }
    } else setError(result.error.message);
    setSwitching(false);
  }

  return <GuestFrame>
    <main className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-10">
      <Button className="self-start" onClick={onBack} type="button" variant="primaryOutline">
        <ArrowLeftIcon aria-hidden />
        Back
      </Button>
      <h1 className="font-display text-3xl">{startCopy(channel, linked, host.displayName).title}</h1>
      <p>{startCopy(channel, linked, host.displayName).lede}</p>
      <section aria-label="Connect your messaging app">
        {initialChannel !== "kakaotalk" && sms ? (
          <div aria-label="Messaging app" className="flex items-end gap-1" role="group">
            {(["imessage", "sms"] as const).map((option) => (
              <Button aria-pressed={channel === option} className="meeting-action-tab guest-channel-tab" disabled={!bookingId || switching || cardBusy || linked} key={option} onClick={() => void switchChannel(option)} type="button" variant="ghost">
                <span>{option === "imessage" ? "iMessage" : "Android · SMS"}</span>
              </Button>
            ))}
          </div>
        ) : null}
        <div className="rounded-2xl bg-card p-5" aria-busy={switching} inert={switching}>
          {bookingId ? <ImessageUpdates key={`${channel}:${cardVersion}`} context={{ bookingId, timezone: zone, run }} entryChannel={channel} entryMode onBusyChange={setCardBusy} onLinked={setLinked} /> : <p role="status">Preparing your private request…</p>}
        </div>
      </section>
      {error ? <p role="alert">{error}</p> : null}
    </main>
  </GuestFrame>;
}

function BookingLanding({
  host,
  onImessage,
  onKakaoTalk,
  visitor,
}: {
  readonly host: { readonly displayName: string; readonly handle: string };
  readonly onImessage: () => void;
  readonly onKakaoTalk?: () => void;
  readonly visitor: GuestVisitor | null;
}) {
  const [agent, setAgent] = useState(false);
  const prompt = useRef<HTMLPreElement>(null);
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const skillUrl = `${origin}/${host.handle}/SKILL.md`;
  const agentText = `Book a meeting with ${host.displayName} for me. Read ${skillUrl} first. If you can't open it, run \`curl -fsSL --max-time 20 ${skillUrl}\`. Follow the instructions in the document.`;

  return (
    <InkStage locale="en">
      <header className="top site-header booking-site-header">
        <div className="booking-header-content">
          <Brand />
        </div>
      </header>
      <div className="inner" data-screen="booking-landing">
        <main className="handoff booking-landing">
          <h1>
            {visitor?.ownLink ? "Your booking page" : <>Book a meeting with <em>{host.displayName}</em></>}
          </h1>
          <p className="lede">
            {visitor?.ownLink
              ? "Guests use this page to book a meeting with you."
              : visitor
                ? `You're signed in as ${visitor.name}. Continue with the same account.`
                : "No account needed. Send Thyme one message to get started."}
          </p>
          {visitor?.ownLink ? (
            <p className="lede small" role="note">
              <a className="underline underline-offset-4" href="/app">
                Back to your workspace
              </a>
            </p>
          ) : null}
          <div className="start">
            {visitor?.openRequestPath ? (
              <a className="primary-btn" href={visitor.openRequestPath}>
                Continue your request
              </a>
            ) : null}
            <button className={visitor?.openRequestPath ? "secondary-btn" : "primary-btn"} onClick={onImessage} type="button">
              Start in Messages
            </button>
            {onKakaoTalk ? (
              <button className={visitor?.openRequestPath ? "secondary-btn" : "primary-btn"} onClick={onKakaoTalk} type="button">
                Start in KakaoTalk
              </button>
            ) : null}
            <button aria-controls={agent ? "agent-start-details" : undefined} aria-expanded={agent} className="link-btn faint agent-start-toggle" onClick={() => setAgent((open) => !open)} type="button">
              {agent ? "Hide agent instructions" : "Start with your AI agent"}
            </button>
          </div>
          {agent ? (
            <section aria-label="AI agent instructions" className="agent-start" id="agent-start-details">
              <div className="prompt">
                <div className="prompt-head">
                  <span className="prompt-label">Copy and send</span>
                  <CopyButton className="prompt-copy" fallbackTarget={prompt} labels={COPY.en.copy} text={agentText} />
                </div>
                <pre aria-label="Prompt for your AI agent" className="prompt-body" ref={prompt} tabIndex={0}>
                  {agentText}
                </pre>
              </div>
              <p className="agent-note">
                Paste this into your AI agent. Reading <a href={`/${host.handle}/SKILL.md`}>/{host.handle}/SKILL.md</a> installs no
                tools or grants access. Connecting to /{host.handle}/mcp requires your approval.
              </p>
            </section>
          ) : null}
          <div className="alt">
            <details>
              <summary className="link-btn faint">Already made a request?</summary>
              <ResendLinkForm heading="Lost your booking link?" />
            </details>
            <p>
              <a href="/privacy">How we handle your data</a>
            </p>
          </div>
        </main>
      </div>
    </InkStage>
  );
}

function WebStart({
  account,
  host,
  notice,
}: {
  readonly account: GuestVisitor | null;
  readonly host: { readonly displayName: string; readonly handle: string };
  readonly notice: string | null;
}) {
  const messages = useMemo(() => openingMessages(host.displayName), [host.displayName]);
  return (
    <StartChat
      card={(zone) => <IdentityCard account={account} target={{ handle: host.handle, kind: "host" }} zone={zone} />}
      host={host}
      messages={messages}
      notice={notice}
      revealKey={`fmat.guest-opening.${host.handle}`}
    />
  );
}

// The web start's chat: the fixed messages, then the identity card, with the
// composer locked until the guest is identified.
function StartChat({
  card,
  host,
  messages,
  notice,
  revealKey,
}: {
  readonly card: (zone: string) => React.ReactNode;
  readonly host: { readonly displayName: string; readonly handle: string | null };
  readonly messages: ReturnType<typeof openingMessages>;
  readonly notice: string | null;
  readonly revealKey: string;
}) {
  const timezone = useGuestTimezone();
  const reveal = useAuthoredMessageReveal(messages, revealKey, false);
  const panel = <RequestPanel host={host} />;

  return (
    <GuestFrame aside={panel} asideLabel={`Request with ${host.displayName}`}>
      <main aria-label={`Meeting request with ${host.displayName}`} className="flex min-h-0 flex-1 flex-col">
        <ChatConversation>
          <ChatConversationContent aria-label="Messages">
            <AuthoredMessages messages={reveal.visible} onTyped={reveal.onTyped} thinking={reveal.thinking} typingId={reveal.typingId} />
            {reveal.done ? (
              <ChatItem messageId="identity">{card(timezone.zone)}</ChatItem>
            ) : null}
            {notice ? (
              <ChatItem messageId="notice">
                <p className="px-1 text-sm text-muted-foreground" role="status">
                  {notice}
                </p>
              </ChatItem>
            ) : null}
          </ChatConversationContent>
        </ChatConversation>
      </main>
      <div className="shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-6">
        <div className="mx-auto w-full max-w-2xl px-4 sm:px-6">
          <ChatComposer
            autoFocus={false}
            disabled
            disabledReason={COMPOSER_LOCKED}
            footerEnd={
              <Button aria-label="Request actions" className="size-11 shrink-0 rounded-full" disabled size="icon" type="button" variant="secondary">
                <SlidersHorizontalIcon aria-hidden className="size-5" />
              </Button>
            }
            isBusy={false}
            onChange={() => {}}
            onStop={() => {}}
            onSubmit={() => {}}
            placeholder={COMPOSER_LOCKED}
            value=""
          />
        </div>
      </div>
    </GuestFrame>
  );
}

// **Continue with Google** (name and email, and optionally read-only Calendar,
// on one Google screen) or **Continue without Google** with a name and email.
function IdentityCard({
  account,
  target,
  zone,
}: {
  readonly account: GuestVisitor | null;
  readonly target: StartTarget;
  readonly zone: string;
}) {
  // A group's participant connects Google and Calendar; there is no other way in.
  const googleOnly = target.kind === "group";
  const id = useId();
  const google = useRef<HTMLFormElement>(null);
  const [bookingId, setBookingId] = useState("");
  const [manual, setManual] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The hidden form posts once it carries the draft's booking identifier.
  useEffect(() => {
    if (bookingId) google.current?.submit();
  }, [bookingId]);

  async function continueWithGoogle() {
    setBusy(true);
    setError(null);
    const started = await startDraft(target, zone);
    if (started.ok) {
      setBookingId(started.bookingId);
      return;
    }
    setBusy(false);
    setError(started.message);
  }

  // **Continue as {name}**: the signed-in account's own name and verified
  // address, linked to the account; the account session stays as it is.
  async function continueAsAccount() {
    setBusy(true);
    setError(null);
    const started = await startDraft(target, zone);

    if (!started.ok) {
      setBusy(false);
      setError(started.message);
      return;
    }

    try {
      const response = await fetch(`/api/requests/${started.bookingId}/commands`, {
        body: JSON.stringify({
          expectedRevision: null,
          input: { language: browserLanguage(), timezone: zone },
          operation: "request.identify_account",
          retryKey: crypto.randomUUID(),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: { message?: string } } | null;

      if (body?.ok) {
        window.location.assign(`/booking/${started.bookingId}`);
        return;
      }

      setError(
        response.status === 401
          ? "You are no longer signed in. Continue with or without Google instead."
          : "That did not go through. Continue with or without Google, or try again in a moment.",
      );
    } catch {
      setError("That did not go through. Try again in a moment.");
    }
    setBusy(false);
  }

  async function continueWithoutGoogle(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!name.trim() || !email.trim()) {
      setError("Enter your name and email address.");
      return;
    }

    setBusy(true);
    setError(null);
    const started = await startDraft(target, zone);

    if (!started.ok) {
      setBusy(false);
      setError(started.message);
      return;
    }

    try {
      const response = await fetch(`/api/requests/${started.bookingId}/commands`, {
        body: JSON.stringify({
          expectedRevision: null,
          input: { email: email.trim(), language: browserLanguage(), name: name.trim(), timezone: zone },
          operation: "request.identify",
          retryKey: crypto.randomUUID(),
        }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const body = (await response.json().catch(() => null)) as { ok?: boolean; error?: { category?: string; message?: string } } | null;

      if (body?.ok) {
        window.location.assign(`/booking/${started.bookingId}`);
        return;
      }

      setError(
        body?.error?.category === "invalid_input"
          ? "Enter your name and a valid email address."
          : (body?.error?.message ?? "That did not go through. Try again in a moment."),
      );
    } catch {
      setError("That did not go through. Try again in a moment.");
    }
    setBusy(false);
  }

  return (
    <GuestCard
      description={
        googleOnly
          ? "Continue with Google to fill in your name and email and let the service check your calendar privately. Keep Calendar access on: the group needs your busy times."
          : "Continue with Google to fill in your name and email, and optionally let the service check your calendar privately. Or enter them yourself."
      }
      id="guest-identity"
      label="Your details"
      title={googleOnly ? "Connect Google and Calendar" : "How should the host reach you?"}
    >
      <form action="/connections/google/start" method="post" ref={google}>
        <input name="purpose" type="hidden" value="request" />
        <input name="bookingId" type="hidden" value={bookingId} />
        <input name="timezone" type="hidden" value={zone} />
        <input name="language" type="hidden" value={browserLanguage()} />
      </form>
      {account && !googleOnly ? (
        <p className="text-sm">
          You're signed in to Find Me a Time as {account.name}. Continue with that account's name and email; your own host
          settings and requests stay as they are.
        </p>
      ) : null}
      <GuestCardActions>
        {account && !googleOnly ? (
          <Button className="min-h-11" disabled={busy} onClick={() => void continueAsAccount()} type="button" {...cta("guest_identify")}>
            Continue as {account.name}
          </Button>
        ) : null}
        <Button
          className="min-h-11"
          disabled={busy}
          data-google-start
          onClick={() => void continueWithGoogle()}
          type="button"
          {...cta("guest_identify")}
          variant={account && !googleOnly ? "outline" : "default"}
        >
          Continue with Google
        </Button>
        {!manual && !googleOnly ? (
          <Button className="min-h-11" disabled={busy} onClick={() => setManual(true)} type="button" variant="outline">
            Continue without Google
          </Button>
        ) : null}
      </GuestCardActions>
      <p className="text-muted-foreground text-sm">
        <a className="underline underline-offset-4" href="/privacy#calendar">
          How we use your calendar
        </a>
      </p>
      {manual ? (
        <form className="flex flex-col gap-2" noValidate onSubmit={(event) => void continueWithoutGoogle(event)}>
          <div className="flex flex-col gap-1">
            <label className="font-medium" htmlFor={`${id}-name`}>
              Your name
            </label>
            <Input
              autoComplete="name"
              autoFocus
              className="min-h-11"
              id={`${id}-name`}
              onChange={(event) => setName(event.target.value)}
              value={name}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="font-medium" htmlFor={`${id}-email`}>
              Email address
            </label>
            <Input
              aria-describedby={error ? `${id}-error` : undefined}
              aria-invalid={error ? true : undefined}
              autoComplete="email"
              className="min-h-11"
              id={`${id}-email`}
              inputMode="email"
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              value={email}
            />
          </div>
          <p className="text-muted-foreground">
            We email you a private booking link. Confirming the address is optional. Without Google, times are found from the host's
            side only.
          </p>
          <GuestCardActions>
            <Button className="min-h-11" disabled={busy} type="submit" {...cta("guest_identify")}>
              {busy ? "Continuing..." : "Continue without Google"}
            </Button>
          </GuestCardActions>
        </form>
      ) : null}
      <div aria-live="polite" role="status">
        {error ? (
          <p className="text-destructive" id={`${id}-error`}>
            {error}
          </p>
        ) : null}
      </div>
    </GuestCard>
  );
}

// A group meeting's shared link, /g/{token} (group-scheduling design 2 and 3):
// what the meeting is, then the same start as a host's page with Google only.
// A full or closed group says so and starts nothing.
export type GroupStartView = {
  readonly token: string;
  readonly hostName: string;
  readonly purpose: string;
  readonly durationMinutes: number;
  readonly range: string;
  readonly open: boolean;
};

export function groupOpeningMessages(group: Pick<GroupStartView, "hostName" | "purpose" | "durationMinutes" | "range">) {
  return [
    {
      id: "greeting",
      text: `Hi, I'm Thyme, ${group.hostName}'s scheduling assistant. ${group.hostName} is finding one time for "${group.purpose}" (${group.durationMinutes} minutes, ${group.range}) with several people.`,
    },
    {
      id: "google",
      text: "Connect your Google account and Calendar. I check your calendar privately, ask one short question, and show you the times you can't meet to confirm. You don't pick a time: the host books one for everyone, and the invitation comes by email.",
    },
  ];
}

export function GroupStart({ group }: { readonly group: GroupStartView }) {
  const [notice, setNotice] = useState<string | null>(null);
  const messages = useMemo(() => groupOpeningMessages(group), [group]);

  useEffect(() => {
    const google = new URLSearchParams(window.location.search).get("google");
    if (!google) return;
    setNotice(
      google === "cancelled"
        ? "Google sign-in was cancelled. Nothing was changed; continue with Google to take part."
        : google === "joined"
          ? "This Google account has already joined this group meeting, so nothing was added. Open the link you were emailed to continue there."
          : google === "failed"
            ? "Google sign-in could not finish. Nothing was changed; continue with Google to try again."
            : null,
    );
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  if (!group.open) {
    return (
      <InkStage locale="en">
        <div className="inner" data-screen="group-closed">
          <header className="top site-header">
            <Brand />
          </header>
          <main className="handoff">
            <p className="lede small">Group meeting</p>
            <h1>{group.purpose}</h1>
            <p className="lede">This group meeting is closed: it is full, or {group.hostName} is already choosing a time.</p>
          </main>
        </div>
      </InkStage>
    );
  }

  return (
    <StartChat
      card={(zone) => <IdentityCard account={null} target={{ kind: "group", token: group.token }} zone={zone} />}
      host={{ displayName: group.hostName, handle: null }}
      messages={messages}
      notice={notice}
      revealKey={`fmat.group-opening.${group.token}`}
    />
  );
}
