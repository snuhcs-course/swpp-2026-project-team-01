"use client";

import { CLAIMED_IDENTITY_REMOVE_OPERATION, type ClaimedIdentityStatus, type ClaimedKakaotalkIdentity } from "@lib/contracts/imessage";
import { useEffect, useId, useState } from "react";
import { sendCommand } from "@/app/_components/imessage/imessage-card";
import { Button } from "@/components/ui/button";

// The KakaoTalk member a claim tied to the host's account (group-chat-scheduling
// task 2.6, design 3a), in Connected apps beside the messaging app. It shows
// only while the account holds a claimed identity: when the claim recorded it,
// and the member's name only while the claimed start still waits (the server
// sends none otherwise). One action, Remove, behind an inline confirmation as
// Unlink and Revoke are, which says what removing does and does not do. The
// open confirmation keeps one retry key, so pressing Remove again after a lost
// or failed answer repeats nothing.

export const CLAIMED_IDENTITY_COPY = {
  removed: "Removed. Their next call in a KakaoTalk group posts a new claim link.",
  failed: "This could not be removed. Try again.",
} as const;

const recordedOn = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

export function ClaimedIdentityRow({
  busy,
  confirming,
  failed,
  identity,
  onAsk,
  onKeep,
  onRemove,
}: {
  readonly busy: boolean;
  readonly confirming: boolean;
  readonly failed: boolean;
  readonly identity: ClaimedKakaotalkIdentity | null;
  readonly onAsk: () => void;
  readonly onKeep: () => void;
  readonly onRemove: () => void;
}) {
  const headingId = useId();
  if (!identity) return null;
  const who = identity.memberName ?? "this member";
  return (
    <div aria-labelledby={headingId} className="rounded-xl bg-card p-3" data-claimed-identity role="group">
      <p className="font-medium" id={headingId}>
        {identity.memberName ? `${identity.memberName} on KakaoTalk` : "A KakaoTalk member"}
      </p>
      <p className="text-muted-foreground text-sm">
        Can open group meetings on your account by calling Thyme in a KakaoTalk group. Added {recordedOn(identity.recordedAt)}, when they
        confirmed in their KakaoTalk group that the meeting you claimed for them was theirs.
      </p>
      {failed ? (
        <p className="text-destructive text-sm" role="alert">
          {CLAIMED_IDENTITY_COPY.failed}
        </p>
      ) : null}
      {confirming ? (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-sm">
            Remove {who}? Their next call in a KakaoTalk group posts a new claim link instead of opening a meeting on your account. Meetings already
            started stay as they are.
          </span>
          <Button className="min-h-11" disabled={busy} onClick={onRemove} type="button" variant="destructive">
            {busy ? "Removing..." : "Remove"}
          </Button>
          <Button className="min-h-11" disabled={busy} onClick={onKeep} type="button" variant="outline">
            Keep it
          </Button>
        </div>
      ) : (
        <Button className="mt-2 min-h-11" onClick={onAsk} type="button" variant="outline">
          Remove {who}
        </Button>
      )}
    </div>
  );
}

async function readClaimedIdentity(): Promise<ClaimedKakaotalkIdentity | null> {
  const response = await fetch("/api/host/imessage/claimed-identity", { cache: "no-store" }).catch(() => null);
  return response?.ok ? ((await response.json()) as ClaimedIdentityStatus).claimed : null;
}

// Reads the claimed identity each time Connected apps opens.
export function ClaimedIdentity({ open }: { readonly open: boolean }) {
  const [identity, setIdentity] = useState<ClaimedKakaotalkIdentity | null>(null);
  // The open confirmation's retry key.
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [removed, setRemoved] = useState(false);

  useEffect(() => {
    setConfirmKey(null);
    setFailed(false);
    setRemoved(false);
    if (!open) {
      setIdentity(null);
      return;
    }
    let active = true;
    void readClaimedIdentity().then((next) => {
      if (active) setIdentity(next);
    });
    return () => {
      active = false;
    };
  }, [open]);

  async function remove(retryKey: string) {
    setBusy(true);
    setFailed(false);
    const outcome = await sendCommand({ input: {}, operation: CLAIMED_IDENTITY_REMOVE_OPERATION, retryKey });
    setBusy(false);
    if (outcome.lost || outcome.error) {
      setFailed(true);
      return;
    }
    setConfirmKey(null);
    setIdentity(null);
    setRemoved(true);
  }

  if (removed) {
    return (
      <p className="text-sm" role="status">
        {CLAIMED_IDENTITY_COPY.removed}
      </p>
    );
  }
  return (
    <ClaimedIdentityRow
      busy={busy}
      confirming={confirmKey !== null}
      failed={failed}
      identity={identity}
      onAsk={() => setConfirmKey(crypto.randomUUID())}
      onKeep={() => {
        setConfirmKey(null);
        setFailed(false);
      }}
      onRemove={() => {
        if (confirmKey) void remove(confirmKey);
      }}
    />
  );
}
