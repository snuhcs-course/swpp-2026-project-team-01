import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SMS_CONSENT_TEXT, SMS_PRIVACY_NOTE } from "@lib/contracts/sms-consent";
import { SmsConsent } from "./sms-consent";

// The SMS consent gate (sms-channel design 5, D6, D11): one unticked, optional
// checkbox with the consent text and the policy links, the encryption and rates
// sentence, and Get my code, disabled until the box is ticked. No code shows here.

describe("SmsConsent", () => {
  const markup = renderToStaticMarkup(<SmsConsent busy={false} onStart={() => undefined} />);

  it("shows one unticked checkbox whose label holds the consent and the policy links", () => {
    const boxes = markup.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).not.toMatch(/\schecked/);
    expect(boxes[0]).not.toMatch(/\srequired/);
    const id = boxes[0]!.match(/id="([^"]+)"/)![1];
    const label = markup.match(new RegExp(`<label[^>]*for="${id}"[^>]*>([\\s\\S]*?)</label>`))![1]!;
    expect(label.replace(/<[^>]+>/g, "")).toBe(`${SMS_CONSENT_TEXT} Privacy Policy and Terms.`);
    expect(label).toMatch(/href="\/privacy-policy"/);
    expect(label).toMatch(/href="\/terms-of-service"/);
  });

  it("says SMS is not end-to-end encrypted and keeps Get my code disabled, with no code", () => {
    expect(markup.replaceAll("&#x27;", "'")).toContain(SMS_PRIVACY_NOTE);
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Get my code<\/button>/);
    expect(markup).not.toMatch(/FMAT-/);
  });
});
