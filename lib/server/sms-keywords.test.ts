import { describe, expect, it } from "vitest";
import { namesReference } from "./channel-selection";
import { smsKeyword } from "./sms-keywords";

// sms-channel D9 and D14: keywords are the whole trimmed message in any case,
// and a decision's reference must appear whole in the host's text.
describe("smsKeyword", () => {
  it.each([
    ["STOP", "opt_out"],
    [" stopall ", "opt_out"],
    ["Unsubscribe", "opt_out"],
    ["cancel", "opt_out"],
    ["END", "opt_out"],
    ["quit", "opt_out"],
    ["unlink", "opt_out"],
    ["중지", "opt_out"],
    ["수신거부", "opt_out"],
    ["해지", "opt_out"],
    ["Stop.", "opt_out"],
    ["HELP", "help"],
    ["도움말", "help"],
    ["start", "start"],
  ])("reads %j as %s", (text, keyword) => {
    expect(smsKeyword(text)).toBe(keyword);
  });

  it("is not a keyword inside a longer message", () => {
    expect(smsKeyword("please stop the meeting")).toBeNull();
    expect(smsKeyword("cancel K7Q2MX")).toBeNull();
    expect(smsKeyword("help me book")).toBeNull();
    expect(smsKeyword(null)).toBeNull();
  });
});

describe("namesReference", () => {
  it("finds the reference alone or in words, in any case", () => {
    expect(namesReference("[SMS] approve K7Q2MX-3", "K7Q2MX-3")).toBe(true);
    expect(namesReference("[SMS] ok k7q2mx-3 works", "K7Q2MX-3")).toBe(true);
    expect(namesReference("[SMS] Looks right, confirm AB12CD34.", "AB12CD34")).toBe(true);
  });

  it("refuses another version, a longer reference or none", () => {
    expect(namesReference("[SMS] approve K7Q2MX-2", "K7Q2MX-3")).toBe(false);
    expect(namesReference("[SMS] approve K7Q2MX-31", "K7Q2MX-3")).toBe(false);
    expect(namesReference("[SMS] decline K7Q2MX-3", "K7Q2MX")).toBe(false);
    expect(namesReference("[SMS] yes, book it", "K7Q2MX-3")).toBe(false);
    expect(namesReference("[SMS] XK7Q2MX-3", "K7Q2MX-3")).toBe(false);
  });
});
