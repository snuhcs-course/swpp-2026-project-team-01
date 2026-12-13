"use client";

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
  const retryKey = useRef<string | null>(null);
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

  async function cancel() {
    if (!view) return false;
    setBusy(true);
    setError(null);
    retryKey.current ??= crypto.randomUUID();
    try {
      const response = await fetch(`${endpoint}/commands`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ operation: "booking.cancel", expectedRevision: view.revision, retryKey: retryKey.current, input: {} }),
      });
      const body = await response.json() as { request?: SentRequestDetails | null; result?: unknown; error?: { message: string } };
      if (!response.ok && !body.error) throw new Error("Cancellation could not be confirmed. Try again.");
      if (response.ok && (!body.request || !body.result)) throw new Error("Cancellation could not be confirmed. Try again.");
      retryKey.current = null;
      if (body.request) setView(body.request);
      if (!response.ok) { setError(body.error?.message ?? "Could not cancel this meeting."); return false; }
      onChanged();
      return true;
    } catch (cause) {
      // Preserve the retry identity when a committed cancellation loses its response.
      setError(cause instanceof Error ? cause.message : "Cancellation could not be confirmed. Try again.");
      return false;
    } finally { setBusy(false); }
  }

  return <div className="min-w-0 border-t border-border px-5 pb-5 sm:px-6" id={`request-panel-${requestId}`} role="region">
    {view ? <SentMeetingDetails busy={busy} error={error} onCancel={cancel} view={view} /> : !error ? <p className="pt-5 text-sm text-muted-foreground" role="status">Loading meeting details...</p> : null}
    {error && !view ? <p className="pt-3 text-sm text-destructive" role="alert">{error}</p> : null}
  </div>;
}

const CLOSED_LABELS: Readonly<Partial<Record<SentRequestDetails["state"], string>>> = {
  cancelled: "Cancelled", declined: "Declined", expired: "Expired", withdrawn: "Request withdrawn", booking: "Booking in progress",
};

export function SentMeetingDetails({ view, busy = false, error = null, onCancel }: { readonly view: SentRequestDetails; readonly busy?: boolean; readonly error?: string | null; readonly onCancel: () => Promise<boolean> }) {
  const [confirming, setConfirming] = useState(false);
  const receipt = view.booking?.receipt;
  const canCancel = view.canCancel && receipt && Date.parse(receipt.start) > Date.now();
  return <GuestCard id="sent-meeting" title={receipt && view.booking?.state === "confirmed" ? receipt.title?.trim() || "Meeting details" : CLOSED_LABELS[view.state] ?? "Request details"}>
    {receipt ? <Receipt receipt={receipt} showTitle={false} timeZone={Intl.DateTimeFormat().resolvedOptions().timeZone} /> : <p>No confirmed meeting details are available.</p>}
    {view.state === "cancelled" ? <p>This meeting was cancelled.</p> : null}
    {error && (!confirming || !canCancel) ? <p className="text-destructive" role="alert">{error}</p> : null}
    {canCancel ? <>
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
