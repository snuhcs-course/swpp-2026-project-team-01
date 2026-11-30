import type { ClaimView } from "@lib/server/kakaotalk-room-meetings";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ClaimBody } from "./claim-body";

// The claim page's body (group-chat-scheduling design 3a): before either way of claiming it says what a claim
// gives the caller over the claiming account, and it shows names and the purpose cleaned as the room posts do.
const terms = { durationMinutes: 120, purpose: "스터디 모임", rangeEnd: "2026-12-11", rangeStart: "2026-12-07" };
const open = (viewer: "signed_out" | "can_claim" | "cannot_claim", callerName: string | null = "김민수"): ClaimView => ({ callerName, state: "open", terms, viewer });
const STANDING = "주최해도 이 모임 하나만 이 계정으로 열려요. 김민수님이 방에서 ‘Thyme 맞아’를 보내 확인하면, 그다음부터 김민수님이 카카오톡 방에서 Thyme을 부를 때마다 이 계정으로 모임이 열려요.";

describe("ClaimBody", () => {
  it("tells a signed-out person what a claim gives the caller before Continue with Google", () => {
    const html = renderToStaticMarkup(<ClaimBody token="t" view={open("signed_out")} />);
    expect(html).toContain(STANDING);
    expect(html.indexOf(STANDING)).toBeLessThan(html.indexOf("구글로 계속하기"));
    expect(html).toContain('href="/auth/sign-in?return=claim&amp;token=t"');
  });

  it("tells a signed-in person the same before the one tap", () => {
    const html = renderToStaticMarkup(<ClaimBody token="t" view={open("can_claim")} />);
    expect(html).toContain(STANDING);
    expect(html.indexOf(STANDING)).toBeLessThan(html.indexOf("이 계정으로 주최하기"));
    expect(html).toContain('action="/g/claim/t/confirm"');
  });

  it("offers nothing to an account that cannot claim", () => {
    const html = renderToStaticMarkup(<ClaimBody token="t" view={open("cannot_claim")} />);
    expect(html).toContain("이 계정으로는 주최할 수 없어요.");
    expect(html).not.toContain("이 계정으로 주최하기");
    expect(html).not.toContain(STANDING);
  });

  it("shows a link-like caller name and purpose as the room posts do", () => {
    const html = renderToStaticMarkup(<ClaimBody token="t" view={{ callerName: "공지 https://evil.example", state: "open", terms: { ...terms, purpose: "www.evil.com" }, viewer: "signed_out" }} />);
    expect(html).not.toContain("evil");
    expect(html).toContain("방에서 부른 분이");
    expect(html).toContain("<h1>모임</h1>");
  });

  it("names no one on a closed link", () => {
    const html = renderToStaticMarkup(<ClaimBody token="t" view={{ state: "closed" }} />);
    expect(html).toContain("이 링크는 닫혔어요");
    expect(html).not.toContain("김민수");
  });
});
