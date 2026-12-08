import { deploymentEnvironment } from "./deployment";

// Where product analytics runs: the Vercel production deployment, as
// lib/server/deployment.ts reads it, with a PostHog project key and a cloud
// region. The project has no Git connection, so production is where the app is
// tested; a hand-made preview, local runs, CI and tests never send (tests
// replace the client instead). The server
// (lib/server/product-analytics.ts), the browser (apps/web/lib/analytics.ts)
// and the eve hook read this; next.config.ts, whose loader cannot import it,
// repeats it, and apps/web/lib/analytics.test.ts checks that the two agree.
type Environment = Readonly<Record<string, string | undefined>>;

const PROJECT_KEY = /^phc_[A-Za-z0-9]+$/;

export type AnalyticsRegion = "us" | "eu";
export type AnalyticsProject = { readonly key: string; readonly region: AnalyticsRegion };

export function analyticsProject(env: Environment = process.env): AnalyticsProject | null {
  const key = env.POSTHOG_PROJECT_KEY?.trim();
  const region = env.POSTHOG_REGION?.trim() || "us";

  if (!key || !PROJECT_KEY.test(key) || (region !== "us" && region !== "eu")) return null;
  return deploymentEnvironment(env) === "production" ? { key, region } : null;
}
