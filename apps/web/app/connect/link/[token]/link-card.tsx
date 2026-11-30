"use client";
import { useEffect, useState } from "react";
import { deepLinkFor } from "@lib/contracts/imessage";
import type { ConnectLinkView } from "@lib/server/connect-link-routes";
import { PendingCode, useMessagesPlatform } from "@/app/_components/imessage/imessage-card";
import { Button } from "@/components/ui/button";
import { SmsConsent } from "@/app/_components/sms/sms-consent";

const CLOSED = "This link is no longer open. Ask your agent to start again.";
// The code links as soon as its message arrives (link-on-code D1): the page polls the open code and moves to
// Linked by itself. Nothing is confirmed here; the code's own card says what WhatsApp and Telegram send, and
// Not my number lives in /app or on the booking page (link-on-code D2).
export function LinkCard({ initial, token }: { readonly initial: ConnectLinkView; readonly token: string }) {
  const [view, setView] = useState<ConnectLinkView>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const platform = useMessagesPlatform();
  // The code's expiry is shown in the browser's own locale and time zone, which
  // the server cannot know, so the pending code renders only after mounting.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (view.state !== "open") return;
    // An SMS link waits for its box first; it polls once the code is shown.
    const controller = new AbortController();
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`/connect/link/${token}/status`, { cache: "no-store", signal: controller.signal });
        if (response.ok) {
          const next: ConnectLinkView = await response.json();
          setView(current => current.state === "open" ? next : current);
        }
        else setError("Status could not be loaded. Try again.");
      } catch {
        if (!controller.signal.aborted) setError("Status could not be loaded. Try again.");
      }
    }, 3000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [token, view.state]);
  // Get my code on an SMS link (guest-sms-channel): the attempt is created only now.
  async function start(consentVersion: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/connect/link/${token}/confirm`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "start", consentVersion, retryKey: crypto.randomUUID() }) });
      const result = await response.json();
      if (response.ok) setView(result as ConnectLinkView);
      else setError(result.error ?? "Could not get a code. Try again.");
    } catch { setError("The answer was lost. Reload to check the link."); }
    finally { setBusy(false); }
  }
  async function act(action: "cancel") {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/connect/link/${token}/confirm`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, retryKey: crypto.randomUUID() }) });
      const result = await response.json();
      if (response.ok) setView({ state: result.state });
      else setError(result.error ?? "Could not finish. Try again.");
    } catch { setError("The answer was lost. Reload to check the link."); }
    finally { setBusy(false); }
  }
  if (view.state === "closed") return <p role="status">{CLOSED}</p>;
  if (view.state === "linked") return <p role="status">Linked. You can go back to your agent.</p>;
  if (view.state === "sign_in") return <><h1>Sign in to link your chat</h1><Button asChild><a href={`/auth/sign-in?return=link&token=${encodeURIComponent(token)}`}>Sign in with Google</a></Button></>;
  const notice = error ? <p role="alert">{error}</p> : null;
  if (view.state === "consent") {
    return (
      <>
        <h1>Get updates by text</h1>
        <SmsConsent busy={busy} onStart={(version) => void start(version)} />
        {notice}
      </>
    );
  }
  if (!mounted) return <p role="status">Loading the link…</p>;
  // The /app card leaves this out; this page offers it on a Mac, as the requester card does (host-imessage-channel D17).
  const macLink = view.status.channel === "imessage" && platform === "mac" ? deepLinkFor("mac", view.status.lineNumber, view.status.message) : null;
  return (
    <>
      <PendingCode busy={busy} notice={notice} onCancel={() => void act("cancel")} platform={platform} status={{ ...view.status, channels: { imessage: null, whatsapp: null, telegram: null } }} switchers={null} />
      {macLink ? <Button asChild variant="outline"><a href={macLink}>Open Messages on this Mac</a></Button> : null}
    </>
  );
}
