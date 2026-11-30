import { randomInt, randomUUID } from "node:crypto";
import type { Database } from "../../../lib/server/database";
import { bindingContext } from "../../../lib/server/imessage-links";
import { channelHash } from "../../../lib/server/photon-receiver";
import { type SmsGateConfig, smsGateConfig } from "../../../lib/server/sms-gate";
import { sealToken } from "../../../lib/server/token-encryption";
import { testTokenKey } from "./requests";

// Shared SMS fixtures (sms-channel tasks 3.2 to 3.4): the gateway's
// configuration against the stand-in, a fresh Korean number, the gateway's
// health, and an active host binding as linking leaves it.

export const TEST_SMS_NUMBER = "+821000000000";
export const TEST_SMS_WEBHOOK_KEY = "sms-webhook-test-key";

export function testSmsConfig(apiUrl: string, overrides: Partial<SmsGateConfig> = {}): SmsGateConfig {
  return {
    ...smsGateConfig({}),
    apiUrl,
    deviceId: "",
    number: TEST_SMS_NUMBER,
    password: "stand-in-password",
    username: "stand-in-user",
    webhookKey: TEST_SMS_WEBHOOK_KEY,
    ...overrides,
  };
}

// A national-format Korean mobile number, unique enough for one test run.
export function newSmsNumber() {
  return `+8210${String(randomInt(10_000_000, 99_999_999))}`;
}

export function smsSenderHash(number: string) {
  return channelHash(testTokenKey, "sms", "sender", number);
}

export async function setGatewaySeen(db: Database, minutesAgo: number) {
  await db`
    insert into app.sms_gateway_health (gateway, last_seen_at, device_id)
    values ('gateway', now() - make_interval(mins => ${minutesAgo}), 'fake-device')
    on conflict (gateway) do update set last_seen_at = excluded.last_seen_at
  `;
}

// An active SMS binding for a new host, with its consent record.
export async function smsBound(db: Database, number: string = newSmsNumber()) {
  const [host] = await db<{ id: string }[]>`insert into app.host_accounts default values returning id`;
  const id = randomUUID();
  await db`
    insert into app.imessage_bindings (id, channel, host_account_id, sender_hash, sender_ciphertext, space_ciphertext, sealed_key_id)
    values (${id}, 'sms', ${host!.id}, ${smsSenderHash(number)}, ${sealToken(testTokenKey, number, bindingContext(id)).ciphertext},
            ${sealToken(testTokenKey, number, bindingContext(id)).ciphertext}, ${testTokenKey.id})
  `;
  await db`
    insert into app.sms_consents (sender_hash, role, binding_id, consent_version, consented_at)
    values (${smsSenderHash(number)}, 'host', ${id}, 'test-v1', now())
  `;
  return { bindingId: id, hostAccountId: host!.id, number };
}
