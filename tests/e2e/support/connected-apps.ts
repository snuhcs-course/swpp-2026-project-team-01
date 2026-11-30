import { expect, type Page } from "@playwright/test";

// Connected apps is a section of the Settings dialog, opened from the
// workspace header's Settings button (since #553 there is no workspace menu).
// The section holds the messaging card, opened with "Connect a messaging app"
// (or "Manage messaging app" once linked), the claimed KakaoTalk member and
// the connected agents. The dialog keeps the name "Settings".
export async function openConnectedApps(page: Page) {
  await page.getByRole("button", { exact: true, name: "Settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("navigation", { name: "Settings sections" }).getByRole("button", { exact: true, name: "Connected apps" }).click();
  return dialog;
}

// Opens /app, waits for the workspace, then the messaging card in Connected apps.
export async function openMessagingCard(page: Page) {
  await page.goto("/app");
  const settings = page.getByRole("button", { exact: true, name: "Settings" });
  await expect(settings).toBeVisible({ timeout: 45_000 });
  // The workspace has loaded, so nothing moves focus after the button does.
  await expect(page.getByRole("main", { name: "Workspace" })).toBeVisible({ timeout: 45_000 });
  const dialog = await openConnectedApps(page);
  await dialog.getByRole("button", { name: /^(Connect a messaging app|Manage messaging app)$/ }).click();
  const card = dialog.locator("[data-imessage-card]");
  await expect(card).toBeVisible({ timeout: 15_000 });
  return card;
}
