import { describe, expect, it } from "vitest";
import { CHANNEL_REPLIES, SMS_SUPPORT_ADDRESS, SMS_TEXTS } from "./channel-texts";

// The fixed SMS texts name the brand, and HELP names the support address and how
// to stop (sms-channel D9); every SMS reply stays within one 480-character reply.
describe("SMS fixed texts", () => {
  it("names Find Me a Time in every keyword reply", () => {
    for (const text of [SMS_TEXTS.optOut, SMS_TEXTS.help, SMS_TEXTS.start, SMS_TEXTS.limitReached.en, SMS_TEXTS.limitReached.ko]) {
      expect(text.startsWith("Find Me a Time:")).toBe(true);
      expect(text.length).toBeLessThanOrEqual(480);
    }
  });

  it("gives the support address and STOP in HELP, and how to link again on opt-out and START", () => {
    expect(SMS_TEXTS.help).toContain(SMS_SUPPORT_ADDRESS);
    expect(SMS_TEXTS.help).toContain("STOP");
    expect(SMS_TEXTS.optOut).toContain("findmeatime.com");
    expect(SMS_TEXTS.start).toContain("findmeatime.com");
  });

  it("has SMS texts beside the other channels' fixed replies", () => {
    for (const language of ["en", "ko"] as const) {
      expect(CHANNEL_REPLIES[language].stop.sms).toContain("Find Me a Time");
      expect(CHANNEL_REPLIES[language].guestStop.sms).toContain("Find Me a Time");
      expect(CHANNEL_REPLIES[language].unlinked.sms).toContain("findmeatime.com/app");
    }
  });
});
