import { describe, expect, it } from "vitest";
import { asksGoogleStart, googleStartTarget, isKakaoTalkBrowser, kakaoTalkEscapeUrl, withGoogleStart, withoutGoogleStart } from "./in-app-browser";

const PAGE = new URL("https://findmeatime.com/g/abc?x=1");
const IPHONE_KAKAOTALK =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.9.0";
const ANDROID_KAKAOTALK =
  "Mozilla/5.0 (Linux; Android 14; SM-S918N Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 KAKAOTALK/10.9.0 (INAPP)";
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const MAC_KAKAOTALK = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) KAKAOTALK";

describe("isKakaoTalkBrowser", () => {
  it("knows KakaoTalk's browser on a phone and nothing else", () => {
    expect(isKakaoTalkBrowser(IPHONE_KAKAOTALK)).toBe(true);
    expect(isKakaoTalkBrowser(ANDROID_KAKAOTALK)).toBe(true);
    expect(isKakaoTalkBrowser(IPHONE_SAFARI)).toBe(false);
    expect(isKakaoTalkBrowser(MAC_KAKAOTALK)).toBe(false);
  });
});

describe("kakaoTalkEscapeUrl", () => {
  it("hands the whole address to KakaoTalk's openExternal", () => {
    expect(kakaoTalkEscapeUrl(PAGE.toString())).toBe("kakaotalk://web/openExternal?url=https%3A%2F%2Ffindmeatime.com%2Fg%2Fabc%3Fx%3D1");
  });
});

describe("googleStartTarget", () => {
  it("keeps the setup review return when moving sign-in to the external browser", () => {
    const target = googleStartTarget({ link: "/auth/sign-in?return=setup-review" }, new URL("https://findmeatime.com/app?view=setup-review"));
    expect(target).toBe("https://findmeatime.com/auth/sign-in?return=setup-review");
    expect(new URL(kakaoTalkEscapeUrl(target!)).searchParams.get("url")).toBe(target);
  });
  it("opens a sign-in link itself", () => {
    expect(googleStartTarget({ link: "/auth/sign-in?return=claim&token=t" }, PAGE)).toBe("https://findmeatime.com/auth/sign-in?return=claim&token=t");
  });

  it("opens the page for a Google form or a marked button that names no page", () => {
    expect(googleStartTarget({ form: "/connections/google/start" }, PAGE)).toBe(PAGE.toString());
    expect(googleStartTarget({ marked: "" }, PAGE)).toBe(PAGE.toString());
    // React writes a bare data-google-start as "true".
    expect(googleStartTarget({ marked: "true" }, PAGE)).toBe(PAGE.toString());
  });

  it("opens the page a marked button names, on this site only", () => {
    expect(googleStartTarget({ marked: "/g/abc?start=google" }, PAGE)).toBe("https://findmeatime.com/g/abc?start=google");
    expect(googleStartTarget({ marked: "//example.com/g/abc" }, PAGE)).toBe(PAGE.toString());
  });

  it("leaves every other tap alone", () => {
    expect(googleStartTarget({ link: "/privacy" }, PAGE)).toBeNull();
    expect(googleStartTarget({ link: "https://example.com/auth/sign-in" }, PAGE)).toBeNull();
    expect(googleStartTarget({ form: "/api/other" }, PAGE)).toBeNull();
  });
});

describe("GOOGLE_START", () => {
  it("adds, reads and removes the start in an address", () => {
    expect(withGoogleStart("/g/abc")).toBe("/g/abc?start=google");
    expect(withGoogleStart("/g/abc?x=1")).toBe("/g/abc?x=1&start=google");
    expect(asksGoogleStart("?start=google")).toBe(true);
    expect(asksGoogleStart("?start=other")).toBe(false);
    expect(asksGoogleStart("")).toBe(false);
    expect(withoutGoogleStart("https://findmeatime.com/g/abc?x=1&start=google")).toBe("/g/abc?x=1");
    expect(withoutGoogleStart("https://findmeatime.com/g/abc?start=google")).toBe("/g/abc");
  });
});
