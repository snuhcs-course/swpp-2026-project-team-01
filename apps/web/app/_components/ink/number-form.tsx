"use client";

import Link from "next/link";
import { type ChangeEvent, type FormEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { CtaName } from "@lib/contracts/analytics-events";
import { cta as ctaMark } from "@/lib/analytics";
import { cn } from "@/lib/utils";
import { COUNTRY_CODES, type CountryCode, nationalDigits, PLACEHOLDER, reformat, validLocal } from "./phone";

// The number field asked before an iMessage link code (imessage-number-registration D1, D3): Photon's shared
// lines take messages only from numbers registered first, so each start asks for the number, the server
// registers it, and the existing link message follows. The form is the landing redesign's phone field
// (feat/web-language-switch d3ca3be8, components/thyme/phone-step.tsx): the country code on its own, hyphens
// added while typing, sent as E.164. `look` picks the ink screens' classes or the conversation cards' (PR #23's
// phone-step.tsx, fd429eeb).
//
// Under the field sits the SMS consent the Photon 10DLC campaign review asks for (#488): its own checkbox,
// unchecked at first and never required, so a number is taken whether it is ticked or not, and bundled with
// no other consent. Nothing is sent by SMS yet (#489 brings the channel back), so the choice is handed to
// onSubmit but not stored; the SMS change records it before the first text and asks again for numbers
// linked before then (the privacy notice says so). The submit button follows the checkbox, as in Photon's
// example form, so nobody reaches Next before the choice.

export type NumberCopy = {
  readonly label: string;
  readonly country: string;
  readonly help: string;
  readonly errorKr: string;
  readonly errorOther: string;
  readonly errorServer: string;
  readonly submit: string;
  // The SMS consent beside the checkbox, followed by links to the privacy policy and the terms.
  readonly smsConsent: string;
  readonly privacyLink: string;
  readonly termsLink: string;
  readonly and: string;
};

export type NumberConsent = { readonly sms: boolean };

// Resolves to null once the number was taken, or to why it was not.
export type SubmitNumber = (e164: string, consent: NumberConsent) => Promise<"invalid" | "other" | null>;

const CARD_FIELD =
  "min-h-11 rounded-md border border-input bg-card px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50";

export function NumberForm({
  alignActionsEnd = false,
  cta,
  id: prefix,
  look,
  onCancel,
  onSubmit,
  t,
}: {
  readonly alignActionsEnd?: boolean;
  // The funnel step its submit button records (apps/web/lib/analytics.ts).
  readonly cta?: CtaName;
  // Prefixes the field IDs; a per-instance suffix keeps two forms with the same
  // prefix (the Connected apps card and a card on the page) from sharing one.
  readonly id: string;
  readonly look: "ink" | "card";
  readonly onCancel?: () => void;
  readonly onSubmit: SubmitNumber;
  readonly t: NumberCopy;
}) {
  const id = `${prefix}-${useId().replaceAll(":", "")}`;
  const input = useRef<HTMLInputElement>(null);
  const [cc, setCc] = useState<CountryCode>("+82");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [sms, setSms] = useState(false);
  // Which message to show, kept as a kind so it follows a language change.
  const [error, setError] = useState<"" | "errorKr" | "errorOther" | "errorServer">("");
  const caret = useRef<number | null>(null);
  const ink = look === "ink";

  // Put the caret back after React writes the reformatted value.
  useLayoutEffect(() => {
    if (caret.current !== null && document.activeElement === input.current) input.current!.setSelectionRange(caret.current, caret.current);
    caret.current = null;
  }, [value]);

  function onInput(event: ChangeEvent<HTMLInputElement>) {
    const next = reformat(cc, event.target.value, event.target.selectionStart ?? event.target.value.length);
    caret.current = next.caret;
    setValue(next.value);
    setError("");
  }

  function onCountry(event: ChangeEvent<HTMLSelectElement>) {
    const code = event.target.value as CountryCode;
    setCc(code);
    setValue(reformat(code, value, value.length).value);
    setError("");
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const digits = nationalDigits(cc, value);
    const wrong = cc === "+82" ? "errorKr" : "errorOther";
    if (!validLocal(cc, digits)) {
      setError(wrong);
      input.current?.focus();
      return;
    }
    setBusy(true);
    const refused = await onSubmit(`${cc}${digits}`, { sms });
    setBusy(false);
    if (!refused) return;
    setError(refused === "invalid" ? wrong : "errorServer");
    input.current?.focus();
  }

  const select = (
    <select autoComplete="tel-country-code" className={ink ? undefined : CARD_FIELD} id={`${id}-cc`} onChange={onCountry} value={cc}>
      {COUNTRY_CODES.map((c) => (
        <option key={c.code} value={c.code}>
          {c.label}
        </option>
      ))}
    </select>
  );
  const field = (
    <input
      aria-describedby={`${id}-help`}
      aria-invalid={error ? "true" : "false"}
      autoComplete="tel-national"
      className={ink ? undefined : cn(CARD_FIELD, "min-w-40 flex-1 aria-invalid:border-destructive")}
      id={`${id}-input`}
      inputMode="tel"
      onChange={onInput}
      placeholder={PLACEHOLDER[cc] ?? ""}
      ref={input}
      type="tel"
      value={value}
    />
  );
  const button = (
    <button
      aria-disabled={busy}
      className={
        ink
          ? "primary-btn"
          : cn(
              "inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground hover:bg-primary-hover aria-disabled:opacity-50",
              onCancel || alignActionsEnd ? "w-auto" : "w-full sm:w-auto",
            )
      }
      type="submit"
      {...(cta ? ctaMark(cta) : {})}
    >
      {t.submit}
    </button>
  );

  return (
    <form className={ink ? "phone-form" : "flex flex-col gap-2"} noValidate onSubmit={submit}>
      <label className={ink ? undefined : "text-sm font-medium"} htmlFor={`${id}-input`}>
        {t.label}
      </label>
      <div className={ink ? "field-row" : "flex flex-wrap gap-2"}>
        {ink ? (
          <div className="phone-field">
            <label className="sr-only" htmlFor={`${id}-cc`}>
              {t.country}
            </label>
            {select}
            {field}
          </div>
        ) : (
          <>
            <label className="sr-only" htmlFor={`${id}-cc`}>
              {t.country}
            </label>
            {select}
            {field}
          </>
        )}
      </div>
      <p
        className={ink ? (error ? "field-help error" : "field-help") : error ? "text-sm text-destructive" : "text-sm text-muted-foreground"}
        id={`${id}-help`}
        role={error ? "alert" : "status"}
      >
        {error ? t[error] : t.help}
      </p>
      <label className={ink ? "sms-consent" : "flex items-start gap-2 text-sm text-muted-foreground"} htmlFor={`${id}-sms`}>
        <input
          checked={sms}
          className={ink ? undefined : "mt-0.5 size-4 shrink-0 accent-primary"}
          id={`${id}-sms`}
          name="sms-consent"
          onChange={(event) => setSms(event.target.checked)}
          type="checkbox"
        />
        <span>
          {t.smsConsent}{" "}
          <Link className="underline underline-offset-2" href="/privacy-policy" rel="noreferrer" target="_blank">
            {t.privacyLink}
          </Link>{" "}
          {t.and}{" "}
          <Link className="underline underline-offset-2" href="/terms-of-service" rel="noreferrer" target="_blank">
            {t.termsLink}
          </Link>
          .
        </span>
      </label>
      {/* After the consent, so a keyboard or screen-reader user meets the checkbox before submitting. */}
      <div className={onCancel || alignActionsEnd ? "flex items-center justify-end gap-2" : ink ? "field-row" : "flex"}>
        {onCancel ? (
          <Button className="min-h-11" disabled={busy} onClick={onCancel} type="button" variant="primaryOutline">
            Cancel
          </Button>
        ) : null}
        {button}
      </div>
    </form>
  );
}
