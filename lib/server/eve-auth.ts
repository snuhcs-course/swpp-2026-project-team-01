import { parseCookieHeader } from "@supabase/ssr";
import { type AuthFn, extractBearerToken, ForbiddenError, localDev, UnauthenticatedError } from "eve/channels/auth";
import { type Database, database } from "./database";
import { deploymentEnvironment } from "./deployment";
import { readHostStanding } from "./host-eligibility";
import { type InternalGrant, internalSigningKey, messageFingerprint, verifyInternalBearer } from "./internal-bearer";
import type { Principal } from "./model-limits";
import { type SupabaseAuthConfig, supabaseAuthConfigFromEnvironment, verifiedUserId } from "./supabase-auth";

// The only entry in the eve channel's auth list (design decision 7). It accepts
// exactly two shapes and never returns null, so the walk cannot fall through:
//   1. an internal bearer the application signed, on creating a session,
//      sending its current accepted input, or reading the one session it names,
//      for a host or a requester (`request:{id}`, audience requester, a draft
//      included), and reading an intake from before D13 (`intake:{id}`,
//      audience public_intake), whose transcript a request may still show;
//   2. a Supabase session cookie, on streaming the caller's own indexed session
//      at its discussion's current generation (hosts only: a requester's browser
//      holds no cookie and never calls /eve/v1; its application routes read with
//      a bearer on its behalf).
// No credential is UnauthenticatedError; every other request is ForbiddenError.
// The session attributes name the discussion's audience, generation and ID; the
// setup tools and instructions resolve only for the host setup audience, the
// request tools and instructions only for the requester audience.
// Route auth runs before eve records or starts anything, so a denial leaves no
// event and no model work.

export type AppAuthDependencies = {
  readonly auth: SupabaseAuthConfig;
  readonly db: Database;
  readonly signingKey: string;
};

type Route =
  | { readonly kind: "create" }
  | { readonly kind: "send"; readonly sessionId: string }
  | { readonly kind: "stream"; readonly sessionId: string }
  | { readonly kind: "other" };

const SESSION_ROUTE = /\/v1\/session(?:\/([^/]+)(\/stream)?)?\/?$/;

function routeOf(request: Request): Route {
  const match = SESSION_ROUTE.exec(new URL(request.url).pathname);

  if (!match) return { kind: "other" };

  const [, encoded, stream] = match;
  let sessionId: string | undefined;

  try {
    sessionId = encoded === undefined ? undefined : decodeURIComponent(encoded);
  } catch {
    // A malformed escape names no session.
    return { kind: "other" };
  }

  if (request.method === "POST" && !sessionId) return { kind: "create" };
  if (request.method === "POST" && sessionId && !stream) return { kind: "send", sessionId };
  if (request.method === "GET" && sessionId && stream) return { kind: "stream", sessionId };

  return { kind: "other" };
}

function hasSupabaseSession(request: Request) {
  return parseCookieHeader(request.headers.get("cookie") ?? "").some(({ name }) =>
    /^sb-.+-auth-token(\.\d+)?$/.test(name),
  );
}

function forbidden(): never {
  throw new ForbiddenError({ code: "forbidden", message: "Not allowed." });
}

export const HOST_SETUP_AUDIENCE = "host_setup";
export const HOST_REVIEW_AUDIENCE = "host_review";
export const REQUESTER_AUDIENCE = "requester";
export const PUBLIC_INTAKE_AUDIENCE = "public_intake";
// A KakaoTalk group chat's conversation (kakaotalk-group-conversations design 2).
export const GROUP_CHAT_AUDIENCE = "group_chat";
// An email meeting's conversation (host-email-cc design 5).
export const EMAIL_MEETING_AUDIENCE = "email_meeting";

// The eve principal of each discussion audience (agent configuration: audiences
// and sessions). A host is its account ID; a requester is `request:{requestId}`
// and an anonymous intake `intake:{intakeId}`, so a tool can never mistake one
// kind of principal for another.
export function sessionPrincipalId(principal: Principal) {
  if (principal.type === "requester_request") return `request:${principal.id}`;
  if (principal.type === "public_intake") return `intake:${principal.id}`;
  if (principal.type === "kakaotalk_group") return `group:${principal.id}`;
  if (principal.type === "email_meeting") return `email:${principal.id}`;
  return principal.id;
}

// A host discussion: setup, or the host's private review of one request.
type HostDiscussion = { readonly audience: typeof HOST_SETUP_AUDIENCE | typeof HOST_REVIEW_AUDIENCE; readonly requestId: string | null };

function audienceOf(principal: Principal, host: HostDiscussion | null) {
  if (principal.type === "requester_request") return REQUESTER_AUDIENCE;
  if (principal.type === "public_intake") return PUBLIC_INTAKE_AUDIENCE;
  if (principal.type === "kakaotalk_group") return GROUP_CHAT_AUDIENCE;
  if (principal.type === "email_meeting") return EMAIL_MEETING_AUDIENCE;
  return host?.audience ?? HOST_SETUP_AUDIENCE;
}

function sessionAuth(principal: Principal, discussionId: string, generation: number, host: HostDiscussion | null = null) {
  const subject: Record<string, string> =
    principal.type === "requester_request"
      ? { requestId: principal.id }
      : principal.type === "public_intake"
        ? { intakeId: principal.id }
        : principal.type === "kakaotalk_group"
          ? { groupId: principal.id }
          : principal.type === "email_meeting"
          ? { emailMeetingId: principal.id }
          : host?.requestId
          ? { requestId: host.requestId }
          : {};

  return {
    attributes: { audience: audienceOf(principal, host), discussionId, generation: String(generation), ...subject },
    authenticator: "findmeatime",
    issuer: "findmeatime",
    principalId: sessionPrincipalId(principal),
    principalType: "user",
  };
}

// A requester principal reaches only its own discussion of its own audience,
// while its request (a draft included) has a current link and lifetime, or is
// booked and its link is current (questions about the meeting, U18). An
// intake from before D13 is only read, so a request that came from it can show
// its transcript, and only while that request is open and its link unexpired;
// no intake session is created or sent to any more.
async function guestMayUse(db: Database, principal: Principal, discussionId: string, kind: InternalGrant["kind"]) {
  // A group chat reaches only its own group_chat discussion while the account
  // is in the group; its history stays readable after it leaves.
  // An email meeting reaches only its own discussion while it is open; its
  // history stays readable after it ends.
  if (principal.type === "email_meeting") {
    const [row] = await db<{ open: boolean }[]>`
      select m.state in ('offering', 'awaiting_host', 'booking', 'booked') as open
      from app.discussions d join app.email_meetings m on m.id = d.principal_id
      where d.id = ${discussionId} and d.principal_type = 'email_meeting' and d.principal_id = ${principal.id}
        and d.audience = ${EMAIL_MEETING_AUDIENCE}
    `;
    return Boolean(row && (row.open || kind === "read"));
  }
  if (principal.type === "kakaotalk_group") {
    const [row] = await db<{ open: boolean }[]>`
      select g.left_at is null as open
      from app.discussions d join app.kakaotalk_groups g on g.id = d.principal_id
      where d.id = ${discussionId} and d.principal_type = 'kakaotalk_group' and d.principal_id = ${principal.id}
        and d.audience = ${GROUP_CHAT_AUDIENCE}
    `;
    return Boolean(row && (row.open || kind === "read"));
  }
  if (principal.type === "requester_request") {
    // A request a guest account owns stays readable, never writable, after it
    // closes or its link expires, so the account's Requests list can show the
    // conversation while the account exists (guest-account-history D2). The
    // application mints that read bearer only after checking the account.
    const [row] = await db<{ allowed: boolean; owned: boolean }[]>`
      select ((r.closed_at is null and r.expires_at > now()) or r.state = 'booked') and l.expires_at > now() as allowed,
             exists (
               select 1 from app.requester_host_profiles p
               join app.host_accounts a on a.id = p.host_account_id
               where p.request_id = r.id and a.status = 'active' and a.deleted_at is null
             ) as owned
      from app.discussions d
      join app.requests r on r.id = d.principal_id
      join app.booking_links l on l.request_id = r.id
      where d.id = ${discussionId} and d.principal_type = 'requester_request' and d.principal_id = ${principal.id}
        and d.audience = ${REQUESTER_AUDIENCE}
    `;
    return Boolean(row?.allowed || (kind === "read" && row?.owned));
  }

  const [row] = await db<{ continued: boolean }[]>`
    select coalesce(r.closed_at is null and r.expires_at > now() and l.expires_at > now(), false) as continued
    from app.discussions d
    join app.intakes i on i.id = d.principal_id and i.discussion_id = d.id
    left join app.requests r on r.id = i.request_id
    left join app.booking_links l on l.request_id = r.id
    where d.id = ${discussionId} and d.principal_type = 'public_intake' and d.principal_id = ${principal.id}
      and d.audience = ${PUBLIC_INTAKE_AUDIENCE}
  `;
  return Boolean(row && kind === "read" && row.continued);
}

// A host principal may reach only its own setup discussion and its private
// review discussions of requests it hosts that are not drafts
// (host-review-and-booking design 2); any other audience, or a discussion that
// is missing or someone else's, is refused (null).
async function hostDiscussion(db: Database, discussionId: string, hostAccountId: string): Promise<HostDiscussion | null> {
  const [row] = await db<{ audience: string; request_id: string | null; request_ok: boolean | null }[]>`
    select d.audience, d.request_id,
           (select r.host_account_id = d.principal_id and r.state <> 'draft' and r.group_meeting_id is null from app.requests r where r.id = d.request_id) as request_ok
    from app.discussions d
    where d.id = ${discussionId} and d.principal_type = 'host_account' and d.principal_id = ${hostAccountId}
  `;

  if (row?.audience === HOST_SETUP_AUDIENCE) return { audience: HOST_SETUP_AUDIENCE, requestId: null };
  return null;
}

async function hostIsActive(db: Database, hostAccountId: string) {
  const [row] = await db<{ status: string }[]>`select status from app.host_accounts where id = ${hostAccountId}`;
  return row?.status === "active";
}

// A create is allowed only for the next generation of a discussion that belongs
// to the bearer's principal (or is new).
async function mayCreate(db: Database, grant: Extract<InternalGrant, { kind: "create" }>) {
  const [conflict] = await db<{ found: boolean }[]>`
    select true as found from app.agent_sessions
    where discussion_id = ${grant.discussionId}
      and (generation >= ${grant.generation}
           or principal_type <> ${grant.principal.type} or principal_id <> ${grant.principal.id})
    limit 1
  `;

  if (conflict) return false;
  if (grant.generation === 1) return true;

  const [previous] = await db<{ found: boolean }[]>`
    select true as found from app.agent_sessions
    where discussion_id = ${grant.discussionId} and generation = ${grant.generation - 1}
  `;
  return Boolean(previous);
}

// A send is allowed only for the session's current accepted input, at the
// generation the bearer names, while the session is live.
async function maySend(db: Database, grant: Extract<InternalGrant, { kind: "send" }>, sessionId: string) {
  if (grant.sessionId !== sessionId) return false;

  const [row] = await db<{ found: boolean }[]>`
    select true as found from app.agent_sessions
    where session_id = ${sessionId}
      and discussion_id = ${grant.discussionId}
      and principal_type = ${grant.principal.type} and principal_id = ${grant.principal.id}
      and generation = ${grant.generation}
      and state = 'active'
      and current_input_id = ${grant.inputId}
  `;
  return Boolean(row);
}

// A read is allowed only for the session the bearer names, at its generation,
// while the session is not retired: the same sessions a browser may stream.
async function mayRead(db: Database, grant: Extract<InternalGrant, { kind: "read" }>, sessionId: string) {
  if (grant.sessionId !== sessionId) return false;

  const [row] = await db<{ found: boolean }[]>`
    select true as found from app.agent_sessions
    where session_id = ${sessionId}
      and discussion_id = ${grant.discussionId}
      and principal_type = ${grant.principal.type} and principal_id = ${grant.principal.id}
      and generation = ${grant.generation}
      and state in ('active', 'failed')
  `;
  return Boolean(row);
}

// A create never carries a first message: the index row must exist, with its
// accepted input, before any message reaches the session.
async function carriesMessage(request: Request) {
  const body = await request.clone().text();

  if (!body.trim()) return false;

  try {
    const parsed = JSON.parse(body) as Record<string, unknown>;
    return parsed.message !== undefined || parsed.inputResponses !== undefined;
  } catch {
    return true;
  }
}

// A send carries exactly the message its bearer was signed for.
async function carriesSignedMessage(request: Request, grant: Extract<InternalGrant, { kind: "send" }>) {
  try {
    const { message } = JSON.parse(await request.clone().text()) as { message?: unknown };
    return typeof message === "string" && messageFingerprint(message) === grant.messageFingerprint;
  } catch {
    return false;
  }
}

async function authorizeBearer(deps: AppAuthDependencies, request: Request, route: Route, token: string) {
  const grant = verifyInternalBearer(token, deps.signingKey);

  if (!grant) forbidden();
  if (route.kind === "create" && (await carriesMessage(request))) forbidden();

  const allowed =
    route.kind === "create" && grant.kind === "create"
      ? await mayCreate(deps.db, grant)
      : route.kind === "send" && grant.kind === "send"
        ? (await carriesSignedMessage(request, grant)) && (await maySend(deps.db, grant, route.sessionId))
        : route.kind === "stream" && grant.kind === "read"
          ? await mayRead(deps.db, grant, route.sessionId)
          : false;

  if (!allowed) forbidden();

  let host: HostDiscussion | null = null;

  if (grant.principal.type === "host_account") {
    host = (await hostIsActive(deps.db, grant.principal.id))
      ? await hostDiscussion(deps.db, grant.discussionId, grant.principal.id)
      : null;
    if (!host) forbidden();
  } else if (!(await guestMayUse(deps.db, grant.principal, grant.discussionId, grant.kind))) {
    forbidden();
  }

  return sessionAuth(grant.principal, grant.discussionId, grant.generation, host);
}

// The browser may stream only its own session at the discussion's current
// generation; a retired generation's history is served by the application.
async function authorizeCookie(deps: AppAuthDependencies, request: Request, sessionId: string) {
  // The access token only: the agent never refreshes a session, so it never
  // spends the refresh token the browser's next request depends on.
  const userId = await verifiedUserId(request, deps.auth);

  if (!userId) {
    throw new UnauthenticatedError({ code: "authentication_required", message: "Sign in to continue." });
  }

  const standing = await readHostStanding(deps.db, userId);

  if (!standing.eligible || !standing.hostAccountId) forbidden();

  const [row] = await deps.db<{ discussion_id: string; generation: number }[]>`
    select s.discussion_id, s.generation
    from app.agent_sessions s
    join app.discussions d on d.id = s.discussion_id
      and d.principal_type = 'host_account' and d.principal_id = s.principal_id
    where s.session_id = ${sessionId}
      and s.principal_type = 'host_account' and s.principal_id = ${standing.hostAccountId}
      and s.state in ('active', 'failed')
      and s.generation = (select max(generation) from app.agent_sessions where discussion_id = s.discussion_id)
  `;
  const host = row ? await hostDiscussion(deps.db, row.discussion_id, standing.hostAccountId) : null;

  if (!row || !host) forbidden();

  return sessionAuth({ id: standing.hostAccountId, type: "host_account" }, row.discussion_id, row.generation, host);
}

export function createAppAuth(load: () => AppAuthDependencies): AuthFn<Request> {
  return async (request) => {
    const token = extractBearerToken(request.headers.get("authorization"));
    const cookie = hasSupabaseSession(request);

    if (!token && !cookie) {
      throw new UnauthenticatedError({ code: "authentication_required", message: "Sign in to continue." });
    }

    const route = routeOf(request);
    const deps = load();

    if (token) {
      if (route.kind === "other") forbidden();
      return authorizeBearer(deps, request, route, token);
    }

    if (route.kind !== "stream") forbidden();
    return authorizeCookie(deps, request, route.sessionId);
  };
}

export const appAuth: AuthFn<Request> = createAppAuth(() => ({
  auth: supabaseAuthConfigFromEnvironment(),
  db: database(),
  signingKey: internalSigningKey(),
}));

// ---------------------------------------------------------------------------
// Evals

// The header an eval names its seeded request with when it creates a session.
export const EVAL_REQUEST_HEADER = "x-fmat-eval-request";

// Requester evals only (evals/): `eve eval` boots its own `eve dev` and sends no
// credential, and a stubbed session needs a caller allowed to stub tools. With
// FMAT_EVAL_AUDIENCE=requester in the environment of a process with no Vercel
// metadata, and only while it is an `eve dev` server (localDev), a request that
// carries no bearer and no Supabase cookie becomes the requester principal of
// a request the eval seeded in the local database: named by EVAL_REQUEST_HEADER
// on create, and by the session's index row afterwards; the agent info route,
// which the runner reads first, gets eve's synthetic local caller. Anything else
// skips to appAuth, so deployments, `eve start` and ordinary local runs are
// unchanged.
export function createEvalRequesterAuth(
  load: () => Pick<AppAuthDependencies, "db">,
  env: Readonly<Record<string, string | undefined>> = process.env,
): AuthFn<Request> {
  const local = localDev();

  return async (request) => {
    if (env.FMAT_EVAL_AUDIENCE !== "requester" || deploymentEnvironment(env) !== "local") return null;
    if (extractBearerToken(request.headers.get("authorization")) || hasSupabaseSession(request)) return null;
    const caller = await local(request);
    if (!caller) return null;

    const path = new URL(request.url).pathname;
    // The runner reads the agent's info before it starts, which names no
    // session, and checks a session's stub matches after it ends.
    if (request.method === "GET" && /\/v1\/info\/?$/.test(path)) return caller;

    const stubs = request.method === "GET" ? /\/v1\/session\/([^/]+)\/stubs\/?$/.exec(path) : null;
    const route: Route = stubs ? { kind: "stream", sessionId: decodeURIComponent(stubs[1]!) } : routeOf(request);

    const { db } = load();
    const named = request.headers.get(EVAL_REQUEST_HEADER);
    const [row] =
      route.kind === "create" && named && /^[0-9a-f-]{36}$/.test(named)
        ? await db<{ discussion_id: string; generation: number; request_id: string }[]>`
            select d.id as discussion_id, 1 as generation, d.principal_id as request_id from app.discussions d
            where d.principal_type = 'requester_request' and d.principal_id = ${named} and d.audience = ${REQUESTER_AUDIENCE}
          `
        : route.kind === "send" || route.kind === "stream"
          ? await db<{ discussion_id: string; generation: number; request_id: string }[]>`
              select discussion_id, generation, principal_id as request_id from app.agent_sessions
              where session_id = ${route.sessionId} and principal_type = 'requester_request'
            `
          : [];

    if (!row) return null;

    return {
      ...sessionAuth({ id: row.request_id, type: "requester_request" }, row.discussion_id, row.generation),
      allowToolStubs: true,
    };
  };
}

export const evalRequesterAuth: AuthFn<Request> = createEvalRequesterAuth(() => ({ db: database() }));

// Host-review evals only (evals/host-review/), under the same limits as the
// requester entry: FMAT_EVAL_AUDIENCE=host_review, no Vercel metadata, an
// `eve dev` server, and a request with no bearer and no Supabase cookie. Such a
// request becomes the host principal of a host-review discussion the eval
// seeded in the local database: named on create by the request ID in
// EVAL_REQUEST_HEADER, and afterwards by the session's index row. Anything else
// skips to appAuth.
export function createEvalHostReviewAuth(
  load: () => Pick<AppAuthDependencies, "db">,
  env: Readonly<Record<string, string | undefined>> = process.env,
): AuthFn<Request> {
  const local = localDev();

  return async (request) => {
    if (env.FMAT_EVAL_AUDIENCE !== "host_review" || deploymentEnvironment(env) !== "local") return null;
    if (extractBearerToken(request.headers.get("authorization")) || hasSupabaseSession(request)) return null;
    const caller = await local(request);
    if (!caller) return null;

    const path = new URL(request.url).pathname;
    if (request.method === "GET" && /\/v1\/info\/?$/.test(path)) return caller;

    const stubs = request.method === "GET" ? /\/v1\/session\/([^/]+)\/stubs\/?$/.exec(path) : null;
    const route: Route = stubs ? { kind: "stream", sessionId: decodeURIComponent(stubs[1]!) } : routeOf(request);

    const { db } = load();
    const named = request.headers.get(EVAL_REQUEST_HEADER);
    type Row = { discussion_id: string; generation: number; host_id: string; request_id: string };
    const [row] =
      route.kind === "create" && named && /^[0-9a-f-]{36}$/.test(named)
        ? await db<Row[]>`
            select d.id as discussion_id, 1 as generation, d.principal_id as host_id, d.request_id from app.discussions d
            where d.principal_type = 'host_account' and d.audience = ${HOST_REVIEW_AUDIENCE} and d.request_id = ${named}
          `
        : route.kind === "send" || route.kind === "stream"
          ? await db<Row[]>`
              select s.discussion_id, s.generation, s.principal_id as host_id, d.request_id from app.agent_sessions s
              join app.discussions d on d.id = s.discussion_id
              where s.session_id = ${route.sessionId} and s.principal_type = 'host_account'
                and d.audience = ${HOST_REVIEW_AUDIENCE}
            `
          : [];

    if (!row) return null;

    return {
      ...sessionAuth({ id: row.host_id, type: "host_account" }, row.discussion_id, row.generation, {
        audience: HOST_REVIEW_AUDIENCE,
        requestId: row.request_id,
      }),
      allowToolStubs: true,
    };
  };
}

export const evalHostReviewAuth: AuthFn<Request> = createEvalHostReviewAuth(() => ({ db: database() }));

// The header a host setup eval names its seeded host account with when it
// creates a session; setup has no request to name.
export const EVAL_HOST_HEADER = "x-fmat-eval-host";

// Host setup evals only (evals/host-setup/), under the same limits as the
// requester and host-review entries: FMAT_EVAL_AUDIENCE=host_setup, no Vercel
// metadata, an `eve dev` server, and a request with no bearer and no Supabase
// cookie. Such a request becomes the host principal of the host setup
// discussion the eval seeded in the local database: named on create by the
// host account ID in EVAL_HOST_HEADER, and afterwards by the session's index
// row, which must belong to a host setup discussion. Anything else skips to
// appAuth.
export function createEvalHostSetupAuth(
  load: () => Pick<AppAuthDependencies, "db">,
  env: Readonly<Record<string, string | undefined>> = process.env,
  // eve's synthetic local caller; tests pass their own to reach the lookups.
  local: AuthFn<Request> = localDev(),
): AuthFn<Request> {

  return async (request) => {
    if (env.FMAT_EVAL_AUDIENCE !== "host_setup" || deploymentEnvironment(env) !== "local") return null;
    if (extractBearerToken(request.headers.get("authorization")) || hasSupabaseSession(request)) return null;
    const caller = await local(request);
    if (!caller) return null;

    const path = new URL(request.url).pathname;
    if (request.method === "GET" && /\/v1\/info\/?$/.test(path)) return caller;

    const stubs = request.method === "GET" ? /\/v1\/session\/([^/]+)\/stubs\/?$/.exec(path) : null;
    const route: Route = stubs ? { kind: "stream", sessionId: decodeURIComponent(stubs[1]!) } : routeOf(request);

    const { db } = load();
    const named = request.headers.get(EVAL_HOST_HEADER);
    type Row = { discussion_id: string; generation: number; host_id: string };
    const [row] =
      route.kind === "create" && named && /^[0-9a-f-]{36}$/.test(named)
        ? await db<Row[]>`
            select d.id as discussion_id, 1 as generation, d.principal_id as host_id from app.discussions d
            where d.principal_type = 'host_account' and d.audience = ${HOST_SETUP_AUDIENCE} and d.principal_id = ${named}
          `
        : route.kind === "send" || route.kind === "stream"
          ? await db<Row[]>`
              select s.discussion_id, s.generation, s.principal_id as host_id from app.agent_sessions s
              join app.discussions d on d.id = s.discussion_id
              where s.session_id = ${route.sessionId} and s.principal_type = 'host_account'
                and d.principal_type = 'host_account' and d.principal_id = s.principal_id
                and d.audience = ${HOST_SETUP_AUDIENCE}
            `
          : [];

    if (!row) return null;

    return {
      ...sessionAuth({ id: row.host_id, type: "host_account" }, row.discussion_id, row.generation, {
        audience: HOST_SETUP_AUDIENCE,
        requestId: null,
      }),
      allowToolStubs: true,
    };
  };
}

export const evalHostSetupAuth: AuthFn<Request> = createEvalHostSetupAuth(() => ({ db: database() }));

// The header a group chat eval names its seeded KakaoTalk group with when it
// creates a session.
export const EVAL_GROUP_HEADER = "x-fmat-eval-group";

// Group chat evals only (evals/group-chat/), under the same limits as the
// other eval entries: FMAT_EVAL_AUDIENCE=group_chat, no Vercel metadata, an
// `eve dev` server, and a request with no bearer and no Supabase cookie. Such a
// request becomes the kakaotalk_group principal of the group_chat discussion
// the eval seeded in the local database: named on create by the group's ID in
// EVAL_GROUP_HEADER, and afterwards by the session's index row. Anything else
// skips to appAuth.
export function createEvalGroupChatAuth(
  load: () => Pick<AppAuthDependencies, "db">,
  env: Readonly<Record<string, string | undefined>> = process.env,
  local: AuthFn<Request> = localDev(),
): AuthFn<Request> {
  return async (request) => {
    if (env.FMAT_EVAL_AUDIENCE !== GROUP_CHAT_AUDIENCE || deploymentEnvironment(env) !== "local") return null;
    if (extractBearerToken(request.headers.get("authorization")) || hasSupabaseSession(request)) return null;
    const caller = await local(request);
    if (!caller) return null;

    const path = new URL(request.url).pathname;
    if (request.method === "GET" && /\/v1\/info\/?$/.test(path)) return caller;

    const stubs = request.method === "GET" ? /\/v1\/session\/([^/]+)\/stubs\/?$/.exec(path) : null;
    const route: Route = stubs ? { kind: "stream", sessionId: decodeURIComponent(stubs[1]!) } : routeOf(request);

    const { db } = load();
    const named = request.headers.get(EVAL_GROUP_HEADER);
    type Row = { discussion_id: string; generation: number; group_id: string };
    const [row] =
      route.kind === "create" && named && /^[0-9a-f-]{36}$/.test(named)
        ? await db<Row[]>`
            select d.id as discussion_id, 1 as generation, d.principal_id as group_id from app.discussions d
            where d.principal_type = 'kakaotalk_group' and d.audience = ${GROUP_CHAT_AUDIENCE} and d.principal_id = ${named}
          `
        : route.kind === "send" || route.kind === "stream"
          ? await db<Row[]>`
              select s.discussion_id, s.generation, s.principal_id as group_id from app.agent_sessions s
              join app.discussions d on d.id = s.discussion_id
              where s.session_id = ${route.sessionId} and s.principal_type = 'kakaotalk_group'
                and d.principal_type = 'kakaotalk_group' and d.principal_id = s.principal_id and d.audience = ${GROUP_CHAT_AUDIENCE}
            `
          : [];

    if (!row) return null;

    return { ...sessionAuth({ id: row.group_id, type: "kakaotalk_group" }, row.discussion_id, row.generation), allowToolStubs: true };
  };
}

export const evalGroupChatAuth: AuthFn<Request> = createEvalGroupChatAuth(() => ({ db: database() }));
