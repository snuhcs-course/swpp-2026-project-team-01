import { createHash } from "node:crypto";
import { database, type Database } from "./database";
import { storeReceipt } from "./photon-receiver";
import { applySmsDeliveryReport, recordSmsHeartbeat } from "./sms";
import {
  failureEndsBinding,
  MAX_SMSGATE_WEBHOOK_BYTES,
  parseSmsGateEvent,
  type SmsGateConfig,
  smsConfigured,
  smsGateConfig,
  SMSGATE_WEBHOOK_ID,
  verifySmsGateSignature,
} from "./sms-gate";
import { type TokenKey, tokenKeyFromEnvironment } from "./token-encryption";

// The SMS webhook receiver (sms-channel design 2, D3). agent/channels/sms.ts
// routes POST /sms/webhook here. In order:
//   1. the channel is configured (number, credentials and SMSGATE_WEBHOOK_KEY);
//      otherwise 404, as on /photon/webhook;
//   2. the body is at most 64 KB; otherwise 413;
//   3. X-Signature is the hex HMAC-SHA256 of the raw body followed by
//      X-Timestamp, within 300 seconds; otherwise 401, before the body is parsed;
//   4. an inbound text (sms:received, or mms:downloaded for a long text sent as
//      LMS) is stored as one receipt with its job before 200. The same event ID
//      with the same body answers 200 with no new job; with another body 409;
//   5. a delivery report annotates its outbox row and a heartbeat records the
//      gateway's health; everything else is acknowledged.
// A failure to store answers 500, so SMS Gate retries (for about two days).

export type SmsReceiverDependencies = {
  readonly db: Database;
  readonly tokenKey: TokenKey;
  readonly config: SmsGateConfig;
  readonly now?: () => number;
};

function dependenciesFromEnvironment(): SmsReceiverDependencies {
  return {
    config: smsGateConfig(),
    get db() {
      return database();
    },
    get tokenKey() {
      return tokenKeyFromEnvironment();
    },
  };
}

function answer(status: number) {
  return new Response(null, { headers: { "cache-control": "no-store" }, status });
}

async function readBody(request: Request) {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (length > MAX_SMSGATE_WEBHOOK_BYTES) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_SMSGATE_WEBHOOK_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function receiveSmsWebhook(request: Request, load: () => SmsReceiverDependencies = dependenciesFromEnvironment): Promise<Response> {
  const deps = load();
  if (!smsConfigured(deps.config)) return answer(404);

  const body = await readBody(request);
  if (body === null) return answer(413);

  const now = deps.now ? Math.floor(deps.now() / 1000) : undefined;
  if (!verifySmsGateSignature(deps.config.webhookKey, request.headers, body, now)) return answer(401);

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return answer(400);
  }

  const event = parseSmsGateEvent(payload, deps.config);
  if (!event) return answer(400);

  try {
    if (event.kind === "message") {
      const outcome = await storeReceipt(deps, SMSGATE_WEBHOOK_ID, event.message, createHash("sha256").update(body, "utf8").digest("hex"));
      return answer(outcome === "conflict" ? 409 : 200);
    }
    if (event.kind === "heartbeat") {
      // Only the configured phone's heartbeat counts, when its device ID is set.
      if (!deps.config.deviceId || deps.config.deviceId === event.deviceId) await recordSmsHeartbeat(deps.db, event.deviceId);
      return answer(200);
    }
    if (event.kind === "sent" || event.kind === "delivered" || event.kind === "failed") {
      await applySmsDeliveryReport(deps.db, event.kind === "failed" ? { ...event, reason: event.reason } : event, failureEndsBinding);
    }
  } catch {
    return answer(500);
  }
  return answer(200);
}
