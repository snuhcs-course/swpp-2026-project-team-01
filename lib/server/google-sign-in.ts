import { openConnectLink, readConnectAttempt } from "./connect-link";
import { parseCookieHeader } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import { GOOGLE_CALENDAR_SCOPES, grantedCalendarScopes } from "../contracts/google-scopes";
import { SETUP_REVIEW_PATH, SETUP_REVIEW_RETURN } from "../contracts/setup-review";
import { GROUP_GUIDE_PATH, GROUP_GUIDE_RETURN } from "../contracts/group-guide";
import { cancelScheduledDeletion } from "./account-deletion";
import { senderHash } from "./agentmail";
import { isLiveHostTransaction } from "./agent-authorize";
import { type Database, database } from "./database";
import { createGrantedScopesFetcher, type FetchGrantedScopes } from "./google-token-info";
import { ensureHostAccount, type HostAccount } from "./host-accounts";
import { claimIsLive, claimRoomStart, fromClaimPage } from "./kakaotalk-room-meetings";
import { claimContinuedLink, claimStartedLink, clearStartCookie, startSecretOf } from "./imessage-start";
import { continuationCookie, continuationOf } from "./imessage-continuation";
import { resumeImessageOnboarding } from "./imessage-links";
import { readDefaultRoleCalendars } from "./calendar-roles";
import { googleCalendarConfigFromEnvironment } from "./google-calendar";
import { captureAfterCommit, captureServerEvent } from "./product-analytics";
import { recordGoogleGrant } from "./provider-grants";
import { calendarUsable } from "./readiness";
import { type AppOrigins, appOriginsFromEnvironment, crossSiteRefusal, requestAppOrigin, unknownHost } from "./same-origin";
import { admitSignUp, SIGNUP_LIMITS, SignUpLimitError, type SignUpLimits, sourceHash } from "./signup-limits";
import { createRequestAuthClient, type SupabaseAuthConfig, supabaseAuthConfigFromEnvironment } from "./supabase-auth";
import { type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// Each route answers for the listed origin the request was addressed to, so
// findmeatime.com and a release host sign in, return and set cookies on their own.
export type GoogleSignInDependencies = AppOrigins & {
  readonly auth: SupabaseAuthConfig;
  readonly db: Database;
  readonly fetchGrantedScopes: FetchGrantedScopes;
  // The sign-up bounds; production uses SIGNUP_LIMITS.
  readonly signUpLimits: SignUpLimits;
  readonly tokenKey: TokenKey;
};

export type GoogleSignInResult = {
  readonly accessToken: string | null;
  readonly refreshToken: string | null;
  readonly user: User;
};

function dependenciesFromEnvironment(): GoogleSignInDependencies {
  return {
    ...appOriginsFromEnvironment(),
    auth: supabaseAuthConfigFromEnvironment(),
    db: database(),
    fetchGrantedScopes: createGrantedScopesFetcher(),
    signUpLimits: SIGNUP_LIMITS,
    tokenKey: tokenKeyFromEnvironment(),
  };
}

function googleIdentity(user: User) {
  const identity = user.identities?.find((candidate) => candidate.provider === "google");
  const subject = identity?.identity_data?.sub ?? identity?.id;
  const email = user.email ?? identity?.identity_data?.email;

  if (typeof subject !== "string" || !subject || typeof email !== "string") {
    throw new Error("The signed-in user has no Google identity.");
  }

  return { authUserId: user.id, email, googleSubject: subject };
}

// The Google profile name, as Auth stores it in the user metadata, reduced to
// printable text that fits host_accounts.display_name; null when there is none.
function profileName(user: User) {
  const raw = user.user_metadata?.full_name ?? user.user_metadata?.name;

  if (typeof raw !== "string") return null;

  // oxlint-disable-next-line no-control-regex -- removing control characters is the point
  const name = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 200).trim();
  return name || null;
}

// Reads the granted scopes before the transaction, then creates or returns the
// host account and records the Calendar grant in one transaction. Creating an
// account first admits the sign-up for its source (the keyed source hash), which
// throws SignUpLimitError past a bound. An active account's display name follows
// the Google profile; a suspended account is returned unchanged.
export async function completeGoogleSignIn(
  deps: Pick<GoogleSignInDependencies, "db" | "fetchGrantedScopes" | "signUpLimits" | "tokenKey"> &
    Partial<Pick<GoogleSignInDependencies, "appOrigin">>,
  signIn: GoogleSignInResult,
  source: string,
): Promise<HostAccount> {
  const identity = { ...googleIdentity(signIn.user), emailHash: undefined as string | undefined };
  identity.emailHash = senderHash(deps.tokenKey, identity.email);
  const displayName = profileName(signIn.user);
  const grantedScopes = signIn.accessToken ? await deps.fetchGrantedScopes(signIn.accessToken) : null;

  return (await deps.db.begin(async (tx) => {
    const account = await ensureHostAccount(tx, identity, (lockedTx) => admitSignUp(lockedTx, source, deps.signUpLimits));

    if (account.status === "active") {
      // A self-service deletion may have run since the account was read: lock
      // the row, refuse a deleted account, and cancel a pending schedule before
      // anything else is written (self-service-account-deletion D3).
      const [current] = await tx<{ deleted_at: Date | null }[]>`
        select deleted_at from app.host_accounts where id = ${account.id} for no key update
      `;
      if (!current || current.deleted_at) throw new Error("The host account was deleted during sign-in.");
      await cancelScheduledDeletion(tx, account.id, {
        origin: deps.appOrigin ?? (process.env.APP_ORIGIN?.trim() || "https://findmeatime.com"),
        tokenKey: deps.tokenKey,
      });

      if (displayName) {
        await tx`
          update app.host_accounts set display_name = ${displayName}, updated_at = now()
          where id = ${account.id} and display_name is distinct from ${displayName}
        `;
      }

      await recordGoogleGrant(tx, deps.tokenKey, {
        grantedScopes,
        hostAccountId: account.id,
        refreshToken: signIn.refreshToken,
      });
    }

    // For product analytics, once the sign-in has committed: a new or returning
    // host, and a Calendar grant when Google gave its scopes.
    const host = { hostAccountId: account.id, kind: "host" } as const;
    captureAfterCommit(tx, {
      event: "host_signed_in",
      properties: { outcome: account.status !== "active" ? account.status : account.created ? "signed_up" : "signed_in" },
      subject: host,
    });
    if (account.status === "active" && grantedCalendarScopes(grantedScopes ?? []).length > 0) {
      captureAfterCommit(tx, { event: "calendar_connected", properties: { outcome: "granted", party: "host" }, subject: host });
    }

    return account;
  })) as HostAccount;
}

// The sign-in return to an agent consent transaction (agent-access D7). Sign-in
// started from /connect/consent with `return=consent&transaction={id}` records
// the transaction in this HttpOnly cookie, scoped to /auth, after checking that
// it is a live, undecided host transaction; the callback clears it, checks the
// transaction again and returns there, otherwise to /app. Arbitrary query
// destinations are never accepted. The fixed setup-review return preserves
// KakaoTalk onboarding across external-browser sign-in without carrying identity. Sign-in started from Thyme's iMessage links
// (`return=imessage`, host-imessage-channel D19) records "imessage" instead, so
// the callback tells the linked conversation to carry on; it still returns to
// /app, as /app?calendar=connected once the Calendar grant is usable, so the
// link step says Calendar is connected rather than confirming the link again.
// Sign-in started from a KakaoTalk room's claim page (`return=claim&token=`,
// group-chat-scheduling design 3a) records "claim:<token>" only when that very
// page of this origin started it (fromClaimPage) and the claim is still live;
// the callback then claims the start for the signed-in account and returns to
// the claim page. A link anywhere else, on another site or on this one, cannot
// start a sign-in that claims.
export const RETURN_COOKIE = "fmat_auth_return";
const RETURN_IMESSAGE = "imessage";
const RETURN_SECONDS = 10 * 60;

function returnCookie(value: string, origin: string, maxAge: number) {
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  return `${RETURN_COOKIE}=${value}; Path=/auth; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

function recordedReturn(request: Request) {
  return parseCookieHeader(request.headers.get("cookie") ?? "").find((cookie) => cookie.name === RETURN_COOKIE)?.value ?? null;
}

// Whether this browser's sign-in asked for Calendar without the consent screen
// (imessage-onboarding-calendar-consent D3, #407): "asked" when it did, cleared
// otherwise. Only such a sign-in may be followed by the renewed consent below,
// so the renewed one never repeats.
export const CONSENT_COOKIE = "fmat_auth_consent";
const CONSENT_ASKED = "asked";

function consentCookie(origin: string, asked: boolean) {
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  return `${CONSENT_COOKIE}=${asked ? CONSENT_ASKED : ""}; Path=/auth; Max-Age=${asked ? RETURN_SECONDS : 0}; HttpOnly; SameSite=Lax${secure}`;
}

function consentAsked(request: Request) {
  return parseCookieHeader(request.headers.get("cookie") ?? "").some((cookie) => cookie.name === CONSENT_COOKIE && cookie.value === CONSENT_ASKED);
}

// The renewed Calendar consent for a recorded return, so a sign-in that goes on
// to Google's consent screen still ends where it would have.
function renewedConsentPath(recorded: string | null) {
  const params = new URLSearchParams({ consent: "calendar" });
  if (recorded?.startsWith("link:")) {
    params.set("return", "link");
    params.set("token", recorded.slice(5));
  } else if (recorded?.startsWith("claim:")) {
    params.set("return", "claim");
    params.set("token", recorded.slice(6));
  } else if (recorded === RETURN_IMESSAGE) {
    params.set("return", RETURN_IMESSAGE);
  } else if (recorded === SETUP_REVIEW_RETURN) {
    params.set("return", SETUP_REVIEW_RETURN);
  } else if (recorded === GROUP_GUIDE_RETURN) {
    params.set("return", GROUP_GUIDE_RETURN);
  } else if (recorded) {
    params.set("return", "consent");
    params.set("transaction", recorded);
  }
  return `/auth/sign-in?${params}`;
}

// GET /auth/sign-in: one Google consent for identity and the Calendar scopes,
// with PKCE (the verifier stays in this browser's cookie) and offline access.
// `?consent=calendar` (Connect Google Calendar) asks Google to show the consent
// screen again and keep earlier grants, so declined Calendar scopes can be granted
// and a fresh refresh token comes back; any other value is ignored. `?calendar=0`
// asks for identity only (D18's landing Calendar box, removed on 2026-11-04);
// setup's Connect Google Calendar card asks for Calendar later.
// A sign-in that links an iMessage conversation (this browser's iMessage start
// cookie, the continuation cookie from Thyme's sign-in link, or `return=imessage`)
// also asks Google to show the consent screen (imessage-onboarding-calendar-consent
// D1, #407). Google returns a refresh token only when it shows that screen, so an
// account that authorized this client before would otherwise sign in with no
// lasting Calendar access, and the welcome in iMessage would ask for Calendar again.
// Who signs in is unknown until the callback, so it cannot be limited to hosts
// without a usable grant. Any other sign-in that asks for Calendar records that
// it skipped the consent screen (CONSENT_COOKIE), so the callback can go on to
// the renewed consent when Google gave every Calendar scope but no lasting
// access (D3).
export function createGoogleSignInHandler(load: () => GoogleSignInDependencies = dependenciesFromEnvironment) {
  return async (request: Request) => {
    const deps = load();
    const origin = requestAppOrigin(request, deps);

    if (!origin) return unknownHost();

    const params = new URL(request.url).searchParams;
    const identityOnly = params.get("consent") !== "calendar" && params.get("calendar") === "0";
    const imessageOnboarding = startSecretOf(request) !== null || continuationOf(request) !== null || params.get("return") === RETURN_IMESSAGE;
    const renewConsent = params.get("consent") === "calendar" || (!identityOnly && imessageOnboarding);
    const transaction = params.get("return") === "consent" ? params.get("transaction") : null;
    const consentReturn = transaction && (await isLiveHostTransaction(deps.db, transaction)) ? transaction : null;
    const auth = createRequestAuthClient(request, deps.auth);
    const { data, error } = await auth.client.auth.signInWithOAuth({
      options: {
        queryParams: {
          access_type: "offline",
          ...(renewConsent ? { include_granted_scopes: "true", prompt: "consent" } : {}),
        },
        redirectTo: `${origin}/auth/callback`,
        ...(identityOnly ? {} : { scopes: GOOGLE_CALENDAR_SCOPES.join(" ") }),
        skipBrowserRedirect: true,
      },
      provider: "google",
    });

    if (error || !data.url) {
      const destination = params.get("return") === SETUP_REVIEW_RETURN ? `${SETUP_REVIEW_PATH}&sign_in=failed`
        : params.get("return") === GROUP_GUIDE_RETURN ? `${GROUP_GUIDE_PATH}&sign_in=failed` : "/app?sign_in=failed";
      return auth.redirect(`${origin}${destination}`, [consentCookie(origin, false)]);
    }

    const linkToken = params.get("return") === "link" ? params.get("token") : null;
    const linkAttempt = linkToken ? await readConnectAttempt(deps.db, [deps.tokenKey], linkToken) : null;
    const claimToken = params.get("return") === "claim" ? params.get("token") : null;
    const claimReturn = claimToken && fromClaimPage(request, origin, claimToken) && (await claimIsLive(deps.db, claimToken)) ? `claim:${claimToken}` : null;
    const fixedReturn = [RETURN_IMESSAGE, SETUP_REVIEW_RETURN, GROUP_GUIDE_RETURN].find(value => value === params.get("return")) ?? null;
    const returnTo = linkAttempt?.role === "host" ? `link:${linkToken}` : claimReturn ?? consentReturn ?? fixedReturn;
    return auth.redirect(data.url, [
      returnCookie(returnTo ?? "", origin, returnTo ? RETURN_SECONDS : 0),
      consentCookie(origin, !identityOnly && !renewConsent),
    ]);
  };
}

// GET /auth/callback: returns to /app, or to the live agent consent transaction
// sign-in recorded (D7), and never reads a caller-supplied destination. A
// cancelled, replayed or other-browser return establishes no session, and
// neither does a new identity past a sign-up bound (`?sign_in=limited`).
export function createGoogleCallbackHandler(load: () => GoogleSignInDependencies = dependenciesFromEnvironment) {
  return async (request: Request) => {
    const deps = load();
    const origin = requestAppOrigin(request, deps);

    if (!origin) return unknownHost();

    const auth = createRequestAuthClient(request, deps.auth);
    const code = new URL(request.url).searchParams.get("code");
    const recorded = recordedReturn(request);
    const reviewReturn = recorded === SETUP_REVIEW_RETURN;
    const groupGuideReturn = recorded === GROUP_GUIDE_RETURN;
    const failed = `${origin}${reviewReturn ? `${SETUP_REVIEW_PATH}&sign_in=failed` : groupGuideReturn ? `${GROUP_GUIDE_PATH}&sign_in=failed` : "/app?sign_in=failed"}`;
    const started = startSecretOf(request);
    const continued = continuationOf(request);
    const asked = consentAsked(request);
    const clear = [
      ...(recorded === null ? [] : [returnCookie("", origin, 0)]),
      ...(started === null ? [] : [clearStartCookie(origin)]),
      ...(continued === null ? [] : [continuationCookie("", origin, 0)]),
      ...(asked ? [consentCookie(origin, false)] : []),
    ];

    if (!code) {
      return auth.redirect(failed, clear);
    }

    const { data, error } = await auth.client.auth.exchangeCodeForSession(code);

    if (error || !data.session) {
      return auth.redirect(failed, clear);
    }

    let account: HostAccount;
    try {
      account = await completeGoogleSignIn(
        deps,
        {
          accessToken: data.session.provider_token ?? null,
          refreshToken: data.session.provider_refresh_token ?? null,
          user: data.user,
        },
        sourceHash(deps.tokenKey, request),
      );
    } catch (caught) {
      await auth.client.auth.signOut();
      captureServerEvent({
        event: "host_signed_in",
        properties: { outcome: caught instanceof SignUpLimitError ? "limited" : "failed" },
        subject: { kind: "anonymous", scope: "sign_in" },
      });
      return auth.redirect(caught instanceof SignUpLimitError ? `${origin}${reviewReturn ? `${SETUP_REVIEW_PATH}&sign_in=limited` : groupGuideReturn ? `${GROUP_GUIDE_PATH}&sign_in=limited` : "/app?sign_in=limited"}` : failed, clear);
    }

    // An attempt from the iMessage start moves to the host, and a sender that
    // already arrived is bound (D15, link-on-code D3): the one named by the
    // sign-in link in Thyme's reply (D19), else this browser's. A sign-in begun from Thyme's
    // Calendar link tells the linked conversation to carry on (D19). Sign-in has
    // succeeded either way; a lost claim only means linking again from /app, and
    // a lost message only means the host writes first.
    const logged = (event: string) => (error: unknown) => {
      console.error(JSON.stringify({ error: error instanceof Error ? error.name : typeof error, event }));
    };
    let calendarReturn = false;
    if (account.status === "active") {
      // A claim may bind the sender, which saves the default calendar roles from
      // the live list as an arriving code does (link-on-code design 5).
      const liveCalendars = continued || started
        ? await readDefaultRoleCalendars(deps.db, account.id, { config: googleCalendarConfigFromEnvironment(), tokenKeys: [deps.tokenKey] })
        : null;
      const bindOptions = { liveCalendars, origin, tokenKey: deps.tokenKey, tokenKeys: [deps.tokenKey] };
      const claimed = continued
        ? await claimContinuedLink(deps.db, bindOptions, account.id, continued).catch(logged("imessage_continue_claim_failed"))
        : started
          ? await claimStartedLink(deps.db, bindOptions, account.id, started).catch(logged("imessage_start_claim_failed"))
          : false;
      // A claim that linked the conversation has queued its welcome, which
      // already says what comes next, and a claimed code still to be sent gets
      // it on arrival; a second "you're back" would repeat it.
      if (recorded === RETURN_IMESSAGE && !claimed) {
        await resumeImessageOnboarding(deps.db, deps.tokenKey, account.id, code).catch(logged("imessage_resume_failed"));
        // Only Thyme's Calendar link: the sign-in link in Thyme's reply records the
        // same return but still ends in Confirm and link, which keeps its words.
        if (!continued) calendarReturn = await calendarConnected(deps.db, account.id).catch(() => false);
      }
    }

    // A sign-in from a room's claim link claims its start for this account, and
    // only for an active one (claimRoomStart refuses any other); a sign-in
    // refused at a sign-up bound never got here. Sign-in has succeeded either way.
    const claimToken = recorded?.startsWith("claim:") ? recorded.slice(6) : null;
    if (claimToken) {
      await claimRoomStart({ db: deps.db, origin: deps.appOrigin, tokenKey: deps.tokenKey, tokenKeys: [deps.tokenKey] }, claimToken, account.id).catch(
        logged("room_claim_failed"),
      );
    }

    // A sign-in that asked for Calendar without the consent screen, where Google
    // granted every Calendar scope but the grant still cannot use Calendar (no
    // refresh token, as for an account that authorized this client before, or a
    // stored token Google has since rejected), goes straight on to the renewed
    // consent, which returns a refresh token, instead of /app and the messenger
    // welcome asking the host for Calendar again (D3, #407). Unticked Calendar
    // boxes are the host's choice and are not asked again here.
    if (asked && account.status === "active" && (await needsLastingAccess(deps.db, account.id).catch(() => false))) {
      return auth.redirect(`${origin}${renewedConsentPath(recorded)}`, clear);
    }

    const linkToken = recorded?.startsWith("link:") ? recorded.slice(5) : null;
    const linkReturn = linkToken ? openConnectLink([deps.tokenKey], linkToken) : null;
    if (linkReturn?.role === "host") {
      return auth.redirect(`${origin}/connect/link/${encodeURIComponent(linkToken!)}`, clear);
    }
    // The claim page says where the claimed meeting stands, and hands a new host on to /app.
    if (claimToken) return auth.redirect(`${origin}/g/claim/${encodeURIComponent(claimToken)}`, clear);
    if (reviewReturn) return auth.redirect(`${origin}${SETUP_REVIEW_PATH}`, clear);
    if (groupGuideReturn) return auth.redirect(`${origin}${GROUP_GUIDE_PATH}`, clear);
    const consent = recorded && !linkToken && recorded !== RETURN_IMESSAGE && (await isLiveHostTransaction(deps.db, recorded)) ? `${origin}/connect/consent?transaction=${recorded}` : null;
    return auth.redirect(consent ?? `${origin}/app${calendarReturn ? "?calendar=connected" : ""}`, clear);
  };
}

// Whether the host's Google grant can use Calendar now, by the same predicate
// readiness uses, so /app never says Calendar is connected when it is not.
async function calendarConnected(db: Database, hostAccountId: string) {
  const [row] = await db<{ usable: boolean }[]>`
    select ${calendarUsable(db)} as usable from app.provider_grants g where g.host_account_id = ${hostAccountId}
  `;
  return row?.usable === true;
}

// Every Calendar scope is granted, yet the grant cannot use Calendar: what is
// missing is lasting access, which only Google's consent screen gives.
async function needsLastingAccess(db: Database, hostAccountId: string) {
  const [row] = await db<{ renew: boolean }[]>`
    select coalesce(g.granted_scopes @> ${[...GOOGLE_CALENDAR_SCOPES]}::text[], false) and not ${calendarUsable(db)} as renew
    from app.provider_grants g where g.host_account_id = ${hostAccountId}
  `;
  return row?.renew === true;
}

// POST /auth/sign-out: ends the Supabase session and its cookies, then returns to
// the public page.
export function createSignOutHandler(load: () => GoogleSignInDependencies = dependenciesFromEnvironment) {
  return async (request: Request) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: false });

    if (refused) return refused;

    const auth = createRequestAuthClient(request, deps.auth);
    await auth.client.auth.signOut();
    return auth.redirect(`${requestAppOrigin(request, deps)}/`);
  };
}
