import { randomUUID } from "node:crypto";
import type { Database } from "../../lib/server/database";
import { createImessageReceiptHandler } from "../../lib/server/imessage-receipts";
import { photonConfig } from "../../lib/server/photon";
import { IMESSAGE_RECEIPT_JOB } from "../../lib/server/photon-receiver";
import { receiveSmsWebhook } from "../../lib/server/sms-receiver";
import { parseTokenKey } from "../../lib/server/token-encryption";
import type { ConversationRuntime } from "../../lib/server/conversations";
import { signedSmsGateRequest, smsGateEvents } from "../integration/support/fake-sms-gate";
import { unreachableSetup } from "../integration/support/imessage";
import { runJob } from "../integration/support/requests";
import { newSmsNumber, TEST_SMS_WEBHOOK_KEY, testSmsConfig } from "../integration/support/sms";
import { readyRequestHost } from "./support/requester";
import { expect, signedInHost, test } from "./support/session";
import { E2E_TOKEN_ENCRYPTION_KEY } from "./support/token-key";

// SMS in the browser (sms-channel tasks 5.1 and 5.2), against the real web and agent services, the local
// stack and the SMS Gate stand-in. The link step offers SMS first, recommended, on Android and on another
// computer, and iMessage first on an iPhone; SMS shows the consent box unticked, keeps Get my code disabled
// and no code on screen until it is ticked, and the code texted from the phone (driven through the real
// webhook and the receipt job) links the number; a stale gateway takes SMS off the screens. This file runs
// after the other browser tests (its own Playwright project), since a heartbeat offers SMS everywhere.

const tokenKey = parseTokenKey(E2E_TOKEN_ENCRYPTION_KEY);
const SMS_NUMBER = "+821000000000";
const CODE = /FMAT-[0-9A-HJKMNP-TV-Z]{10}/;
const runtime: ConversationRuntime = {
  // A session ID of its own each time: a guest message here opens a real discussion session.
  createSession: async () => `e2e-${randomUUID()}`,
  readEvents: () => (async function* () {})(),
  readRecordedEvents: () => (async function* () {})(),
  sendMessage: async () => undefined,
};

const AGENTS = {
  android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36",
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
};

async function gatewaySeen(db: Database, minutesAgo: number) {
  await db`
    insert into app.sms_gateway_health (gateway, last_seen_at, device_id) values ('gateway', now() - make_interval(mins => ${minutesAgo}), 'e2e')
    on conflict (gateway) do update set last_seen_at = excluded.last_seen_at
  `;
}

// The host texts the code: an sms:received event through the webhook, then the receipt job.
async function hostTexts(db: Database, number: string, message: string) {
  const event = smsGateEvents.received({ message, sender: number });
  const response = await receiveSmsWebhook(signedSmsGateRequest("http://127.0.0.1/sms/webhook", TEST_SMS_WEBHOOK_KEY, event), () => ({
    config: testSmsConfig("http://127.0.0.1:3107"),
    db,
    tokenKey,
  }));
  expect(response.status).toBe(200);
  const [receipt] = await db<{ id: string }[]>`select id from app.imessage_receipts where message_id = ${`sms:${event.id}`}`;
  const [job] = await db<{ id: string }[]>`select id from app.jobs where kind = ${IMESSAGE_RECEIPT_JOB} and dedupe_key = ${`receipt:${receipt!.id}`}`;
  await runJob(
    db,
    job!.id,
    createImessageReceiptHandler(() => ({
      config: { ...photonConfig({}), apiUrl: "http://127.0.0.1:3106", lineNumber: "+15550001111" },
      conversation: { db, runtime, signingKey: "s".repeat(40) },
      db,
      env: {},
      notices: { origin: "http://localhost:3100", tokenKey, tokenKeys: [tokenKey] },
      origin: "http://localhost:3100",
      setup: unreachableSetup(db),
      tokenKey,
      tokenKeys: [tokenKey],
    })),
  );
}

// One gateway row serves every test here, so they run one at a time.
test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ db }) => {
  await gatewaySeen(db, 0);
});

test.afterAll(async ({ db }) => {
  await db`delete from app.sms_gateway_health`;
});

test.describe("on Android", () => {
  test.use({ userAgent: AGENTS.android, viewport: { height: 915, width: 412 } });

  test("offers SMS first, keeps the code hidden until the box is ticked, and links the texted number", async ({ baseURL, context, db, page }) => {
    test.setTimeout(120_000);
    const host = await signedInHost(db, context, baseURL!, { imessageStep: true });
    await page.goto("/app");

    const choices = page.locator(".choice-btn");
    await expect(choices.first()).toHaveText(/SMS/, { timeout: 45_000 });
    await expect(page.getByText("Recommended")).toHaveCount(1);
    await expect(page.getByRole("button", { exact: true, name: "iMessage" })).toHaveCount(0);
    await page.getByRole("button", { exact: true, name: "SMS" }).click();

    await expect(page.getByRole("heading", { level: 1, name: "Connect Thyme by text message" })).toBeVisible();
    const box = page.getByRole("checkbox");
    await expect(box).not.toBeChecked();
    await expect(page.getByRole("button", { name: "Get my code" })).toBeDisabled();
    await expect(page.getByText("SMS is not end-to-end encrypted")).toBeVisible();
    await expect(page.getByText(CODE)).toHaveCount(0);
    expect(await db`select id from app.imessage_links where host_account_id = ${host.hostAccountId}`).toHaveLength(0);

    await box.check();
    await page.getByRole("button", { name: "Get my code" }).click();
    const message = page.getByTestId("imessage-link-message");
    await expect(message).toHaveText(CODE, { timeout: 45_000 });
    const text = (await message.textContent())!.trim();
    await expect(page.getByRole("link", { name: "Open Messages" })).toHaveAttribute("href", `sms:${SMS_NUMBER}?body=${encodeURIComponent(text)}`);
    const [attempt] = await db<{ channel: string; sms_consent_version: string | null }[]>`
      select channel, sms_consent_version from app.imessage_links where host_account_id = ${host.hostAccountId}
    `;
    expect(attempt).toMatchObject({ channel: "sms", sms_consent_version: expect.any(String) });

    const number = newSmsNumber();
    await hostTexts(db, number, text);
    await expect(page.getByRole("heading", { name: "Your number is linked by text." })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(`•••• ${number.slice(-4)}`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Not my number — unlink" })).toBeVisible();
  });

  test("takes SMS off the screen while the gateway is stale", async ({ baseURL, context, db, page }) => {
    await gatewaySeen(db, 31);
    await signedInHost(db, context, baseURL!, { imessageStep: true });
    await page.goto("/app");
    await expect(page.locator(".choice-btn").first()).toBeVisible({ timeout: 45_000 });
    await expect(page.getByRole("button", { exact: true, name: "SMS" })).toHaveCount(0);
  });
});

test.describe("on an iPhone", () => {
  test.use({ userAgent: AGENTS.iphone, viewport: { height: 844, width: 390 } });

  test("offers iMessage first, with SMS among the other apps", async ({ baseURL, context, db, page }) => {
    await signedInHost(db, context, baseURL!, { imessageStep: true });
    await page.goto("/app");
    const choices = page.locator(".choice-btn");
    await expect(choices.first()).toHaveText(/iMessage/, { timeout: 45_000 });
    await expect(page.getByRole("button", { exact: true, name: "SMS" })).toBeVisible();
  });
});

test.describe("on a Windows computer", () => {
  test.use({ userAgent: AGENTS.windows, viewport: { height: 900, width: 1280 } });

  test("offers SMS first, and on Get my code shows the number, the code, Copy and a QR code", async ({ baseURL, context, db, page }) => {
    await signedInHost(db, context, baseURL!, { imessageStep: true });
    await page.goto("/app");
    await expect(page.locator(".choice-btn").first()).toHaveText(/SMS/, { timeout: 45_000 });
    await page.getByRole("button", { exact: true, name: "SMS" }).click();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Get my code" }).click();
    await expect(page.getByTestId("imessage-link-message").first()).toHaveText(CODE, { timeout: 45_000 });
    await expect(page.getByText(SMS_NUMBER).first()).toBeVisible();
    await expect(page.getByTestId("imessage-qr")).toBeVisible();
  });
});

// Start by text on a host's shared page (guest-imessage-first design 5, 2026-12-11).
test.describe("a guest starting by text on a host's page", () => {
  test.use({ userAgent: AGENTS.windows, viewport: { height: 900, width: 1280 } });

  test("shows the consent, then the code, and runs the name, email and Calendar steps by text", async ({ db, page }) => {
    test.setTimeout(120_000);
    const host = await readyRequestHost(db);
    const email = `sms-guest-${randomUUID()}@example.test`;

    await page.goto(`/${host.handle}`);
    await page.getByRole("button", { name: "Start by text" }).click();
    await expect(page.getByRole("heading", { name: `Connect by text to meet ${host.displayName}` })).toBeVisible();
    await expect(page.getByRole("button", { name: "Get my code" })).toBeDisabled();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Get my code" }).click();
    const shown = page.locator("[data-imessage-link-message]");
    await expect(shown).toHaveText(CODE, { timeout: 45_000 });
    await expect(page.getByText(SMS_NUMBER).first()).toBeVisible();
    const message = (await shown.textContent())!.trim();
    // The draft this page's code belongs to.
    const [draft] = await db<{ id: string; state: string }[]>`
      select r.id, r.state from app.requests r join app.imessage_links l on l.request_id = r.id
      where r.host_account_id = ${host.hostAccountId} and l.channel = 'sms' and l.state = 'pending'
    `;
    expect(draft).toMatchObject({ state: "draft" });

    const number = newSmsNumber();
    await hostTexts(db, number, message);
    await expect(page.getByRole("heading", { name: "Continue in Messages" })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Thyme will ask for your name by text.")).toBeVisible();

    await hostTexts(db, number, "Grace Hopper");
    await hostTexts(db, number, email);
    await hostTexts(db, number, "skip");
    await hostTexts(db, number, "Talk about compilers next week.");
    const [identified] = await db<{ state: string; requester_name: string; contact_email: string; settled: boolean }[]>`
      select state, requester_name, contact_email, calendar_settled_at is not null as settled from app.requests where id = ${draft!.id}
    `;
    expect(identified).toEqual({ contact_email: email, requester_name: "Grace Hopper", settled: true, state: "gathering" });
    const inputs = await db<{ message: string }[]>`
      select i.message from app.conversation_inputs i join app.discussions d on d.id = i.discussion_id
      where d.principal_type = 'requester_request' and d.principal_id = ${draft!.id} and d.audience = 'requester'
    `;
    expect(inputs.map((input) => input.message)).toEqual(["[SMS] Talk about compilers next week."]);
  });

  test("offers no Start by text while the gateway is stale", async ({ db, page }) => {
    await gatewaySeen(db, 31);
    const host = await readyRequestHost(db);
    await page.goto(`/${host.handle}`);
    await expect(page.getByRole("button", { name: "Start in iMessage" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Start by text" })).toHaveCount(0);
  });
});
