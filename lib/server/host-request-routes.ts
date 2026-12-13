import { sentChangeDecisionCommand } from "./sent-change-decisions";
import type { CommandDefinition } from "./commands";
import { cancelSentBookingCommand } from "./booking-cancellation";
import { z } from "zod";
import { COMMAND_ERROR_MESSAGES, type CommandErrorCategory } from "../contracts/command-errors";
import { HOST_REQUEST_OPERATIONS } from "../contracts/host-request";
import { type ChatRouteDependencies, chatDependenciesFromEnvironment, json } from "./chat-routes";
import { runCommand } from "./commands";
import { readHostStanding } from "./host-eligibility";
import { guestEventsResponse } from "./requester-routes";
import { hostRequestCommands, listHostRequests, readHostRequest } from "./host-requests";
import { crossSiteRefusal } from "./same-origin";
import { verifiedUserId } from "./supabase-auth";
import { tokenKeyFromEnvironment, type TokenKey } from "./token-encryption";
import { listWorkspaceRequests, readSentRequestDetails } from "./workspace-requests";

// Web routes for the host's requests in /app (host-review-and-booking design 3):
//   GET  /api/host/requests                          the inbox
//   GET  /api/host/requests/{requestId}               the host projection
//   POST /api/host/requests/{requestId}/commands      a card's command
//   GET  /api/host/workspace-requests/{requestId}/conversation
//                                                     a sent request's own
//                                                     conversation, read only
// Each authenticates the Supabase session and the host's eligibility itself;
// another host's request, a draft and an unknown ID answer the same 404. No
// route reads the conversation of a request the host received: it is the
// requester's alone (D6). The conversation route serves only a request the
// signed-in account sent as its guest (guest-account-history D2).

type Context = { readonly params: Promise<{ readonly requestId: string }> };

const COMMAND_STATUS: Readonly<Record<CommandErrorCategory, number>> = {
  booking_pending: 409,
  forbidden: 404,
  identity_required: 409,
  internal: 500,
  invalid_input: 400,
  rate_limited: 429,
  request_closed: 409,
  retry_conflict: 409,
  stale_revision: 409,
  unauthenticated: 401,
  unavailable_configuration: 503,
};

function unavailable() {
  return json({ code: "request_unavailable", error: "This request is not available." }, 404);
}

// The eligible host behind the request's Supabase session, or a refusal.
export async function authenticatedHost(deps: ChatRouteDependencies, request: Request) {
  const userId = await verifiedUserId(request, deps.auth);
  if (!userId) return { refusal: json({ code: "authentication_required", error: "Sign in to continue." }, 401) };

  const standing = await readHostStanding(deps.db, userId);
  if (!standing.eligible || !standing.hostAccountId) {
    return { refusal: json({ code: "host_ineligible", error: "Hosting is unavailable for this account.", nextAction: standing.nextAction }, 403) };
  }

  return { hostAccountId: standing.hostAccountId };
}

const requestIdSchema = z.uuid();

export function createHostRequestListHandler(load: () => ChatRouteDependencies = chatDependenciesFromEnvironment) {
  return async (request: Request) => {
    const deps = load();
    const host = await authenticatedHost(deps, request);
    if (!host.hostAccountId) return host.refusal!;

    return json({ requests: await listHostRequests(deps.db, host.hostAccountId) });
  };
}

export function createWorkspaceRequestListHandler(
  load: () => ChatRouteDependencies = chatDependenciesFromEnvironment,
  tokenKeys: () => readonly TokenKey[] = () => [tokenKeyFromEnvironment()],
) {
  return async (request: Request) => {
    const deps = load();
    const host = await authenticatedHost(deps, request);
    if (!host.hostAccountId) return host.refusal!;

    return json({ requests: await listWorkspaceRequests(deps.db, host.hostAccountId, tokenKeys()) });
  };
}

export function createHostRequestHandler(load: () => ChatRouteDependencies = chatDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const host = await authenticatedHost(deps, request);
    if (!host.hostAccountId) return host.refusal!;

    const id = requestIdSchema.safeParse((await context.params).requestId);
    const view = id.success ? await readHostRequest(deps.db, host.hostAccountId, id.data) : null;
    return view ? json(view) : unavailable();
  };
}

const commandBody = z.object({
  operation: z.enum(HOST_REQUEST_OPERATIONS),
  expectedRevision: z.number().int().min(1).nullable().optional(),
  retryKey: z.string().min(1).max(200),
  input: z.unknown(),
});

export function createHostRequestCommandHandler(load: () => ChatRouteDependencies = chatDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: true });
    if (refused) return refused;

    const host = await authenticatedHost(deps, request);
    if (!host.hostAccountId) return host.refusal!;

    const id = requestIdSchema.safeParse((await context.params).requestId);
    const body = commandBody.safeParse(await request.json().catch(() => null));
    if (!id.success) return unavailable();
    if (!body.success) {
      return json({ error: { category: "invalid_input", message: COMMAND_ERROR_MESSAGES.invalid_input } }, 400);
    }

    const hostAccountId = host.hostAccountId;
    const outcome = await runCommand(
      { authenticate: async () => ({ id: hostAccountId, kind: "host_account" }), db: deps.db },
      hostRequestCommands()[body.data.operation],
      { expectedRevision: body.data.expectedRevision ?? null, input: body.data.input ?? {}, resourceId: id.data, retryKey: body.data.retryKey },
    );
    const view = await readHostRequest(deps.db, hostAccountId, id.data);

    return outcome.ok
      ? json({ request: view, result: outcome.result }, outcome.replayed ? 200 : 201)
      : json({ error: outcome.error, request: view }, COMMAND_STATUS[outcome.error.category]);
  };
}

// GET /api/host/workspace-requests/{requestId}/conversation: the account's own
// guest conversation of a request it sent, whatever its state, for as long as
// the account exists (guest-account-history D2). Only a request matched to the
// account by a verified Google subject or account session qualifies; any other
// ID answers the same 404. The stream is read once, never followed, and the
// conversation cannot be written to from here.
export function createSentRequestConversationHandler(load: () => ChatRouteDependencies = chatDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const host = await authenticatedHost(deps, request);
    if (!host.hostAccountId) return host.refusal!;

    const id = requestIdSchema.safeParse((await context.params).requestId);
    if (!id.success) return unavailable();

    const [match] = await deps.db<{ id: string }[]>`
      select r.id
      from app.requester_host_profiles p
      join app.requests r on r.id = p.request_id
      where p.request_id = ${id.data} and p.host_account_id = ${host.hostAccountId}
        and r.host_account_id <> ${host.hostAccountId} and r.state <> 'draft'
    `;
    if (!match) return unavailable();

    const url = new URL(request.url);
    url.searchParams.delete("follow");
    return guestEventsResponse(deps, { id: match.id, type: "requester_request" }, new Request(url, { signal: request.signal }));
  };
}

export function createSentRequestDetailsHandler(load: () => ChatRouteDependencies = chatDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const host = await authenticatedHost(deps, request);
    if (!host.hostAccountId) return host.refusal!;
    const id = requestIdSchema.safeParse((await context.params).requestId);
    if (!id.success) return unavailable();
    const view = await readSentRequestDetails(deps.db, host.hostAccountId, id.data);
    return view ? json(view) : unavailable();
  };
}

const sentCommandBody = commandBody.extend({ operation: z.enum(["booking.cancel", "request.agree", "request.withdraw"]) });
export function createSentRequestCommandHandler(load: () => ChatRouteDependencies = chatDependenciesFromEnvironment) {
  return async (request: Request, context: Context) => {
    const deps = load();
    const refused = crossSiteRefusal(request, deps, { json: true });
    if (refused) return refused;
    const host = await authenticatedHost(deps, request);
    if (!host.hostAccountId) return host.refusal!;
    const id = requestIdSchema.safeParse((await context.params).requestId);
    if (!id.success) return unavailable();
    const body = sentCommandBody.safeParse(await request.json().catch(() => null));
    if (!body.success) return json({ error: { category: "invalid_input", message: COMMAND_ERROR_MESSAGES.invalid_input } }, 400);
    const outcome = await runCommand(
      { authenticate: async () => ({ id: host.hostAccountId!, kind: "host_account" }), db: deps.db },
      (body.data.operation === "booking.cancel" ? cancelSentBookingCommand() : sentChangeDecisionCommand(body.data.operation === "request.agree")) as CommandDefinition<unknown, unknown>,
      { expectedRevision: body.data.expectedRevision ?? null, input: body.data.input ?? {}, resourceId: id.data, retryKey: body.data.retryKey },
    );
    const view = await readSentRequestDetails(deps.db, host.hostAccountId, id.data);
    return outcome.ok ? json({ request: view, result: outcome.result }, outcome.replayed ? 200 : 201)
      : json({ error: outcome.error, request: view }, COMMAND_STATUS[outcome.error.category]);
  };
}
