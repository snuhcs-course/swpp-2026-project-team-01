import { randomUUID } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { smsGateSignature } from "../../../lib/server/sms-gate";

// A loopback stand-in for SMS Gate's cloud API (sms-channel task 3.3), so
// tests and local runs drive the real client, outbox and webhook script with
// SMSGATE_API_URL pointed here. It answers:
//   - POST /3rdparty/v1/message with 202 { id, state: "Pending" }, keeping our id,
//     and records each message, SMS or text-only MMS, with the Basic
//     credentials it named;
//   - GET and POST /3rdparty/v1/webhooks, keeping the registrations.
// The next send can be told to answer a status (400 with a message, 401, 429,
// 5xx) or to drop its answer after recording it. smsGateEvents builds signed
// webhook deliveries for sms:received, mms:downloaded, sent, delivered,
// failed, system:ping and app:started.

export type FakeSmsMessage = {
  readonly id: string;
  readonly kind: "sms" | "mms";
  readonly text: string;
  readonly phoneNumbers: readonly string[];
  readonly withDeliveryReport: boolean;
  readonly isEncrypted: boolean;
  readonly authorization: string | null;
};

export type FakeSmsGateBehavior = "drop" | { readonly status: number; readonly message?: string };

export type FakeSmsGate = {
  readonly baseUrl: string;
  readonly messages: FakeSmsMessage[];
  readonly webhooks: { id: string; url: string; event: string }[];
  next(behavior: FakeSmsGateBehavior): void;
  close(): Promise<void>;
};

function json(response: ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

export async function startFakeSmsGate(options: { readonly port?: number } = {}): Promise<FakeSmsGate> {
  const messages: FakeSmsMessage[] = [];
  const webhooks: { id: string; url: string; event: string }[] = [];
  const queue: FakeSmsGateBehavior[] = [];

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (request.url === "/health") return json(response, 200, { status: "ok" });
      const authorization = request.headers.authorization ?? null;
      if (!authorization?.startsWith("Basic ")) return json(response, 401, { message: "Unauthorized" });

      if (request.url === "/3rdparty/v1/webhooks" && request.method === "GET") return json(response, 200, webhooks);
      if (request.url === "/3rdparty/v1/webhooks" && request.method === "POST") {
        const body = JSON.parse(raw || "{}") as { url?: string; event?: string };
        if (!body.url || !body.event) return json(response, 400, { message: "url and event are required" });
        const hook = { event: body.event, id: randomUUID(), url: body.url };
        webhooks.push(hook);
        return json(response, 201, hook);
      }
      if (request.url === "/3rdparty/v1/message" && request.method === "POST") {
        const body = JSON.parse(raw || "{}") as {
          id?: string;
          textMessage?: { text?: string };
          mmsMessage?: { text?: string };
          phoneNumbers?: string[];
          withDeliveryReport?: boolean;
          isEncrypted?: boolean;
        };
        const id = body.id ?? randomUUID();
        if (body.textMessage && body.mmsMessage) return json(response, 400, { message: "only one of textMessage and mmsMessage" });
        messages.push({
          authorization,
          id,
          isEncrypted: body.isEncrypted === true,
          kind: body.mmsMessage ? "mms" : "sms",
          phoneNumbers: body.phoneNumbers ?? [],
          text: body.mmsMessage?.text ?? body.textMessage?.text ?? "",
          withDeliveryReport: body.withDeliveryReport === true,
        });
        const behavior = queue.shift();
        if (behavior === "drop") {
          request.socket.destroy();
          return;
        }
        if (behavior) return json(response, behavior.status, { message: behavior.message ?? "refused" });
        return json(response, 202, { id, state: "Pending" });
      }
      json(response, 404, { message: "Not found" });
    });
  });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    messages,
    next: (behavior) => queue.push(behavior),
    webhooks,
  };
}

// A signed SMS Gate webhook delivery, as the phone posts it.
export function signedSmsGateRequest(url: string, key: string, event: unknown, timestamp: number = Math.floor(Date.now() / 1000)) {
  const body = JSON.stringify(event);
  const stamp = String(timestamp);
  return new Request(url, {
    body,
    headers: { "content-type": "application/json", "x-signature": smsGateSignature(key, body, stamp), "x-timestamp": stamp },
    method: "POST",
  });
}

const DEVICE = "fake-device";

// The events the phone sends, shaped as the 2026-11-30 spike recorded them.
export const smsGateEvents = {
  received: (options: { readonly id?: string; readonly sender: string; readonly message: string; readonly recipient?: string | null }) => ({
    deviceId: DEVICE,
    event: "sms:received",
    id: options.id ?? randomUUID().replaceAll("-", ""),
    payload: {
      message: options.message,
      messageId: "1",
      receivedAt: new Date().toISOString(),
      recipient: options.recipient === undefined ? null : options.recipient,
      sender: options.sender,
      simNumber: 1,
    },
    webhookId: "hook",
  }),
  downloaded: (options: { readonly id?: string; readonly sender: string; readonly body: string | null; readonly recipient?: string | null }) => ({
    deviceId: DEVICE,
    event: "mms:downloaded",
    id: options.id ?? randomUUID().replaceAll("-", ""),
    payload: {
      attachments: [],
      body: options.body,
      messageId: "2",
      receivedAt: new Date().toISOString(),
      recipient: options.recipient === undefined ? null : options.recipient,
      sender: options.sender,
      subject: "제목없음",
    },
    webhookId: "hook",
  }),
  sent: (outboxId: string) => ({ deviceId: DEVICE, event: "sms:sent", id: randomUUID(), payload: { messageId: outboxId, partsCount: 1, sentAt: new Date().toISOString() }, webhookId: "hook" }),
  delivered: (outboxId: string) => ({ deviceId: DEVICE, event: "sms:delivered", id: randomUUID(), payload: { deliveredAt: new Date().toISOString(), messageId: outboxId }, webhookId: "hook" }),
  failed: (outboxId: string, reason: string) => ({ deviceId: DEVICE, event: "sms:failed", id: randomUUID(), payload: { failedAt: new Date().toISOString(), messageId: outboxId, reason }, webhookId: "hook" }),
  ping: (deviceId: string = DEVICE) => ({ deviceId, event: "system:ping", id: randomUUID(), payload: { health: { status: "pass" } }, webhookId: "hook" }),
  started: (deviceId: string = DEVICE) => ({ deviceId, event: "app:started", id: randomUUID(), payload: {}, webhookId: "hook" }),
};

export const FAKE_SMS_DEVICE = DEVICE;
