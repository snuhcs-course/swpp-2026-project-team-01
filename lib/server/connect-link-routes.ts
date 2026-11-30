import { z } from "zod";
import type { ImessageStatus } from "../contracts/imessage";
import type { RequesterImessageStatus } from "../contracts/requester-imessage";
import { json } from "./chat-routes";
import { CommandError, runCommand, type CommandDefinition } from "./commands";
import { readConnectAttempt, CLOSED_LINK, connectAttemptLinked, openSmsConnect } from "./connect-link";
import { readHostStanding } from "./host-eligibility";
import { cancelImessageLinkCommand, createImessageLinkCommand, linkChannels, linkLockKey, lockHostLinking, readImessageStatus, SMS_CONSENT_INPUT } from "./imessage-links";
import { imessageRouteDependenciesFromEnvironment, type ImessageRouteDependencies } from "./imessage-routes";
import { createRequesterImessageLinkCommand, readRequesterImessageStatus, unlinkRequesterImessageCommand } from "./requester-imessage-links";
import { crossSiteRefusal, requestAppOrigin, unknownHost } from "./same-origin";
import { verifiedUserId } from "./supabase-auth";

// The code links as soon as it arrives (link-on-code D1), so the page moves from
// the open code straight to linked; nothing is confirmed here any more.
export type ConnectLinkView =
  | { state: "closed" }
  | { state: "sign_in" }
  | { state: "linked" }
  | { state: "open"; status: Extract<ImessageStatus | RequesterImessageStatus, { state: "pending" }> }
  // An SMS link before its box is ticked (sms-channel design 5): the consent
  // checkbox and Get my code, which creates the attempt.
  | { state: "consent"; channel: "sms" };

async function authorizedSms(deps: ImessageRouteDependencies, request: Request, token: string) {
  const sms = openSmsConnect(deps.tokenKeys, token);
  if (!sms) return null;
  if (sms.role === "host") {
    const user = await verifiedUserId(request, deps.auth);
    if (!user) return { state: "sign_in" as const };
    const host = await readHostStanding(deps.db, user);
    if (!host.eligible || host.hostAccountId !== sms.resourceId) return { state: "closed" as const };
  }
  return { sms, state: "consent" as const };
}

async function authorized(deps: ImessageRouteDependencies, request: Request, token: string) {
  const attempt = await readConnectAttempt(deps.db, deps.tokenKeys, token);
  if (!attempt) return (await authorizedSms(deps, request, token)) ?? { state: "closed" as const };
  if (attempt.role === "host") {
    const user = await verifiedUserId(request, deps.auth);
    if (!user) return { state: "sign_in" as const };
    const host = await readHostStanding(deps.db, user);
    if (!host.eligible || host.hostAccountId !== attempt.host_account_id) return { state: "closed" as const };
  }
  return { state: "open" as const, attempt };
}

export async function readConnectLink(deps: ImessageRouteDependencies, request: Request, token: string): Promise<ConnectLinkView> {
  const access = await authorized(deps, request, token);
  if (access.state === "closed" && (await connectAttemptLinked(deps.db, deps.tokenKeys, token))) return { state: "linked" as const };
  if (access.state === "consent") {
    if (await connectAttemptLinked(deps.db, deps.tokenKeys, token)) return { state: "linked" as const };
    return { channel: "sms" as const, state: "consent" as const };
  }
  if (access.state !== "open") return access;
  // Serialize against replacement so this token never shows another attempt's code.
  return await deps.db.begin(async tx => {
    const attempt = access.attempt;
    await tx`select pg_advisory_xact_lock(hashtextextended(${linkLockKey({ ...attempt, starter_hash: null })}, 0))`;
    if (!(await readConnectAttempt(tx, deps.tokenKeys, token))) return { state: "closed" as const };
    const status = attempt.role === "host"
      ? await readImessageStatus(tx, deps.tokenKeys, attempt.host_account_id!, linkChannels(deps))
      : await readRequesterImessageStatus(tx, deps.tokenKeys, attempt.request_id!, deps.lineNumber, deps.whatsappNumber, deps.telegramUsername, deps.smsNumber);
    if (status.state !== "pending") return { state: "closed" as const };
    return { state: "open" as const, status };
  });
}

const bodySchema = z.union([
  z.object({ action: z.literal("cancel"), retryKey: z.string().min(8).max(200) }).strict(),
  // Get my code on an SMS link, with the consent the box gave.
  z.object({ action: z.literal("start"), consentVersion: SMS_CONSENT_INPUT, retryKey: z.string().min(8).max(200) }).strict(),
]);
export function createConnectLinkHandler(load: () => ImessageRouteDependencies = imessageRouteDependenciesFromEnvironment) {
  return async (request: Request, token: string) => {
    const deps = load();
    const origin = requestAppOrigin(request, deps);
    if (!origin) return unknownHost();
    if (request.method === "GET") return json(await readConnectLink(deps, request, token));
    if (request.method !== "POST") return new Response(null, { status: 405, headers: { allow: "GET, POST" } });
    const refused = crossSiteRefusal(request, deps, { json: true });
    if (refused) return refused;
    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return json({ error: "Invalid input." }, 400);
    const access = await authorized(deps, request, token);
    if (access.state === "consent" && parsed.data.action === "start") {
      const { sms } = access;
      const options = { ...deps, origin: deps.appOrigin, smsNumber: deps.smsNumber };
      const command = sms.role === "host" ? createImessageLinkCommand(options) : createRequesterImessageLinkCommand(options);
      const outcome = await runCommand(
        { db: deps.db, authenticate: async () => ({ id: sms.resourceId, kind: sms.role === "host" ? "host_account" : "requester_request" }) },
        command as CommandDefinition<{ channel: "sms"; consentVersion: string }, { linkId: string }>,
        { input: { channel: "sms", consentVersion: parsed.data.consentVersion }, resourceId: sms.resourceId, retryKey: `connect-link:sms:${sms.issuedAt}:${parsed.data.retryKey}` },
      );
      return outcome.ok ? json(await readConnectLink(deps, request, token), 201) : json({ error: outcome.error.message }, outcome.error.category === "invalid_input" ? 400 : 409);
    }
    // A repeated Get my code finds the attempt the first one made.
    if (access.state === "open" && parsed.data.action === "start") return json(await readConnectLink(deps, request, token));
    if (access.state !== "open" || parsed.data.action !== "cancel") return json({ error: CLOSED_LINK }, 410);
    const { attempt } = access;
    const { retryKey } = parsed.data;
    const resourceId = (attempt.role === "host" ? attempt.host_account_id : attempt.request_id)!;
    async function execute<Input, Result>(command: CommandDefinition<Input, Result>, input: Input) {
      const guarded: CommandDefinition<Input, Result> = {
        ...command,
        async run(tx, context) {
          if (attempt.role === "host") await lockHostLinking(tx, resourceId);
          else {
            await tx`select id from app.requests where id = ${resourceId} for update`;
            await tx`select pg_advisory_xact_lock(hashtextextended(${linkLockKey({ ...attempt, starter_hash: null })}, 0))`;
          }
          if (!(await readConnectAttempt(tx, deps.tokenKeys, token))) throw new CommandError("stale_revision");
          return command.run(tx, context);
        },
      };
      return runCommand({ db: deps.db, authenticate: async () => ({ kind: attempt.role === "host" ? "host_account" : "requester_request", id: resourceId }) }, guarded, {
        input, resourceId, retryKey: `connect-link:${attempt.id}:${retryKey}`,
      });
    }
    const outcome = attempt.role === "host"
      ? await execute(cancelImessageLinkCommand, {})
      : await execute(unlinkRequesterImessageCommand, { pendingOnly: true });
    return outcome.ok ? json({ state: "closed", message: CLOSED_LINK }) : json({ error: outcome.error.message }, 409);
  };
}
