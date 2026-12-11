import { randomUUID } from "node:crypto";
import { bindingContext } from "../../lib/server/imessage-links";
import { channelHash } from "../../lib/server/photon-receiver";
import { parseTokenKey, sealToken } from "../../lib/server/token-encryption";
import { expect, signedInHost, test } from "./support/session";
import { reviewableHost } from "./support/setup-host";
import { E2E_TOKEN_ENCRYPTION_KEY } from "./support/token-key";

// Resume the same draft after opening a chat link in another browser. Local
// Auth supplies the session; Google Calendar and the relay are stand-ins.
test("a KakaoTalk host can sign in and confirm the chat draft directly on the phone-width web review (#713)", async ({ baseURL, context, db, page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app?view=setup-review");
  await expect(page.getByRole("link", { name: "Continue with Google" })).toHaveAttribute("href", "/auth/sign-in?return=setup-review");

  const host = await signedInHost(db, context, baseURL!, { imessageStep: true });
  await reviewableHost(db, host.hostAccountId);
  const key = parseTokenKey(E2E_TOKEN_ENCRYPTION_KEY);
  const binding = randomUUID();
  const room = `kakao-review-${randomUUID()}`;
  await db`
    insert into app.imessage_bindings (id, channel, host_account_id, sender_hash, sender_ciphertext, sealed_key_id)
    values (${binding}, 'kakaotalk', ${host.hostAccountId}, ${channelHash(key, "kakaotalk", "sender", room)},
            ${sealToken(key, room, bindingContext(binding)).ciphertext}, ${key.id})
  `;
  await db`
    update app.setup_drafts set fields = fields || ${db.json({
      meetingMode: { value: "either", source: "stated", accepted: false },
      location: { value: { kind: "places", areas: ["Gangnam"], venue: null }, source: "stated", accepted: false },
      travelMode: { value: "transit", source: "stated", accepted: false },
    })}, revision = revision + 1 where host_account_id = ${host.hostAccountId}
  `;

  await page.goto("/app?view=setup-review");
  await expect(page.getByRole("heading", { name: "Review your booking settings" })).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText("Gangnam", { exact: true })).toBeVisible();
  await expect(page.getByText("Finish setup with Thyme in your messaging app")).toHaveCount(0);
  const preview = page.getByRole("img", { name: /^Open times for the proposed settings/ });
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  const confirm = page.getByRole("button", { name: "Confirm and save proposed settings" });
  await confirm.scrollIntoViewIfNeeded();
  await expect(confirm).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await confirm.click();
  await expect.poll(async () => {
    const [saved] = await db<{ settings: { meetingMode: string; travelMode: string } }[]>`
      select settings from app.host_settings where host_account_id = ${host.hostAccountId}
    `;
    return saved?.settings;
  }).toMatchObject({ meetingMode: "either", travelMode: "transit" });
  await page.reload();
  await expect(page.getByRole("button", { name: "Confirm and save proposed settings" })).toHaveCount(0);
});
