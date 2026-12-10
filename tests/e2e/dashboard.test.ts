import { readyReviewHost } from "./support/host-review";
import { expect as baseExpect, signedInHost, test } from "./support/session";

// The host Dashboard's week view (chat-workspaces: host calendar Dashboard),
// against the real web service and the local Supabase Auth session: the week
// grid covers the host's open hours (#482), and the period controls and source
// filters stay at the top of the screen while the host scrolls (#481).

test.use({ locale: "en-US", timezoneId: "Asia/Seoul" });

const expect = baseExpect.configure({ timeout: 30_000 });

test("the week covers the host's open hours and keeps its controls in view while scrolling", async ({ baseURL, context, db, page }) => {
  await page.setViewportSize({ height: 700, width: 1280 });
  const host = await signedInHost(db, context, baseURL!);
  await readyReviewHost(db, host.hostAccountId, "Ada Lovelace");
  const weekdays = ["monday", "tuesday", "wednesday", "thursday", "friday"];
  await db`
    update app.host_settings
    set settings = jsonb_set(settings, '{weeklyWindows}', ${db.json(weekdays.map((weekday) => ({ end: "20:00", start: "10:00", weekday })) as never)})
    where host_account_id = ${host.hostAccountId}
  `;

  // On a wide screen the week keeps at least 08:00 to 19:00 and widens to the
  // 10:00 to 20:00 open hours (keep-dashboard-day-visible, #544).
  await page.goto("/app");
  const axis = page.locator(".hd-time-axis span");
  await expect(axis.first()).toHaveText("08:00");
  await expect(axis.last()).toHaveText("19:00");
  await expect(axis).toHaveCount(12);

  // Scrolled to the evening, the period title, navigation, view switch and
  // filters are still at the top of the screen.
  await page.locator(".hd-time-axis span", { hasText: "19:00" }).scrollIntoViewIfNeeded();
  await page.mouse.wheel(0, 400);
  const title = page.locator(".hd-period h3");
  await expect.poll(async () => (await title.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
  // The calendar's sticky head sits just below the sticky site header (#553).
  const header = (await page.locator("header.site-header").boundingBox())!;
  await expect.poll(async () => Math.abs(((await page.locator(".hd-calendar-head").boundingBox())?.y ?? -100) - (header.y + header.height))).toBeLessThan(2);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
  await expect(page.getByRole("button", { name: "Next period" })).toBeInViewport();
  await expect(page.getByLabel("Requests to decide")).toBeInViewport();
  const wednesday = page.locator(".hd-day-head", { hasText: "Wed" });
  await expect(wednesday).toBeInViewport();

  // On a phone the toolbar and the day headers stay; the headers follow the
  // grid's sideways scroll.
  await page.setViewportSize({ height: 800, width: 390 });
  // Narrowed, the week shows only the open hours.
  await expect(axis.first()).toHaveText("10:00");
  await expect(axis).toHaveCount(10);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.mouse.wheel(0, 500);
  await expect(page.getByRole("button", { name: "Next period" })).toBeInViewport();
  await expect.poll(async () => {
    const toolbar = await page.locator(".hd-toolbar").boundingBox();
    const days = await page.locator(".hd-days").boundingBox();
    return toolbar && days ? Math.abs(days.y - (toolbar.y + toolbar.height)) : Infinity;
  }).toBeLessThan(1);
  await page.locator(".hd-week-scroll").evaluate((scroller) => { scroller.scrollLeft = 300; });
  await expect.poll(() => page.locator(".hd-days").evaluate((days) => days.scrollLeft)).toBe(300);
});

// The server draws the first week before the browser does, and the two run in
// different time zones in deployment (#526). The browser here is in a zone that
// is neither the host's nor a likely server zone, at an instant that is another
// day there, so a first render taken from either side's own zone or clock fails
// to hydrate.
test.describe("in a browser whose time zone is not the server's", () => {
  test.use({ locale: "en-US", timezoneId: "Pacific/Kiritimati" });

  test("the dashboard hydrates without a mismatch and shows the host's time zone", async ({ baseURL, context, db, page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error" && /hydrat|react error #418/i.test(message.text())) errors.push(message.text());
    });
    const host = await signedInHost(db, context, baseURL!);
    await readyReviewHost(db, host.hostAccountId, "Ada Lovelace");
    await db`update app.host_settings set settings = jsonb_set(settings, '{timezone}', '"America/New_York"') where host_account_id = ${host.hostAccountId}`;

    const response = (await page.goto("/app"))!;
    // The served page already names the host's zone, before any script runs.
    expect.soft((await response.text()).match(/<small>([^<]*)<\/small>/)?.[1]).toBe("America/New York");
    await expect(page.locator(".hd-filters small")).toHaveText("America/New York");
    // The events load only after hydration, so the page has hydrated by then.
    await expect(page.locator(".hd-grid > p")).toHaveClass("sr-only");
    expect(errors.filter((text) => /hydrat|#418/i.test(text))).toEqual([]);
  });
});

// The Dashboard shows the host's booking link, as Settings does, with an icon button that edits the
// handle; a ready host's change goes live at once and the old handle is released.
test("the host sees their handle on the dashboard and changes it from the pencil button", async ({ baseURL, context, db, page }) => {
  const host = await signedInHost(db, context, baseURL!);
  await readyReviewHost(db, host.hostAccountId, "Ada Lovelace", [
    { end: "2026-12-01T03:00:00.000Z", id: "e2e-handle-event", start: "2026-12-01T02:00:00.000Z", summary: "Standup" },
  ]);
  const [{ handle }] = await db<{ handle: string }[]>`select handle from app.host_handles where host_account_id = ${host.hostAccountId} and released_at is null`;

  await page.goto("/app");
  const link = page.getByRole("button", { name: "Copy booking link" });
  await expect(link).toContainText(`/${handle}`);

  const next = `${handle!.slice(0, 20)}-x`;
  await page.getByRole("button", { name: "Edit handle" }).click();
  const input = page.getByRole("dialog").getByLabel("Handle");
  await expect(input).toHaveValue(handle!);
  await input.fill(next);
  await expect(page.getByRole("dialog")).toContainText("Available.");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(link).toContainText(`/${next}`);

  await page.reload();
  await expect(page.getByRole("button", { name: "Copy booking link" })).toContainText(`/${next}`);
});

// A change goes live only with the whole draft (#673). A "You said" meeting mode
// the host never accepted holds the new handle back: the handle dialog names what
// is missing, and Settings lists it with Use this, which puts the change live.
test("a handle change held back by an unanswered setting goes live from Settings", async ({ baseURL, context, db, page }) => {
  const host = await signedInHost(db, context, baseURL!);
  await readyReviewHost(db, host.hostAccountId, "Ada Lovelace", [
    { end: "2026-12-01T03:00:00.000Z", id: "e2e-held-handle-event", start: "2026-12-01T02:00:00.000Z", summary: "Standup" },
  ]);
  const [{ handle }] = await db<{ handle: string }[]>`select handle from app.host_handles where host_account_id = ${host.hostAccountId} and released_at is null`;
  await db`
    insert into app.setup_drafts (host_account_id, fields, revision)
    values (${host.hostAccountId}, ${db.json({ meetingMode: { accepted: false, source: "stated", value: "either" } } as never)}, 1)
  `;

  await page.goto("/app");
  const next = `${handle!.slice(0, 20)}-y`;
  await page.getByRole("button", { name: "Edit handle" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Handle").fill(next);
  await expect(dialog).toContainText("Available.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toContainText("your old link still works until you finish Online or in person. Open Settings to finish it.");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("button", { name: "Copy booking link" })).toContainText(`/${handle}`);

  await page.getByRole("button", { name: "Settings" }).click();
  const finish = page.getByRole("region", { name: "Finish your change" });
  await expect(finish).toContainText("Online or in person");
  await expect(finish).toContainText("You said: Either");
  await finish.getByRole("button", { name: "Use Either for Online or in person" }).click();
  await expect(page.getByRole("dialog")).toContainText("Saved. Guests now see your new settings.");
  await expect(finish).toBeHidden();
  // The Dashboard draws the new link without a reload.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Copy booking link" })).toContainText(`/${next}`);

  await page.reload();
  await expect(page.getByRole("button", { name: "Copy booking link" })).toContainText(`/${next}`);
});

// A host whose confirmed zone is wrong changes it in Settings → Availability
// (settings-timezone, #677); a ready host's change is saved at once.
test("a ready host changes their meeting time zone from Settings", async ({ baseURL, context, db, page }) => {
  const host = await signedInHost(db, context, baseURL!);
  // An event makes readyReviewHost save calendar roles, which a saved change needs.
  await readyReviewHost(db, host.hostAccountId, "Ada Lovelace", [
    { end: "2026-12-01T03:00:00.000Z", id: "e2e-timezone-event", start: "2026-12-01T02:00:00.000Z", summary: "Standup" },
  ]);
  await db`update app.host_settings set settings = jsonb_set(settings, '{timezone}', '"UTC"') where host_account_id = ${host.hostAccountId}`;

  await page.goto("/app");
  await page.getByRole("button", { name: "Settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  const availability = dialog.getByRole("region", { name: "Weekly availability" });
  await expect(availability).toContainText("Meeting time zone: UTC");

  // Only one editor at a time, and closing with the list open asks first.
  await availability.getByRole("button", { name: "Change meeting time zone" }).click();
  await expect(availability.getByRole("button", { name: "Edit times" })).toBeHidden();
  let asked = "";
  page.once("dialog", (prompt) => {
    asked = prompt.message();
    void prompt.dismiss();
  });
  await page.keyboard.press("Escape");
  await expect.poll(() => asked).toBe("Discard your unsaved time zone change?");
  await expect(dialog).toBeVisible();

  // Cancel saves nothing.
  await availability.getByLabel("Search time zones").fill("Tokyo");
  await availability.getByRole("option", { name: /Asia\/Tokyo/ }).click();
  await availability.getByRole("button", { name: "Cancel" }).click();
  await expect(availability).toContainText("Meeting time zone: UTC");

  await availability.getByRole("button", { name: "Change meeting time zone" }).click();

  await availability.getByLabel("Search time zones").fill("Seoul");
  await availability.getByRole("option", { name: /Asia\/Seoul/ }).click();
  await expect(availability).toContainText("Selected: Asia/Seoul");
  await availability.getByRole("button", { name: "Save time zone" }).click();
  await expect(dialog).toContainText("Saved. Guests now see your new settings.");
  await expect(availability).toContainText("Meeting time zone: Asia/Seoul");
  await expect(availability.getByRole("button", { name: "Edit times" })).toBeVisible();

  const [{ timezone }] = await db<{ timezone: string }[]>`select settings->>'timezone' as timezone from app.host_settings where host_account_id = ${host.hostAccountId}`;
  expect(timezone).toBe("Asia/Seoul");
  await page.reload();
  await expect(page.locator(".hd-filters small")).toHaveText("Asia/Seoul");
});
