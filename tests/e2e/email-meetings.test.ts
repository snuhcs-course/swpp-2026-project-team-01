import { bookedEmailMeeting, readyReviewHost } from "./support/host-review";
import { expect, signedInHost, test } from "./support/session";

// An email meeting in /app (host-email-cc task 5.3) against the real web
// service, the local stack and the fake Google: the host's booked email
// meeting shows in Requests with the Email tag and no address, and Cancel
// deletes its event and marks it cancelled.

test("the host cancels a booked email meeting from Requests", async ({ baseURL, context, db, page }) => {
  const host = await signedInHost(db, context, baseURL!);
  await readyReviewHost(db, host.hostAccountId);
  const meetingId = await bookedEmailMeeting(db, host.hostAccountId);
  const [booked] = await db<{ state: string }[]>`select state from app.email_meetings where id = ${meetingId}`;
  expect(booked!.state).toBe("booked");

  await page.goto("/app?view=requests");
  await expect(page.getByRole("heading", { name: "Requests" })).toBeVisible();
  const card = page.getByRole("article", { name: "Email meeting with Jane Kim" });
  await expect(card).toContainText("Email");
  await expect(card).toContainText("Booked");
  await expect(card).not.toContainText("@");

  await card.getByRole("button", { name: "Cancel" }).click();
  await expect(card).toContainText("Cancelled");
  await expect(card.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  const [after] = await db<{ state: string }[]>`select state from app.email_meetings where id = ${meetingId}`;
  expect(after!.state).toBe("cancelled");
  const replies = await db`select id from app.email_replies where email_meeting_id = ${meetingId} and kind = 'cancelled'`;
  expect(replies).toHaveLength(1);
});
