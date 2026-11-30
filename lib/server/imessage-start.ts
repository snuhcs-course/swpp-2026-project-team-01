import { randomBytes } from "node:crypto";
import { parseCookieHeader } from "@supabase/ssr";
import type { ImessageStartStatus } from "../contracts/imessage";
import { configuredChannels, type MessagingChannel } from "../contracts/messaging-channel";
import { CommandError } from "./commands";
import type { Database, Queryable } from "./database";
import { generateLinkCode, hashLinkCode } from "./email-links";
import { readReceivedContinuation } from "./imessage-continuation";
import {
  attemptLineNumber,
  attemptMessage,
  type BindOptions,
  bindReceivedAttempt,
  codeContext,
  endOpenAttempts,
  IMESSAGE_LINK_LIMITS,
  linkChannels,
  smsConsentOf,
  linkLockKey,
  lockHostLinking,
  senderContext,
  shownSender,
} from "./imessage-links";
import type { PhotonRegistrar } from "./photon";
import { imessageHash } from "./photon-receiver";
import { openToken, sealToken, type TokenKey } from "./token-encryption";
import { withSmsHealth } from "./sms";

// The iMessage start on the public page (host-imessage-channel D15): a visitor
// who is not signed in gets the same one-time FMAT- code and Messages deep link as
// the card, so the first message is theirs. The attempt has no host: it belongs
// to this browser through an HttpOnly cookie whose value only this browser holds
// (the database keeps its keyed hash), and the receipt job records the sender as
// for any attempt. Signing in with Google in the same browser gives the open
// attempt to the host (claimStartedLink); a sender that already arrived is bound
// then (link-on-code D3), and a code still pending binds when it arrives, so a
// sender is only bound to a host who signed in in the browser that showed the
// code, or from the sign-in link Thyme sent that sender (D19).
// The start also links WhatsApp (/?flow=whatsapp, host-whatsapp-channel D7): the
// attempt records its channel, and the bounds count both channels together.
// Telegram starts the same way (/?flow=telegram, host-telegram-channel D7): the
// page opens the telegram.me start link, and the sender is shown by their Telegram name.

export const START_COOKIE = "fmat_imessage_start";
const START_COOKIE_SECONDS = 30 * 60;

// Starts per source address, and across the service, per rolling hour.
// Hotfix 2026-11-23: no bound counts a network (source) address any more. People on one
// shared network (a campus, an office or a carrier NAT) present one address, so a
// per-address bound blocked them all at once.
export const IMESSAGE_START_LIMITS: { readonly perSourceHour: number; readonly serviceHour: number } = {
  perSourceHour: Number.POSITIVE_INFINITY,
  serviceHour: 100,
};

export type StartOptions = {
  readonly tokenKey: TokenKey;
  readonly tokenKeys: readonly TokenKey[];
  readonly lineNumber: string;
  readonly whatsappNumber?: string;
  readonly telegramUsername?: string;
  readonly smsNumber?: string;
  readonly limits?: Partial<typeof IMESSAGE_START_LIMITS>;
  // Registers the entered number with Photon; the deployment's by default.
  readonly registrar?: PhotonRegistrar;
};

export function startCookie(value: string, origin: string, maxAge: number) {
  const secure = origin.startsWith("https:") ? "; Secure" : "";
  return `${START_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

// The browser's cookie for a start, keeping the secret it already holds, renewed.
export function startCookieFor(origin: string, kept: string | null) {
  const secret = kept ?? randomBytes(32).toString("base64url");
  return { header: startCookie(secret, origin, START_COOKIE_SECONDS), secret };
}

export function clearStartCookie(origin: string) {
  return startCookie("", origin, 0);
}

export function startSecretOf(request: Request) {
  const value = parseCookieHeader(request.headers.get("cookie") ?? "").find((cookie) => cookie.name === START_COOKIE)?.value;
  return value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : null;
}

function starterHash(key: TokenKey, secret: string) {
  return imessageHash(key, "starter", secret);
}

// Creates this browser's attempt, ending its earlier open one. The source and
// service bounds count every start in the last hour, claimed or not. An
// iMessage or WhatsApp start registers the entered number first
// (imessage-number-registration D1, guest-whatsapp-link D3).
export async function startImessageLink(
  db: Database,
  options: StartOptions,
  secret: string,
  source: string,
  channel: MessagingChannel = "imessage",
  number = "",
  consentVersion?: string,
) {
  if (!linkChannels(options)[channel]) throw new CommandError("unavailable_configuration");
  // The SMS start shows the same consent gate before any code (sms-channel design 5).
  const consent = await smsConsentOf(db, channel, consentVersion);
  const limits = { ...IMESSAGE_START_LIMITS, ...options.limits };
  const starter = starterHash(options.tokenKey, secret);

  await db.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(hashtextextended(${`app.imessage_start_source:${source}`}, 0))`;
    await tx`select pg_advisory_xact_lock(hashtextextended(${linkLockKey({ host_account_id: null, starter_hash: starter })}, 0))`;

    const [counts] = await tx<{ source: number; service: number }[]>`
      select count(*) filter (where source_hash = ${source})::int as source, count(*)::int as service
      from app.imessage_links where source_hash is not null and created_at > now() - interval '1 hour'
    `;
    if (counts!.source >= limits.perSourceHour || counts!.service >= limits.serviceHour) throw new CommandError("rate_limited");

    const lineNumber = await attemptLineNumber(options.registrar, channel, number);

    await tx`
      update app.imessage_links
      set state = 'voided', ended_at = now(), code_ciphertext = null, sender_ciphertext = null, space_ciphertext = null
      where starter_hash = ${starter} and host_account_id is null and state in ('pending', 'received')
    `;

    const code = generateLinkCode();
    const [row] = await tx<{ id: string }[]>`select gen_random_uuid() as id`;
    const sealed = sealToken(options.tokenKey, code, codeContext(row!.id));
    await tx`
      insert into app.imessage_links
        (id, channel, method, starter_hash, source_hash, code_hash, code_ciphertext, sealed_key_id, line_number, expires_at, sms_consent_version, sms_consent_at)
      values (${row!.id}, ${channel}, 'code', ${starter}, ${source}, ${hashLinkCode(code)}, ${sealed.ciphertext}, ${sealed.keyId}, ${lineNumber},
              now() + make_interval(mins => ${IMESSAGE_LINK_LIMITS.validMinutes}), ${consent?.version ?? null}, ${consent ? consent.at : null})
    `;
  });
}

// What this browser's open attempt shows: the code to send, or the masked sender.
export async function readStartStatus(db: Queryable, options: StartOptions, secret: string | null): Promise<ImessageStartStatus> {
  const channels = await withSmsHealth(db, linkChannels(options));
  if (configuredChannels(channels).length === 0) return { state: "unavailable" };
  const none = { channels, lineNumber: channels.imessage ?? "", state: "none" } as const;
  if (!secret) return none;

  const [link] = await db<
    {
      id: string;
      channel: MessagingChannel;
      state: "pending" | "received";
      code_ciphertext: string | null;
      sealed_key_id: string | null;
      sender_ciphertext: string | null;
      sender_name_ciphertext: string | null;
      sender_key_id: string | null;
      expires_at: Date;
      confirm_by: Date | null;
      line_number: string | null;
    }[]
  >`
    select id, channel, state, code_ciphertext, sealed_key_id, sender_ciphertext, sender_name_ciphertext, sender_key_id, expires_at, confirm_by,
           line_number
    from app.imessage_links
    where starter_hash = ${starterHash(options.tokenKey, secret)} and host_account_id is null
      and ((state = 'pending' and expires_at > now()) or (state = 'received' and confirm_by > now()))
  `;
  if (!link) return none;
  const shared = { channel: link.channel, channels, lineNumber: link.line_number ?? channels[link.channel] ?? "" };

  try {
    if (link.state === "received") {
      const sender = openToken(options.tokenKeys, { ciphertext: link.sender_ciphertext!, keyId: link.sender_key_id! }, senderContext(link.id));
      const shown = shownSender(options.tokenKeys, { ...link, sealed_key_id: link.sender_key_id! }, senderContext(link.id), sender);
      return { ...shared, confirmBy: link.confirm_by!.toISOString(), sender: shown, state: "received" };
    }
    const code = openToken(options.tokenKeys, { ciphertext: link.code_ciphertext!, keyId: link.sealed_key_id! }, codeContext(link.id));
    return { ...shared, code, expiresAt: link.expires_at.toISOString(), message: attemptMessage(link.channel, code), state: "pending" };
  } catch {
    // Sealed under a key the service no longer holds: start again.
    return none;
  }
}

// The sign-in callback's side: gives this browser's open attempt to the host who
// just signed in, ending the host's own open attempt, and binds its sender if
// the code already arrived (link-on-code D3). Returns whether an attempt was
// claimed and not voided (its sender linked to another host meanwhile); a host
// who is not active claims nothing.
export async function claimStartedLink(db: Database, options: BindOptions, hostAccountId: string, secret: string) {
  const starter = starterHash(options.tokenKey, secret);

  return (await db.begin(async (tx) => {
    try {
      await lockHostLinking(tx, hostAccountId);
    } catch (error) {
      if (error instanceof CommandError) return false;
      throw error;
    }
    await tx`select pg_advisory_xact_lock(hashtextextended(${linkLockKey({ host_account_id: null, starter_hash: starter })}, 0))`;

    const [link] = await tx<{ id: string }[]>`
      select id from app.imessage_links
      where starter_hash = ${starter} and host_account_id is null
        and ((state = 'pending' and expires_at > now()) or (state = 'received' and confirm_by > now()))
      for update
    `;
    if (!link) return false;

    await endOpenAttempts(tx, hostAccountId, "voided");
    await tx`update app.imessage_links set host_account_id = ${hostAccountId} where id = ${link.id}`;
    return (await bindReceivedAttempt(tx, options, hostAccountId, link.id)) !== "voided";
  })) as boolean;
}

// The Google callback's side of the sign-in link in Thyme's reply (D19): the
// attempt it names moves to the signed-in host and its sender is bound, as
// claimStartedLink does for this browser's attempt, unless another host already
// holds it. Another browser's starter cookie for the same attempt then finds it
// linked and claims nothing.
export async function claimContinuedLink(db: Database, options: BindOptions, hostAccountId: string, token: string) {
  const tokenKey = options.tokenKey;
  return (await db.begin(async (tx) => {
    try {
      await lockHostLinking(tx, hostAccountId);
    } catch (error) {
      if (error instanceof CommandError) return false;
      throw error;
    }
    const named = await readReceivedContinuation(tx, tokenKey, token);
    if (!named || (named.host_account_id !== null && named.host_account_id !== hostAccountId)) return false;
    await tx`select pg_advisory_xact_lock(hashtextextended(${linkLockKey(named)}, 0))`;

    // Read again under the attempt's lock: a code arriving or a confirmation may have changed it.
    const link = await readReceivedContinuation(tx, tokenKey, token);
    if (!link || (link.host_account_id !== null && link.host_account_id !== hostAccountId)) return false;

    if (link.host_account_id === null) await endOpenAttempts(tx, hostAccountId, "voided");
    await tx`update app.imessage_links set host_account_id = ${hostAccountId} where id = ${link.id}`;
    return (await bindReceivedAttempt(tx, options, hostAccountId, link.id)) !== "voided";
  })) as boolean;
}
