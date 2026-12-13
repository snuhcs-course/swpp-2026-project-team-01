import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SignInCard } from "./sign-in-card";

describe("setup review sign-in", () => {
  it("preserves the review destination in the link the KakaoTalk escape opens externally", () => {
    const html = renderToStaticMarkup(<SignInCard setupReview />);
    expect(html).toContain('href="/auth/sign-in?return=setup-review"');
    expect(html).toContain("Google account linked to Thyme");
  });
  it("keeps the review return on a failed sign-in retry", () => {
    const html = renderToStaticMarkup(<SignInCard setupReview notice="failed" />);
    expect(html).toContain("Sign-in did not complete");
    expect(html).toContain('href="/auth/sign-in?return=setup-review"');
  });
});

describe("group guide sign-in", () => {
  it("preserves the guide destination through Google sign-in and retry", () => {
    expect(renderToStaticMarkup(<SignInCard groupGuide />)).toContain('href="/auth/sign-in?return=group-guide"');
    expect(renderToStaticMarkup(<SignInCard groupGuide notice="failed" />)).toContain('href="/auth/sign-in?return=group-guide"');
  });
});
