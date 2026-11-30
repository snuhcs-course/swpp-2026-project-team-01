import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SMS_CONSENT_TEXT, SMS_CONSENT_VERSION } from "./sms-consent";

describe("SMS consent version", () => {
  it("is the hash of the current text, so changing the text needs a new version", () => {
    expect(SMS_CONSENT_VERSION).toBe(createHash("sha256").update(SMS_CONSENT_TEXT, "utf8").digest("hex").slice(0, 12));
  });
});
