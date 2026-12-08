import { CTA_NAMES, type CtaName, contractProperties } from "@lib/contracts/analytics-events";
import { type AnalyticsProject, type AnalyticsRegion, analyticsProject } from "@lib/server/analytics-gate";

// Product analytics (web-analytics change), with PostHog only where
// lib/server/analytics-gate.ts allows it: the Vercel production deployment with
// a project key (design D3). Events reach PostHog through
// the app's own /ingest rewrite (design D5), so the Content Security Policy stays
// on the app's origin. next.config.ts repeats the gate and the region hosts to
// add that rewrite exactly when the root layout loads the client; its loader
// cannot import the gate, so analytics.test.ts checks that the two agree.

type Environment = Readonly<Record<string, string | undefined>>;

export type { AnalyticsRegion };
export type AnalyticsConfig = AnalyticsProject;

// The path the browser sends events to; next.config.ts rewrites it to PostHog.
export const ANALYTICS_INGEST_PATH = "/ingest";

// PostHog's hosts for a cloud region: events, the SDK's lazily loaded scripts,
// and the app that links back to recordings.
export function analyticsHosts(region: AnalyticsRegion) {
  return {
    api: `https://${region}.i.posthog.com`,
    assets: `https://${region}-assets.i.posthog.com`,
    ui: `https://${region}.posthog.com`,
  } as const;
}

// The project key and region to load, or undefined when analytics stays off.
export function analyticsConfig(env: Environment = process.env): AnalyticsConfig | undefined {
  return analyticsProject(env) ?? undefined;
}

// The path analytics receives (design D2). `/` and single-segment paths are public
// (`/app`, `/privacy`, a host's handle); a longer path can hold a booking
// identifier, a link code or an OAuth step, so only its first segment is kept.
export function analyticsPath(pathname: string): string {
  const segments = pathname.split(/[?#]/, 1)[0].split("/").filter(Boolean);

  if (segments.length === 0) {
    return "/";
  }

  return segments.length === 1 ? `/${segments[0]}` : `/${segments[0]}/[redacted]`;
}

// A referrer reduced to its origin, so a credential path never reaches analytics.
export function analyticsReferrer(referrer: string): string {
  return URL.canParse(referrer) ? new URL(referrer).origin : "";
}

// An address on this origin with its path redacted and its query and fragment
// dropped; an address elsewhere reduced to its origin; a bare path redacted.
// Anything else is returned as it is.
export function analyticsUrl(value: string, origin: string): string {
  if (value.startsWith("/") && !value.startsWith("//")) {
    const pathname = value.split(/[?#]/, 1)[0];
    return analyticsAssetPath(pathname) ?? analyticsPath(pathname);
  }

  if (!URL.canParse(value)) {
    return value;
  }

  const url = new URL(value);

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return value;
  }

  if (url.origin !== origin) {
    return url.origin;
  }

  return `${url.origin}${analyticsAssetPath(url.pathname) ?? analyticsPath(url.pathname)}`;
}

// A built asset (`/_next/...`) holds no credential, and a recording needs its
// address to replay the page's styles, so it is kept, still without its query.
// Nothing else is: a connect-link token and an email address look like file
// names. Public files sit at a single segment, which analyticsPath keeps anyway.
function analyticsAssetPath(pathname: string) {
  return pathname.startsWith("/_next/") ? pathname : undefined;
}

// The first segments of the app's paths that carry a credential or a resource ID
// one segment deeper; text naming such a path is redacted wherever it appears.
const CREDENTIAL_PATH = /\/(api|auth|booking|connect|connections|g|imessage|oauth)\/[^\s"'<>()`]+/g;

// Free text, such as an error message or a stack frame's file, with every address
// on this origin and every credential path redacted in place.
export function analyticsText(value: string, origin: string): string {
  const escaped = origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return value
    .replace(new RegExp(`${escaped}(/[^\\s"'<>()\`]*)?`, "g"), (address) => analyticsUrl(address, origin))
    .replace(CREDENTIAL_PATH, (path, _first, offset: number, whole: string) =>
      // Already redacted as part of an address above.
      whole.slice(Math.max(0, offset - origin.length), offset) === origin ? path : analyticsPath(path),
    );
}

// Property names whose values are addresses or paths (PostHog's $current_url,
// $pathname, $referrer and their $initial_, $session_entry_ and $prev_ forms,
// replay's href, autocapture's attr__href and the like).
const ADDRESS_KEY = /(url|pathname|referrer|href|src|action|location)$/i;
// An href, src or action attribute inside an autocapture element chain.
const CHAIN_ADDRESS = /(attr__(?:href|src|action)=")([^"]*)(")/g;

// Redacts every address inside an event before it leaves the browser (design D2):
// properties, $set and $set_once, element chains, heatmap keys (which are
// addresses) and session replay snapshots (whose meta events carry the page's
// href). Returns a copy; the input is never changed.
export function redactAnalyticsValue(value: unknown, origin: string, key = ""): unknown {
  if (typeof value === "string") {
    if (key === "$elements_chain") {
      return value.replace(CHAIN_ADDRESS, (_match, start: string, address: string, end: string) => `${start}${analyticsUrl(address, origin)}${end}`);
    }
    return ADDRESS_KEY.test(key) ? analyticsUrl(value, origin) : analyticsText(value, origin);
  }

  if (Array.isArray(value)) {
    return value.map((entry) => redactAnalyticsValue(entry, origin, key));
  }

  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([name, entry]) => [
        // Heatmap data is keyed by the page's address.
        URL.canParse(name) ? analyticsUrl(name, origin) : name,
        redactAnalyticsValue(entry, origin, name),
      ]),
    );
  }

  return value;
}

// The exception properties that hold its text, or a list of them.
const ERROR_TEXT = new Set(["$exception_list", "$exception_message", "$exception_steps", "$exception_values"]);

// An exception's text (its message, and its causes' messages) can quote a name,
// an address or a meeting title, so only its type and stack frames are kept.
function withoutErrorText(properties: Readonly<Record<string, unknown>>) {
  const exception = (entry: unknown): unknown => {
    if (!entry || typeof entry !== "object") return entry;
    const { cause, value, ...rest } = entry as Record<string, unknown>;
    return { ...rest, ...(value === undefined ? {} : { value: "[redacted]" }), ...(cause === undefined ? {} : { cause: exception(cause) }) };
  };
  const kept = Object.fromEntries(Object.entries(properties).filter(([key]) => !ERROR_TEXT.has(key)));
  const list = properties.$exception_list;
  return { ...kept, ...(Array.isArray(list) ? { $exception_list: list.map(exception) } : {}) };
}

type BrowserEvent = { readonly event: string; readonly properties?: Readonly<Record<string, unknown>> };

// The SDK's own properties without a `$`: the project token and the sender's
// distinct ID, without which PostHog drops the event.
const SDK_PROPERTIES: ReadonlySet<string> = new Set(["distinct_id", "token"]);

// The event as it may leave the browser, or null to drop it (design D2 and
// lib/contracts/analytics-events.ts). PostHog's own events (`$pageview`,
// `$autocapture`, `$snapshot` and the like) keep their properties; any other
// event must be one the contract names, with only its allowed properties and the
// SDK's own (SDK_PROPERTIES and `$` properties). An
// exception loses its text. Every address is then redacted.
export function analyticsEvent<Event extends BrowserEvent>(event: Event, origin: string): Event | null {
  let properties: Readonly<Record<string, unknown>> = event.properties ?? {};
  if (!event.event.startsWith("$")) {
    const allowed = contractProperties(event.event, properties);
    if (!allowed) return null;
    properties = { ...Object.fromEntries(Object.entries(properties).filter(([key]) => key.startsWith("$") || SDK_PROPERTIES.has(key))), ...allowed };
  }
  if (event.event === "$exception") properties = withoutErrorText(properties);
  return redactAnalyticsValue({ ...event, properties }, origin) as Event;
}

const CTA_ATTRIBUTE = "data-cta" as const;
const CTAS: ReadonlySet<string> = new Set(CTA_NAMES);

function isCta(name: string | null): name is CtaName {
  return name !== null && CTAS.has(name);
}

// Marks an element as a call to action of the funnel: `<a {...cta("host_sign_in")}>`,
// in a server or a client component. The browser client records a click on it
// (Enter in a form clicks its submit button) as `cta_clicked`; whether it led
// anywhere is the server's event.
export function cta(name: CtaName) {
  return { [CTA_ATTRIBUTE]: name };
}

// The call to action a click landed in, if any.
export function ctaOf(target: EventTarget | null): CtaName | null {
  if (typeof Element === "undefined" || !(target instanceof Element)) return null;
  const name = target.closest(`[${CTA_ATTRIBUTE}]`)?.getAttribute(CTA_ATTRIBUTE) ?? null;
  return isCta(name) ? name : null;
}
