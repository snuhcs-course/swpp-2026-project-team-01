"use client";

import { displayTime } from "@lib/contracts/timezone";
import type { SentRequestDetails } from "@lib/contracts/workspace-request";
import { useEffect, useRef, useState } from "react";
import { Receipt } from "@/app/_components/booking-receipt";
import { GuestCard, GuestCardActions } from "@/app/_components/guest/guest-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function SentRequestDetailsPanel({ requestId, onChanged }: { readonly requestId: string; readonly onChanged: () => void }) {
  const [view, setView] = useState<SentRequestDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const retryKeys = useRef(new Map<string, string>());
  const endpoint = `/api/host/workspace-requests/${requestId}`;

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("This meeting is unavailable right now. Reopen it to try again.");
        setView(await response.json() as SentRequestDetails);
      } catch (cause) {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load this meeting.");
      }
    })();
    return () => controller.abort();
  }, [endpoint]);

  useEffect(() => {
    if (!view || (view.state !== "booking" && !view.pendingChange)) return;
    const controller = new AbortController();
    const timer = window.setInterval(() => {
      void fetch(endpoint, { cache: "no-store", signal: controller.signal })
        .then(async response => {
          if (!response.ok) return;
          const next = await response.json() as SentRequestDetails;
          setView(current => current && current.revision > next.revision ? current : next);
        })
        .catch(() => undefined);
    }, 3000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [endpoint, view?.state, Boolean(view?.pendingChange)]);

  async function act(operation: "booking.cancel" | "request.agree" | "request.withdraw", input: { version?: number } = {}) {
    if (!view) return false;
    setBusy(true);
    setError(null);
    const actionKey = `${operation}:${input.version ?? ""}`;
    if (!retryKeys.current.has(actionKey)) retryKeys.current.set(actionKey, crypto.randomUUID());
    try {
      const response = await fetch(`${endpoint}/commands`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ operation, expectedRevision: view.revision, retryKey: retryKeys.current.get(actionKey), input }),
      });
      const body = await response.json() as { request?: SentRequestDetails | null; result?: unknown; error?: { message: string } };
      if (!response.ok && !body.error) throw new Error("Your action could not be confirmed. Try again.");
      if (response.ok && (!body.request || !body.result)) throw new Error("Your action could not be confirmed. Try again.");
      retryKeys.current.delete(actionKey);
      if (body.request) setView(body.request);
      if (!response.ok) { setError(body.error?.message ?? "Could not update this meeting."); return false; }
      if ((body.result as { originalBookingRetained?: boolean } | undefined)?.originalBookingRetained) {
        setError("The change is no longer available. Your original meeting stays booked.");
      }
      onChanged();
      return true;
    } catch (cause) {
      // Preserve retry identity when a committed decision loses its response.
      setError(cause instanceof Error ? cause.message : "Your action could not be confirmed. Try again.");
      return false;
    } finally { setBusy(false); }
  }

  return <div className="min-w-0 border-t border-border px-5 pb-5 sm:px-6" id={`request-panel-${requestId}`} role="region">
    {view ? <SentMeetingDetails busy={busy} error={error} onCancel={() => act("booking.cancel")} onAcceptChange={() => act("request.agree", { version: view.pendingChange!.version })} onDeclineChange={() => act("request.withdraw", { version: view.pendingChange!.version })} view={view} /> : !error ? <p className="pt-5 text-sm text-muted-foreground" role="status">Loading meeting details...</p> : null}
    {error && !view ? <p className="pt-3 text-sm text-destructive" role="alert">{error}</p> : null}
  </div>;
}

const CLOSED_LABELS: Readonly<Partial<Record<SentRequestDetails["state"], string>>> = {
  cancelled: "Cancelled", declined: "Declined", expired: "Expired", withdrawn: "Request withdrawn", booking: "Booking in progress",
};

export function SentMeetingDetails({ view, busy = false, error = null, onCancel, onAcceptChange, onDeclineChange }: { readonly onAcceptChange?: () => Promise<boolean>; readonly onDeclineChange?: () => Promise<boolean>; readonly view: SentRequestDetails; readonly busy?: boolean; readonly error?: string | null; readonly onCancel: () => Promise<boolean> }) {
  const [confirming, setConfirming] = useState(false);
  const receipt = view.booking?.receipt;
  const change = view.pendingChange;
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const canCancel = view.canCancel && receipt && Date.parse(receipt.start) > Date.now();
  return <GuestCard id="sent-meeting" title={receipt && view.booking?.state === "confirmed" ? receipt.title?.trim() || "Meeting details" : CLOSED_LABELS[view.state] ?? "Request details"}>
    {change ? <section aria-label="Proposed meeting changes" className="flex flex-col gap-3 rounded-xl border border-primary p-4">
      <h4 className="font-semibold">Accept the host’s changes?</h4>
      <p>Accepting updates the meeting. Declining keeps your current meeting.</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt>When</dt><dd>{displayTime(new Date(change.start), timeZone)} to {displayTime(new Date(change.end), timeZone)}</dd>
        <dt>Length</dt><dd>{change.durationMinutes} minutes</dd>
        <dt>Where</dt><dd>{change.mode === "online" ? "Online" : change.location}</dd>
        {change.linkPlan ? <><dt>Meeting link</dt><dd>{change.linkPlan.kind === "requester_link" ? change.linkPlan.url : "Google Meet"}</dd></> : null}
      </dl>
      <GuestCardActions>
        <Button disabled={busy} onClick={() => void onAcceptChange?.()} type="button">Accept changes</Button>
        <Button disabled={busy} onClick={() => void onDeclineChange?.()} type="button" variant="primaryOutline">Decline changes</Button>
      </GuestCardActions>
    </section> : null}
    {change && receipt ? <h4 className="mt-4 font-semibold">Current meeting</h4> : null}
    {receipt ? <Receipt receipt={receipt} showTitle={false} timeZone={Intl.DateTimeFormat().resolvedOptions().timeZone} /> : <p>No confirmed meeting details are available.</p>}
    {view.state === "booking" ? <p role="status">Updating your meeting. The current meeting stays booked until the update succeeds.</p> : null}
    {view.state === "cancelled" ? <p>This meeting was cancelled.</p> : null}
    {error && (!confirming || !canCancel || change) ? <p className="text-destructive" role="alert">{error}</p> : null}
    {canCancel && !change ? <>
      <GuestCardActions><Button disabled={busy} onClick={() => setConfirming(true)} type="button" variant="outline">Cancel meeting</Button></GuestCardActions>
      <Dialog onOpenChange={(open) => { if (!busy) setConfirming(open); }} open={confirming}>
        <DialogContent>
          <DialogHeader><DialogTitle>Cancel this booked meeting?</DialogTitle><DialogDescription>The meeting will be cancelled and the host will be notified. You can’t undo this.</DialogDescription></DialogHeader>
          {error ? <p className="text-destructive" role="alert">{error}</p> : null}
          <DialogFooter>
            <DialogClose asChild><Button disabled={busy} type="button" variant="outline">Keep meeting</Button></DialogClose>
            <Button disabled={busy} onClick={() => void onCancel().then((cancelled) => { if (cancelled) setConfirming(false); })} type="button" variant="destructive">{busy ? "Cancelling…" : "Cancel meeting"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </> : null}
  </GuestCard>;
}
