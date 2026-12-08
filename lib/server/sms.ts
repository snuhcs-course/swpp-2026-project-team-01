import { z } from "zod";
import { type MessagingChannel, SMS_GATEWAY_STALE_MINUTES, smsGatewayHealthy } from "../contracts/messaging-channel";
import { SMS_CONSENT_VERSION } from "../contracts/sms-consent";
import { CommandError } from "./commands";
import type { Database, Queryable, Transaction } from "./database";
import { type SmsGateConfig, smsConfigured, smsGateConfig } from "./sms-gate";
import { type OutboxStageRow, reportOutboxStages } from "./outbox-analytics";

// The SMS channel's records beside SMS Gate (sms-channel design 4, 9 and 11):
// the gateway phone's health, the number the screens may offer, the limits,
// and the consent record a binding's end closes.

type Environment = Readonly<Record<string, string | undefined>>;

function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value?.trim());
  return value?.trim() && Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

// SMS_GATEWAY_STALE_MINUTES (D16), SMS_DAILY_LIMIT per recipient in any 24
// hours, the limit notice included, and SMS_PHONE_HOURLY_LIMIT for the phone (D12).
export function smsLimits(env: Environment = process.env) {
  return {
    dailyPerRecipient: positiveInteger(env.SMS_DAILY_LIMIT, 40),
    hourlyPerPhone: positiveInteger(env.SMS_PHONE_HOURLY_LIMIT, 100),
    staleMinutes: positiveInteger(env.SMS_GATEWAY_STALE_MINUTES, SMS_GATEWAY_STALE_MINUTES),
  };
}

export type SmsGatewayHealth = { readonly lastSeenAt: Date | null; readonly healthy: boolean };

export async function readSmsGatewayHealth(q: Queryable, env: Environment = process.env, now: Date = new Date()): Promise<SmsGatewayHealth> {
  const [row] = await q<{ last_seen_at: Date }[]>`select last_seen_at from app.sms_gateway_health where gateway = 'gateway'`;
  const lastSeenAt = row?.last_seen_at ?? null;
  return { healthy: smsGatewayHealthy(lastSeenAt, now, smsLimits(env).staleMinutes), lastSeenAt };
}

// The SMS number the screens may offer (ConfiguredChannels.sms): set only
// while the channel is configured and the gateway is healthy, so a stale phone
// is offered nowhere (D16). Existing bindings are unaffected.
export async function offeredSmsNumber(q: Queryable, config: SmsGateConfig = smsGateConfig(), env: Environment = process.env) {
  if (!smsConfigured(config)) return null;
  return (await readSmsGatewayHealth(q, env)).healthy ? config.number : null;
}

// The SMS number a deployment links to (LinkOptions.smsNumber): the gateway's
// number once the channel is configured, else "".
export function smsLinkNumber(config: SmsGateConfig = smsGateConfig()) {
  return smsConfigured(config) ? config.number : "";
}

// The channels a screen may offer: SMS is left out while its gateway is stale
// (D16), whatever the configuration says.
export async function withSmsHealth<Channels extends { readonly sms?: string | null }>(q: Queryable, channels: Channels, env: Environment = process.env): Promise<Channels> {
  if (!channels.sms || (await readSmsGatewayHealth(q, env)).healthy) return channels;
  const { sms: _stale, ...rest } = channels;
  return rest as Channels;
}

// The phone's heartbeat (system:ping or app:started). Parked sends become due
// at once, so a gateway that comes back drains its queue under the caps.
export async function recordSmsHeartbeat(db: Database, deviceId: string) {
  await db.begin(async (tx) => {
    await tx`
      insert into app.sms_gateway_health (gateway, last_seen_at, device_id) values ('gateway', now(), ${deviceId})
      on conflict (gateway) do update set last_seen_at = now(), device_id = excluded.device_id
    `;
    await releaseParkedSms(tx);
  });
}

// A send parked for a stale gateway or the phone cap spends no attempt (design
// 9); its job waits with a run time this marks, and a heartbeat makes it due.
export const SMS_PARKED = "sms_parked";

export async function releaseParkedSms(tx: Transaction | Database) {
  await tx`
    update app.jobs j set run_after = now(), updated_at = now()
    from app.imessage_outbox o
    where o.channel = 'sms' and o.state = 'queued' and o.failure_category = ${SMS_PARKED}
      and j.kind = 'imessage_send' and j.state = 'pending' and j.payload ->> 'outboxId' = o.id::text and j.run_after > now()
  `;
}

export type SmsConsentEnd = "unlinked" | "opted_out" | "replaced" | "failed" | "ended";

// Closes the open consent records of a sender's SMS bindings with the reason
// the caller knows (opted_out, failed), before the binding itself ends; the
// triggers on the binding tables close any still open with unlinked, replaced
// or ended (design 4).
export async function closeSmsConsents(tx: Transaction, senderHash: string, reason: SmsConsentEnd) {
  await tx`
    update app.sms_consents set ended_at = now(), ended_reason = ${reason}
    where sender_hash = ${senderHash} and ended_at is null
  `;
}

// Ends every active SMS binding of a sender, host and guest alike, and
// suppresses what is still queued for them (an opt-out, D9, or a failure that
// says the number cannot receive SMS, design 8). Returns how many ended.
export async function endSmsBindings(tx: Transaction, senderHash: string, reason: "opted_out" | "failed") {
  await closeSmsConsents(tx, senderHash, reason);
  const hosts = await tx<{ id: string }[]>`
    update app.imessage_bindings set state = 'unlinked', ended_at = now(), sender_ciphertext = null, space_ciphertext = null
    where channel = 'sms' and sender_hash = ${senderHash} and state = 'active'
    returning id
  `;
  const guests = await tx<{ id: string }[]>`
    update app.requester_imessage_bindings set state = 'unlinked', ended_at = now(), sender_ciphertext = null, space_ciphertext = null
    where channel = 'sms' and sender_hash = ${senderHash} and state = 'active'
    returning id
  `;
  const hostIds = hosts.map((row) => row.id);
  const guestIds = guests.map((row) => row.id);
  if (hostIds.length || guestIds.length) {
    reportOutboxStages(
      tx,
      await tx<OutboxStageRow[]>`
        update app.imessage_outbox
        set state = 'suppressed', failure_category = 'unlinked', recipient_ciphertext = null, text_ciphertext = null, completed_at = now(), updated_at = now()
        where state in ('waiting', 'queued')
          and (binding_id = any(${hostIds}::uuid[]) or requester_binding_id = any(${guestIds}::uuid[]))
        returning channel, kind, state, failure_category
      `,
    );
  }
  return hostIds.length + guestIds.length;
}

// A delivery report on one of our sends (design 8): it annotates an accepted
// or uncertain SMS row and never resends; a report for a row still dispatching
// is dropped. A failure whose reason says the number cannot receive SMS ends
// that sender's SMS bindings.
export async function applySmsDeliveryReport(
  db: Database,
  report: { readonly kind: "sent" | "delivered" | "failed"; readonly outboxId: string; readonly at: Date | null; readonly reason?: string },
  endsBinding: (reason: string) => boolean,
) {
  if (report.kind === "sent") return;
  await db.begin(async (tx) => {
    // The first report of each kind is reported to analytics as a stage.
    if (report.kind === "delivered") {
      const [delivered] = await tx<{ kind: string; first: boolean }[]>`
        update app.imessage_outbox o set delivered_at = coalesce(o.delivered_at, ${report.at ?? new Date()}), updated_at = now()
        from (select id, delivered_at from app.imessage_outbox where id = ${report.outboxId}) earlier
        where o.id = earlier.id and o.channel = 'sms' and o.state in ('accepted', 'uncertain')
        returning o.kind, earlier.delivered_at is null as first
      `;
      if (delivered?.first) reportOutboxStages(tx, [{ channel: "sms", failure_category: null, kind: delivered.kind, state: "delivered" }]);
      return;
    }
    const [row] = await tx<{ recipient_hash: string; kind: string; first: boolean }[]>`
      update app.imessage_outbox o set delivery_failure = coalesce(o.delivery_failure, ${report.reason ?? "unknown"}), updated_at = now()
      from (select id, delivery_failure from app.imessage_outbox where id = ${report.outboxId}) earlier
      where o.id = earlier.id and o.channel = 'sms' and o.state in ('accepted', 'uncertain')
      returning o.recipient_hash, o.kind, earlier.delivery_failure is null as first
    `;
    // The reason is the gateway's text, so only the stage is reported.
    if (row?.first) reportOutboxStages(tx, [{ channel: "sms", failure_category: null, kind: row.kind, state: "delivery_failed" }]);
    if (row && report.reason && endsBinding(report.reason)) await endSmsBindings(tx, row.recipient_hash, "failed");
  });
}

export const SMS_CONSENT_INPUT = z.string().trim().min(1).max(40);

// An SMS attempt's consent (sms-channel D6): the current text's version, and
// the time the service received the request. Any other version is refused, and
// a stale gateway makes SMS unavailable for new links (D16). Null for every
// other channel.
export async function smsConsentOf(q: Queryable, channel: MessagingChannel, version: string | undefined) {
  if (channel !== "sms") return null;
  if (version !== SMS_CONSENT_VERSION) throw new CommandError("invalid_input");
  if (!(await readSmsGatewayHealth(q)).healthy) throw new CommandError("unavailable_configuration");
  const [row] = await q<{ at: Date }[]>`select now() as at`;
  return { at: row!.at, version };
}

// Writes the consent record of a new SMS binding from its attempt's consent
// (design 4, D15): the sender hash, host or guest, version and time, no number.
export async function recordSmsConsent(tx: Transaction, role: "host" | "guest", bindingId: string, senderHash: string, linkId: string | null) {
  if (linkId) {
    await tx`
      insert into app.sms_consents (sender_hash, role, binding_id, consent_version, consented_at)
      select ${senderHash}, ${role}, ${bindingId}, sms_consent_version, sms_consent_at
      from app.imessage_links where id = ${linkId} and channel = 'sms' and sms_consent_version is not null
      on conflict (role, binding_id) do nothing
    `;
    return;
  }
  // A guest binding to the host's own SMS conversation carries that conversation's consent.
  await tx`
    insert into app.sms_consents (sender_hash, role, binding_id, consent_version, consented_at)
    select ${senderHash}, ${role}, ${bindingId}, consent_version, consented_at
    from app.sms_consents where sender_hash = ${senderHash} and role = 'host' and ended_at is null
    order by consented_at desc limit 1
    on conflict (role, binding_id) do nothing
  `;
}

