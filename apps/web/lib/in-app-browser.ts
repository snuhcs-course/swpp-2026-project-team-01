// Google refuses sign-in inside an app's own browser ("disallowed_useragent"),
// and KakaoTalk opens every shared link in its own. So a tap that would start
// Google there first sends the page to the phone's own browser, through
// KakaoTalk's `kakaotalk://web/openExternal` scheme (the one
// https://github.com/anaclumos/eiab uses for KakaoTalk; that library has no
// license, so it is not a dependency). Other apps' browsers are left as they
// are.
//
// A button may name where the tap continues in the phone's own browser
// (`data-google-start="<path>"`). The room meeting's Google button names its
// own link with `?start=google` (GOOGLE_START), and that page starts Google as
// soon as it opens there, so the member lands on Google's sign-in without a
// second tap (2026-12-13).

// KakaoTalk's browser on a phone; its desktop app opens links in the system browser.
const KAKAOTALK = /(?:iphone|ipad|android).* kakaotalk/i;

export function isKakaoTalkBrowser(userAgent: string) {
  return KAKAOTALK.test(userAgent);
}

// The query a page reads to start Google as soon as it opens.
export const GOOGLE_START = { name: "start", value: "google" } as const;

// A path with GOOGLE_START added.
export function withGoogleStart(path: string) {
  const url = new URL(path, "https://placeholder.invalid");
  url.searchParams.set(GOOGLE_START.name, GOOGLE_START.value);
  return `${url.pathname}${url.search}${url.hash}`;
}

// Whether a page's address asks it to start Google at once.
export function asksGoogleStart(search: string) {
  return new URLSearchParams(search).get(GOOGLE_START.name) === GOOGLE_START.value;
}

// The address without GOOGLE_START, so a reload or Back does not start Google again.
export function withoutGoogleStart(href: string) {
  const url = new URL(href);
  url.searchParams.delete(GOOGLE_START.name);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function kakaoTalkEscapeUrl(url: string) {
  return `kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`;
}

// What a click would do, read from the page: follow a link, submit a form, or
// press a button marked `data-google-start`, with the path it names, if any.
export type Tap = { readonly link: string } | { readonly form: string } | { readonly marked: string };

// Where a tap that starts Google should open outside KakaoTalk, or null when
// it does not start Google. A link to `/auth/sign-in` opens itself. A button
// marked `data-google-start` (one that first prepares a draft, then posts that
// form) opens the same-origin path it names (one starting with `/`), or else the page it is on. A form
// posting to `/connections/google/start` opens the page it is on. Where the
// page is opened as it is, the person taps it again there: the draft and the
// form belong to the page in KakaoTalk's browser, not the other's.
export function googleStartTarget(tap: Tap, page: URL): string | null {
  if ("marked" in tap) {
    // React writes a bare `data-google-start` as "true": only a path names a page.
    if (!tap.marked.startsWith("/")) return page.toString();
    const named = new URL(tap.marked, page);
    return named.origin === page.origin ? named.toString() : page.toString();
  }
  const url = new URL("link" in tap ? tap.link : tap.form, page);
  if (url.origin !== page.origin) return null;
  if ("link" in tap) return url.pathname === "/auth/sign-in" ? url.toString() : null;
  return url.pathname === "/connections/google/start" ? page.toString() : null;
}
