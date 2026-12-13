"use client";
import Link from "next/link";
import { useId, useState } from "react";
import { SMS_CONSENT_TEXT, SMS_CONSENT_VERSION, SMS_PRIVACY_NOTE } from "@lib/contracts/sms-consent";
import { Button } from "@/components/ui/button";

// The SMS consent gate every SMS card shows before any code (sms-channel
// design 5, D6, D11): the checkbox unticked, the consent text with the privacy
// and terms links, the sentence that SMS is not end-to-end encrypted and that
// rates may apply, and Get my code, disabled until the box is ticked. The
// caller creates the attempt with the version it is given.
export function SmsConsent({
  busy,
  onStart,
  onCancel,
  label = "Get my code",
  compact = false,
}: {
  readonly busy: boolean;
  readonly compact?: boolean;
  readonly onCancel?: () => void;
  readonly onStart: (consentVersion: string) => void;
  readonly label?: string;
}) {
  const id = useId();
  const [ticked, setTicked] = useState(false);
  return (
    <form
      className="grid gap-3"
      data-sms-consent
      onSubmit={(event) => {
        event.preventDefault();
        if (ticked) onStart(SMS_CONSENT_VERSION);
      }}
    >
      <label className="flex items-start gap-2 text-sm text-muted-foreground" htmlFor={`${id}-sms`}>
        <input
          checked={ticked}
          className="mt-0.5 size-4 shrink-0 accent-primary"
          id={`${id}-sms`}
          name="sms-consent"
          onChange={(event) => setTicked(event.target.checked)}
          type="checkbox"
        />
        <span>
          {compact ? "I agree to SMS meeting updates and replies from Find Me a Time." : SMS_CONSENT_TEXT}{" "}
          <Link className="underline underline-offset-2" href="/privacy-policy" rel="noreferrer" target="_blank">
            Privacy Policy
          </Link>{" "}
          and{" "}
          <Link className="underline underline-offset-2" href="/terms-of-service" rel="noreferrer" target="_blank">
            Terms
          </Link>
          .
        </span>
      </label>
      {compact ? (
        <>
          <p className="text-sm text-muted-foreground">Reply STOP to opt out. {SMS_PRIVACY_NOTE}</p>
          <details className="text-sm text-muted-foreground">
            <summary className="flex min-h-11 cursor-pointer items-center font-medium text-primary underline underline-offset-4">SMS consent details</summary>
            <p className="pb-2">{SMS_CONSENT_TEXT}</p>
          </details>
        </>
      ) : <p className="text-sm text-muted-foreground">{SMS_PRIVACY_NOTE}</p>}
      <div className={compact ? "flex items-center justify-end gap-2" : "flex"}>
        {onCancel ? (
          <Button disabled={busy} onClick={onCancel} type="button" variant="primaryOutline">
            Cancel
          </Button>
        ) : null}
        <Button className="min-h-11" disabled={!ticked || busy} type="submit">
          {label}
        </Button>
      </div>
    </form>
  );
}
