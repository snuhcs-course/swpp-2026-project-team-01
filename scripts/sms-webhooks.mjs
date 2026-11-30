// `npm run sms:webhooks [-- --origin https://findmeatime.com]`: registers the
// SMS gateway phone's webhooks (sms-channel design 1, task 3.0). An operator
// step, like registering the Telegram webhook. In order:
//   1. GET /3rdparty/v1/webhooks lists the registrations;
//   2. POST /3rdparty/v1/webhooks registers {origin}/sms/webhook once for each
//      of the seven events the service uses that is not registered yet, so a
//      second run changes nothing;
//   3. the registrations are listed again, and the operator is reminded that
//      the phone loads them only after its service is stopped and started.
// It refuses any origin but the production host, so no preview, staging or
// local URL ever receives the phone's texts, and an SMSGATE_API_URL that is
// neither SMS Gate's cloud nor a loopback stand-in. The credentials come from
// SMSGATE_USERNAME and SMSGATE_PASSWORD and are never printed.
import { pathToFileURL } from "node:url";

export const PRODUCTION_ORIGIN = "https://findmeatime.com";
export const SMSGATE_API = "https://api.sms-gate.app";
export const EVENTS = ["sms:received", "mms:downloaded", "sms:sent", "sms:delivered", "sms:failed", "system:ping", "app:started"];

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export class WebhookSetupError extends Error {}

function originArgument(argv) {
  const index = argv.indexOf("--origin");
  if (index < 0) return PRODUCTION_ORIGIN;
  const value = argv[index + 1];
  if (!value) throw new WebhookSetupError("--origin needs a value.");
  return value;
}

// The webhook URL, or a refusal unless it is on the production host over HTTPS.
export function webhookUrl(origin) {
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw new WebhookSetupError("The origin is not a URL.");
  }
  if (url.origin !== PRODUCTION_ORIGIN) throw new WebhookSetupError(`Refusing ${url.origin}: the webhooks are registered only on ${PRODUCTION_ORIGIN}.`);
  return `${PRODUCTION_ORIGIN}/sms/webhook`;
}

// SMS Gate's cloud, or a loopback stand-in for tests and local runs.
export function apiBase(env) {
  const configured = env.SMSGATE_API_URL?.trim();
  if (!configured) return SMSGATE_API;
  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new WebhookSetupError("SMSGATE_API_URL is not a URL.");
  }
  if (url.origin !== SMSGATE_API && !LOOPBACK.has(url.hostname.toLowerCase())) {
    throw new WebhookSetupError(`SMSGATE_API_URL must be ${SMSGATE_API} or a loopback stand-in.`);
  }
  return configured.replace(/\/+$/, "");
}

export async function setUpSmsWebhooks({ env = process.env, argv = [], fetcher = fetch, log = console.log } = {}) {
  const username = env.SMSGATE_USERNAME?.trim() ?? "";
  const password = env.SMSGATE_PASSWORD?.trim() ?? "";
  if (!username || !password) throw new WebhookSetupError("SMSGATE_USERNAME and SMSGATE_PASSWORD must be set.");
  const url = webhookUrl(originArgument(argv));
  const base = apiBase(env);
  const authorization = `Basic ${Buffer.from(`${username}:${password}`, "utf8").toString("base64")}`;
  const scrub = (text) => [username, password].reduce((value, secret) => value.split(secret).join("<redacted>"), String(text));

  const list = async () => {
    const response = await fetcher(`${base}/3rdparty/v1/webhooks`, { headers: { authorization } });
    if (!response.ok) throw new WebhookSetupError(scrub(`Listing webhooks failed with ${response.status}.`));
    const body = await response.json();
    return Array.isArray(body) ? body : [];
  };

  const before = await list();
  const registered = [];
  for (const event of EVENTS) {
    if (before.some((hook) => hook.url === url && hook.event === event)) continue;
    const response = await fetcher(`${base}/3rdparty/v1/webhooks`, {
      body: JSON.stringify({ event, url }),
      headers: { authorization, "content-type": "application/json" },
      method: "POST",
    });
    if (!response.ok) throw new WebhookSetupError(scrub(`Registering ${event} failed with ${response.status}.`));
    registered.push(event);
  }
  const after = await list();

  log(registered.length ? `Registered ${registered.length}: ${registered.join(", ")}` : "Every event was already registered; nothing changed.");
  for (const hook of after) log(`- ${hook.event} -> ${hook.url}`);
  log("Next: on the gateway phone, tap STOP SERVICE and start it again; it loads webhook registrations only when its service starts.");
  return { registered, webhooks: after };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  setUpSmsWebhooks({ argv: process.argv.slice(2) }).catch((error) => {
    console.error(error instanceof WebhookSetupError ? error.message : "Registering the SMS webhooks failed.");
    process.exitCode = 1;
  });
}
