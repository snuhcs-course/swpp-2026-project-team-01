import type { ReactNode } from "react";
import { Brand, InkStage } from "@/app/_components/ink/chrome";
import { GoogleLogo } from "@/app/_components/ink/icons";
import { LiveThread } from "@/app/_components/ink/landing-parts";
import "@/app/_components/ink/landing.css";
import { cta } from "@/lib/analytics";
import { SETUP_REVIEW_SIGN_IN } from "@lib/contracts/setup-review";
import { GROUP_GUIDE_SIGN_IN } from "@lib/contracts/group-guide";

export type SignInNotice = "failed" | "limited" | "deletion_scheduled" | null;

const NOTICES: Readonly<Record<Exclude<SignInNotice, null>, string>> = {
  failed: "Sign-in did not complete. Try again.",
  limited: "New sign-ups are temporarily limited. Try again later; existing hosts can still sign in.",
  // After the host scheduled their own deletion from Settings
  // (self-service-account-deletion D2).
  deletion_scheduled:
    "Your account will be deleted in 7 days, and we emailed you the date. Signing in again before then cancels the deletion.",
};

// The landing's spread at sign-in: the way in on paper, and Thyme's example
// conversations on the ink-blue page beside it (DESIGN.md: landing).
function SignInShell({ children }: { readonly children: ReactNode }) {
  return (
    <InkStage locale="en">
      <div className="ld" data-screen="sign-in">
        <header className="ld-top ld-site-header site-header"><Brand /></header>
        <div className="ld-spread">
          <div className="ld-paper">
            <main className="ld-pitch">{children}</main>
          </div>
          <div className="ld-page">
            <LiveThread locale="en" />
          </div>
        </div>
      </div>
    </InkStage>
  );
}

// Google is the only sign-in method (chat-workspaces: Google-only MVP host login).
// The notice reports why the last sign-in returned without a session.
export function SignInCard({
  heading = "h1",
  notice = null,
  setupReview = false,
  groupGuide = false,
}: {
  readonly heading?: "h1" | "h2";
  readonly notice?: SignInNotice;
  readonly setupReview?: boolean;
  readonly groupGuide?: boolean;
}) {
  const Heading = heading;

  return (
    <SignInShell>
      <section className="ld-sign">
        <p className="ld-eyebrow">Your workspace</p>
        <Heading className="ld-sign-title">Find Me a Time</Heading>
        <p className="ld-lede">{setupReview ? "Sign in with the Google account linked to Thyme to review and confirm your booking settings." : "Sign in to set up how people book time with you."}</p>
        {notice ? (
          <p className={`ld-notice ${notice === "failed" ? "error" : "warning"}`} role={notice === "deletion_scheduled" ? "status" : "alert"}>
            {NOTICES[notice]}
          </p>
        ) : null}
        <a className="gbtn" href={setupReview ? SETUP_REVIEW_SIGN_IN : groupGuide ? GROUP_GUIDE_SIGN_IN : "/auth/sign-in"} {...cta("host_sign_in")}>
          <GoogleLogo />
          <span>Continue with Google</span>
        </a>
      </section>
    </SignInShell>
  );
}
