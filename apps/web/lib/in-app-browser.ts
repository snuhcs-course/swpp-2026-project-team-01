// Google refuses sign-in inside an app's own browser ("disallowed_useragent"),
// and KakaoTalk opens every shared link in its own. So a tap that would start
// Google there first sends the page to the phone's own browser, through
// KakaoTalk's `kakaotalk://web/openExternal` scheme (the one
// https://github.com/anaclumos/eiab uses for KakaoTalk; that library has no
// license, so it is not a dependency). Other apps' browsers are left as they
// are.

// KakaoTalk's browser on a phone; its desktop app opens links in the system browser.
const KAKAOTALK = /(?:iphone|ipad|android).* kakaotalk/i;

export function isKakaoTalkBrowser(userAgent: string) {
  return KAKAOTALK.test(userAgent);
}

export function kakaoTalkEscapeUrl(url: string) {
  return `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`;
}

// What a click would do, read from the page: follow a link, submit a form, or
// press a button marked `data-google-start`.
export type Tap = { readonly link: string } | { readonly form: string } | { readonly marked: true };

// Where a tap that starts Google should open outside KakaoTalk, or null when
// it does not start Google. A link to `/auth/sign-in` opens itself. A form
// posting to `/connections/google/start`, or a button marked
// `data-google-start` (one that first prepares a draft, then posts that form),
// opens the page it is on, where the person taps it again: the draft and the
// form belong to the page in KakaoTalk's browser, not the other's.
export function googleStartTarget(tap: Tap, page: URL): string | null {
  if ("marked" in tap) return page.toString();
  const url = new URL("link" in tap ? tap.link : tap.form, page);
  if (url.origin !== page.origin) return null;
  if ("link" in tap) return url.pathname === "/auth/sign-in" ? url.toString() : null;
  return url.pathname === "/connections/google/start" ? page.toString() : null;
}
