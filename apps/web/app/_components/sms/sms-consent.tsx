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
  label = "Get my code",
}: {
  readonly busy: boolean;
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
          {SMS_CONSENT_TEXT}{" "}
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
      <p className="text-sm text-muted-foreground">{SMS_PRIVACY_NOTE}</p>
      <div className="flex">
        <Button className="min-h-11" disabled={!ticked || busy} type="submit">
          {label}
        </Button>
      </div>
    </form>
  );
}
