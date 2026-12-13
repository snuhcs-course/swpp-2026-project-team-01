import { localDate } from "@lib/contracts/timezone";
import { SETUP_REVIEW_RETURN } from "@lib/contracts/setup-review";
import { database } from "@lib/server/database";
import { currentHandle } from "@lib/server/handles";
import { hostTimeZone } from "@lib/server/host-schedule";
import { dashboardGroupGuideAccountId } from "@lib/server/kakaotalk-room-guide";
import { hostAnalyticsTraits } from "@lib/server/product-analytics";
import { tutorialOffered } from "@lib/server/host-tutorial";
import { openHostWorkspace } from "@lib/server/web-session";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { HostWorkspace } from "@/app/_components/host-workspace";
import { HostDashboard } from "@/app/_components/host-dashboard";
import { LinkStep } from "@/app/_components/ink/link-step";
import { WorkspaceMenu } from "@/app/_components/workspace-menu";
import { SignInCard } from "@/app/_components/sign-in-card";
import { WorkspaceLoading } from "@/app/_components/workspace-loading";
import { HostWordmark } from "@/app/_components/host-wordmark";
import { AnalyticsIdentity } from "@/app/_components/analytics";
import { analyticsConfig } from "@/lib/analytics";

// The single host page. Signed out, it offers Google sign-in; a suspended
// account sees why it cannot continue; an active host gets the conversation,
// whose empty setup session this visit opens on the server, after the iMessage
// link step when it applies; a visit that shows the dashboard opens none.
type SearchParams = Promise<{ calendar?: string; sign_in?: string; deletion?: string; view?: string; request?: string; guide?: string }>;

// Authentication must run before any reusable page shell can be served.
export const instant = false;

export default async function Page({ searchParams }: { readonly searchParams: SearchParams }) {
  // The whole host page depends on the browser's session. Keep the request-time
  // boundary outside Suspense so the signed-out shell cannot be CDN cached.
  await connection();
  return (
    <Suspense fallback={<WorkspaceLoading />}>
      <Workspace searchParams={searchParams} />
    </Suspense>
  );
}

async function Workspace({ searchParams }: { readonly searchParams: SearchParams }) {
  const jar = await cookies();
  const cookie = jar
    .getAll()
    .map(({ name, value }) => `${name}=${value}`)
    .join("; ");
  const standing = await openHostWorkspace(cookie);

  if (!standing || standing.nextAction === "sign_in") {
    const { sign_in: signIn, deletion, view, guide } = await searchParams;
    const notice = signIn === "failed" || signIn === "limited" ? signIn : deletion === "scheduled" ? "deletion_scheduled" : null;
    return <SignInCard groupGuide={view === "dashboard" && guide === "group"} notice={notice} setupReview={view === SETUP_REVIEW_RETURN} />;
  }

  if (!standing.eligible) {
    return (
      <div>
        <header className="site-header flex items-center px-4">
          <div className="mx-auto flex w-full max-w-md items-center justify-between">
            <HostWordmark />
            <WorkspaceMenu />
          </div>
        </header>
        <main className="mx-auto flex min-h-[calc(100dvh-76px)] w-full max-w-md flex-col justify-center gap-4 px-4">
          <p>This host account is suspended, so the workspace is unavailable. Contact support to restore it.</p>
        </main>
      </div>
    );
  }

  // Analytics identifies the host by their account ID (web-analytics D6).
  const identity =
    analyticsConfig() && standing.hostAccountId ? (
      <AnalyticsIdentity
        hostAccountId={standing.hostAccountId}
        traits={{ ...(await hostAnalyticsTraits(database(), standing.hostAccountId).catch(() => ({}))), next_action: standing.nextAction, setup_ready: standing.ready }}
      />
    ) : null;
  const params = await searchParams;
  // The post-link Home action opens the dashboard even while setup is incomplete.
  const atDefaultPage = standing.ready && !params.view && !params.request;
  const offerTutorial = atDefaultPage && standing.hostAccountId && await tutorialOffered(database(), standing.hostAccountId);
  if (!params.request && (params.view === "dashboard" || (atDefaultPage && !offerTutorial))) {
    // The Dashboard's first week is drawn from the host's saved time zone on
    // both sides, never from the server's or the browser's own zone (#526).
    const [timeZone, handle] = standing.hostAccountId
      ? await Promise.all([hostTimeZone(database(), standing.hostAccountId), currentHandle(database(), standing.hostAccountId)])
      : ["UTC", null];
    const origin = process.env.APP_ORIGIN?.trim() || "https://findmeatime.com";
    return (
      <>
        {identity}
        <HostDashboard groupGuideAccountId={dashboardGroupGuideAccountId()} handle={handle} openGroupGuide={params.guide === "group"} origin={origin} timeZone={timeZone} today={localDate(new Date(), timeZone)} />
      </>
    );
  }
  await standing.openSetupSession();
  return (
    <>
      {identity}
      <LinkStep calendarConnected={params.calendar === "connected"} locale="en" ready={standing.ready}>
        <HostWorkspace dashboardAvailable={standing.ready} />
      </LinkStep>
    </>
  );
}
