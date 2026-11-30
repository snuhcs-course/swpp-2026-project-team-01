import { z } from "zod";
import type { ImessageStatus } from "../contracts/imessage";
import type { RequesterImessageStatus } from "../contracts/requester-imessage";
import type { AgentToolContext, AgentToolDependencies } from "./agent-tools";
import { channelUnavailable, commandError, runAsGrant } from "./agent-tools";
import type { CommandDefinition } from "./commands";
import type { Queryable } from "./database";
import type { LinkOptions } from "./imessage-links";
import { offeredWhatsappNumber, photonConfig } from "./photon";
import { telegramConfig } from "./telegram";
import { openToken, sealToken, type TokenKey } from "./token-encryption";
import { smsLinkNumber, withSmsHealth } from "./sms";

// A link names its attempt, except an SMS link (sms-channel design 5): no
// attempt may exist before the person ticks the consent box, so the token names
// the host or request and SMS, and the page creates the attempt on the tick.
const attemptPayload = z.object({ role: z.enum(["host", "requester"]), linkId: z.uuid() }).strict();
const smsPayload = z.object({ role: z.enum(["host", "requester"]), channel: z.literal("sms"), resourceId: z.uuid(), issuedAt: z.number().int().positive() }).strict();
const payload = z.union([attemptPayload, smsPayload]);
// How long an SMS link stays open before the box is ticked.
export const SMS_CONNECT_MINUTES = 60;
export function sealConnectLink(key: TokenKey, value: z.infer<typeof payload>) {
  const sealed = sealToken(key, JSON.stringify(payload.parse(value)), "connect-link");
  return `${sealed.keyId}.${sealed.ciphertext}`;
}
export function openConnectLink(keys: readonly TokenKey[], token: string) {
  try {
    const [keyId, ...parts] = token.split(".");
    return payload.parse(JSON.parse(openToken(keys, { keyId: keyId!, ciphertext: parts.join(".") }, "connect-link")));
  } catch {
    return null;
  }
}

export function linkOptions(deps: AgentToolDependencies): LinkOptions {
  if (deps.chatLinkOptions) return deps.chatLinkOptions;
  const key = deps.tokenKey();
  const photon = photonConfig();
  return { ...photon, whatsappNumber: offeredWhatsappNumber(photon), telegramUsername: telegramConfig().username, smsNumber: smsLinkNumber(), tokenKey: key, tokenKeys: [key], origin: deps.origin };
}

export function chatStatus(status: ImessageStatus | RequesterImessageStatus) {
  return {
    channel: "channel" in status ? status.channel : null,
    state: status.state === "linked" ? "linked" : ["pending", "fallback"].includes(status.state) ? "pending" : "none",
    sender: "sender" in status ? status.sender : null,
  };
}

export async function startAgentLink<Input>(context: AgentToolContext, command: CommandDefinition<Input, { linkId: string }>, resourceId: string,
  args: { channel: string; number?: string; retryKey: string }) {
  const { retryKey, ...input } = args;
  if (args.channel === "sms") {
    // Nothing is created yet: the page asks for consent first (guest-sms-channel).
    if (!(await withSmsHealth(context.deps.db, { sms: linkOptions(context.deps).smsNumber || null })).sms) return channelUnavailable();
    const issuedAt = Date.now();
    const token = sealConnectLink(linkOptions(context.deps).tokenKey, { channel: "sms", issuedAt, resourceId, role: context.access.role });
    return { ok: true as const, result: {
      linkUrl: `${context.deps.origin}/connect/link/${token}`, channel: "sms", expiresAt: new Date(issuedAt + SMS_CONNECT_MINUTES * 60_000).toISOString(),
      next: "Give the person this link. On that page they agree to texts, get a code and send it from their own phone, and it links as soon as it arrives. Nothing exists until they tick the box.",
    } };
  }
  const outcome = await runAsGrant(context, command, { input, resourceId, retryKey });
  if (!outcome.ok) return commandError(outcome.error);
  const [attempt] = await context.deps.db<{ expires_at: Date; channel: string }[]>`select expires_at, channel from app.imessage_links where id = ${outcome.result.linkId}`;
  const token = sealConnectLink(linkOptions(context.deps).tokenKey, { role: context.access.role, linkId: outcome.result.linkId });
  return { ok: true as const, result: {
    linkUrl: `${context.deps.origin}/connect/link/${token}`, channel: attempt!.channel, expiresAt: attempt!.expires_at.toISOString(),
    next: "Give the person this link. On that page they send a code from their own phone, and it links as soon as it arrives. They can unlink a wrong number from the app.",
  } };
}

// An open SMS link before its box is ticked, as the page shows it.
export function openSmsConnect(keys: readonly TokenKey[], token: string) {
  const value = openConnectLink(keys, token);
  if (!value || !("channel" in value) || Date.now() > value.issuedAt + SMS_CONNECT_MINUTES * 60_000) return null;
  return value;
}

export async function readConnectAttempt(q: Queryable, keys: readonly TokenKey[], token: string) {
  const value = openConnectLink(keys, token);
  if (!value) return null;
  if ("channel" in value && Date.now() > value.issuedAt + SMS_CONNECT_MINUTES * 60_000) return null;
  // An SMS link's attempt is the resource's pending SMS attempt made after the link.
  const [row] = "channel" in value
    ? await q<{ id: string; host_account_id: string | null; request_id: string | null }[]>`
        select id, host_account_id, request_id from app.imessage_links
        where channel = 'sms' and method = 'code' and expires_at > now() and state = 'pending'
          and created_at >= to_timestamp(${value.issuedAt / 1000})
          and (${value.role} = 'host' and host_account_id = ${value.resourceId} or ${value.role} = 'requester' and request_id = ${value.resourceId})
        order by created_at desc limit 1
      `
    : await q<{ id: string; host_account_id: string | null; request_id: string | null }[]>`
        select id, host_account_id, request_id from app.imessage_links
        where id = ${value.linkId} and method = 'code' and expires_at > now()
          and state = 'pending'
      `;
  if (!row || (value.role === "host" ? !row.host_account_id : !row.request_id)) return null;
  return { ...row, role: value.role };
}

// Whether the token's attempt has linked (link-on-code D1): the page then says
// so instead of calling the link closed. It names no sender.
export async function connectAttemptLinked(q: Queryable, keys: readonly TokenKey[], token: string) {
  const value = openConnectLink(keys, token);
  if (!value) return false;
  if ("channel" in value && Date.now() > value.issuedAt + SMS_CONNECT_MINUTES * 60_000) return false;
  const [row] = "channel" in value
    ? await q<{ id: string }[]>`
        select id from app.imessage_links
        where channel = 'sms' and method = 'code' and state = 'linked' and created_at >= to_timestamp(${value.issuedAt / 1000})
          and (${value.role} = 'host' and host_account_id = ${value.resourceId} or ${value.role} = 'requester' and request_id = ${value.resourceId})
        limit 1
      `
    : await q<{ id: string }[]>`
        select id from app.imessage_links
        where id = ${value.linkId} and method = 'code' and state = 'linked'
          and (${value.role} = 'host' and host_account_id is not null or ${value.role} = 'requester' and request_id is not null)
      `;
  return Boolean(row);
}

export const CLOSED_LINK = "This link is no longer open. Ask your agent to start again.";
