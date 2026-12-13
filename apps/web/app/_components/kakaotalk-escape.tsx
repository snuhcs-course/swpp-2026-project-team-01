"use client";

import { useEffect } from "react";
import { googleStartTarget, isKakaoTalkBrowser, kakaoTalkEscapeUrl, type Tap } from "@/lib/in-app-browser";

// In KakaoTalk's browser, a tap that would start Google sign-in or Calendar
// consent opens the page in the phone's own browser instead (see
// lib/in-app-browser). The listener runs in the capture phase on the window,
// before React's own listeners on the document, so the draft a button would
// prepare is not made in a browser Google refuses.
export function KakaoTalkEscape() {
  useEffect(() => {
    if (!isKakaoTalkBrowser(navigator.userAgent)) return;
    function onClick(event: MouseEvent) {
      if (!(event.target instanceof Element)) return;
      const tap = tapOf(event.target);
      const target = tap && googleStartTarget(tap, new URL(window.location.href));
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      window.location.href = kakaoTalkEscapeUrl(target);
    }
    window.addEventListener("click", onClick, true);
    return () => window.removeEventListener("click", onClick, true);
  }, []);
  return null;
}

// The link, Google-starting button or submit button a click landed in.
function tapOf(element: Element): Tap | null {
  const link = element.closest("a[href]");
  if (link) return { link: link.getAttribute("href") ?? "" };
  const button = element.closest("button");
  if (!button) return null;
  const marked = button.closest("[data-google-start]");
  if (marked) return { marked: marked.getAttribute("data-google-start") ?? "" };
  return button.type === "submit" && button.form ? { form: button.form.getAttribute("action") ?? "" } : null;
}
