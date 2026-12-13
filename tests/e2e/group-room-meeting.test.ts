import { createHash } from "node:crypto";
import type { Browser, Locator, Page } from "@playwright/test";
import type { Database } from "../../lib/server/database";
import { calendarOf, calendarsOf, consentAs, day, googleAccount, roomMeeting, seoulAt } from "./support/room-meeting";
import { expect as baseExpect, test } from "./support/session";

// A room meeting's link (group-chat-scheduling task 2.5, design 4, D4, D15),
// in the browser against the local stack: two taps to done with Google, a
// member who comes back, with no second Google screen, and changes their
// answer, a member who chooses calendars and marks an event free before
// sending (#552), a tick drawn before its save returns, with the list kept in
// view beside the grid (2026-12-02), each block named by its event's title with a status line
// that names the event changed (2026-12-02), a painted answer on a phone
// by touch, a finger that paints on the slots and scrolls from the hours
// (2026-12-13), the same device's second answer replacing its first, a change
// from another device refused, painted answers reaching the number without
// closing the meeting, and pages that never show who is done. The fake Google
// is the consent screen, which answers at once with one configured account, so
// the tests in this file run one at a time. The room binding is inserted
// directly (tests/integration/support/room-meetings.ts).

test.use({ locale: "ko-KR", timezoneId: "Asia/Seoul" });
test.describe.configure({ mode: "serial" });

const expect = baseExpect.configure({ timeout: 30_000 });

const slot = (page: Page, offset: number, clock: string) => page.locator(`[data-slot="${seoulAt(offset, clock)}"]`);
// A title as the status line quotes it: isolated, so its direction cannot reorder the line.
const quoted = (title: string) => `'\u2068${title}\u2069'`;
const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");

async function participants(db: Database, groupId: string) {
  return db<{ contact_email: string | null; done: boolean; edit_token_hash: string | null; id: string; requester_name: string }[]>`
    select r.id, r.requester_name, r.contact_email, r.edit_token_hash, p.done_at is not null as done
    from app.requests r join app.group_participants p on p.request_id = r.id
    where r.group_meeting_id = ${groupId} and r.state <> 'draft'
    order by r.created_at
  `;
}

async function stated(db: Database, requestId: string, source = "stated") {
  const rows = await db<{ ends_at: Date; starts_at: Date }[]>`
    select starts_at, ends_at from app.group_unavailable_times where request_id = ${requestId} and source = ${source} order by starts_at
  `;
  return rows.map((row) => [row.starts_at.toISOString(), row.ends_at.toISOString()]);
}

// Tap one and tap two: Google, then 이대로 보내기 on the filled-in grid.
async function twoTaps(page: Page, token: string) {
  await page.goto(`/g/${token}`);
  await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}$/);
  // The send waits until the calendar has been read.
  await expect(page.getByRole("button", { name: "이대로 보내기" })).toBeEnabled();
  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  return page.url();
}

type Point = { x: number; y: number };

async function middle(target: Locator): Promise<Point> {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// Real touches through the browser's own input, so its scrolling and the page's handlers both see them.
async function finger(page: Page) {
  const client = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", touchPoints: readonly Point[]) =>
    client.send("Input.dispatchTouchEvent", { touchPoints: touchPoints.map((point, id) => ({ ...point, id })), type });
  const touch = {
    cancel: () => send("touchCancel", []),
    down: (...points: Point[]) => send("touchStart", points),
    async drag(from: Point, to: Point) {
      for (let step = 1; step <= 8; step += 1) await send("touchMove", [{ x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 }]);
    },
    // A swipe that rests before it lifts, so no momentum is left to swallow the next tap.
    async swipe(from: Point, to: Point) {
      await touch.down(from);
      await touch.drag(from, to);
      await page.waitForTimeout(200);
      await touch.up();
    },
    up: () => send("touchEnd", []),
  };
  return touch;
}

// A plain drag from one slot to another, with no hold first, as a finger paints.
async function touchPaint(page: Page, from: Locator, to: Locator) {
  await to.scrollIntoViewIfNeeded();
  await from.scrollIntoViewIfNeeded();
  const [start, end] = [await middle(from), await middle(to)];
  const touch = await finger(page);
  await touch.down(start);
  await touch.drag(start, end);
  await touch.up();
}

async function newPhone(browser: Browser) {
  return browser.newContext({ hasTouch: true, isMobile: true, locale: "ko-KR", timezoneId: "Asia/Seoul", viewport: { height: 844, width: 390 } });
}

test("a member who left Calendar off paints by hand and sends (2026-12-11)", async ({ db, page }) => {
  test.setTimeout(120_000);
  const { groupId, token } = await roomMeeting(db, 3);
  const member = await googleAccount("이서준", [{ end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" }]);
  await consentAs(member, ["openid", "email", "profile"]);

  await page.goto(`/g/${token}`);
  await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}$/);
  await expect(page.getByText("캘린더 권한이 없어서 바쁜 시간을 채우지 못했어요.", { exact: false })).toBeVisible();
  // Connecting the calendar stays on offer, beside the send.
  await expect(page.getByRole("button", { name: "캘린더 연결하기" })).toBeVisible();
  // Nothing comes from the calendar, and a click paints a slot.
  await expect(slot(page, 0, "19:00")).not.toHaveClass(/rg-locked/);
  await slot(page, 1, "18:00").click();
  await expect(slot(page, 1, "18:00")).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();

  const [answer] = await participants(db, groupId);
  expect(answer!.done).toBe(true);
  expect(await stated(db, answer!.id)).toEqual([[seoulAt(1, "18:00"), seoulAt(1, "18:30")]]);
  expect(await stated(db, answer!.id, "calendar")).toEqual([]);
});

test("a member is done in two taps with Google, their busy times already on the grid", async ({ db, page }) => {
  test.setTimeout(120_000);
  const { groupId, token } = await roomMeeting(db, 3);
  const member = await googleAccount("김민지", [{ end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" }]);
  await consentAs(member);

  await page.goto(`/g/${token}`);
  await expect(page.getByText("3명 중 0명 완료")).toBeVisible();
  await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}$/);
  await expect(page.locator(".room-head .lede")).toHaveText("구글 캘린더를 토대로 안 되는 시간을 칠했어요. 안 되는 시간이 더 있다면 직접 칠해주세요");
  await expect(page.locator(".room-actions [role=status]")).toBeEmpty();
  // The busy time is filled in, never painted over, and named by its event's
  // title on the block's first slot and in each slot's name.
  await expect(slot(page, 0, "19:00")).toHaveAttribute("aria-label", /19:00–19:30, 카페 알바, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요$/);
  await expect(slot(page, 0, "19:30")).toHaveAttribute("aria-label", /19:30–20:00, 카페 알바, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요$/);
  await expect(slot(page, 0, "19:00").locator(".rg-title")).toHaveText("카페 알바");
  await expect(slot(page, 0, "19:00").locator(".rg-title")).toBeVisible();
  // Under the title the block says the event's own time.
  await expect(slot(page, 0, "19:00").locator(".rg-time")).toHaveText("19:00–20:00");
  // A pointer over the block opens the whole label, for an event too short to show it.
  await expect(slot(page, 0, "19:30")).toHaveAttribute("title", "카페 알바 19:00–20:00");
  await slot(page, 0, "19:00").hover();
  await expect(slot(page, 0, "19:00").locator(".rg-label")).toHaveCSS("background-color", "rgb(30, 36, 48)");
  if (process.env.ROOM_SHOT) await page.screenshot({ path: process.env.ROOM_SHOT.replace("desktop", "hover") });
  await page.mouse.move(0, 0);
  // The label stays inside its block, however short the event is.
  const inside = await slot(page, 0, "19:00").evaluate((cell) => {
    const block = cell.querySelector(".rg-block")!.getBoundingClientRect();
    const label = cell.querySelector(".rg-label")!.getBoundingClientRect();
    return label.bottom <= block.bottom && label.right <= block.right;
  });
  expect(inside).toBe(true);
  await expect(page.locator(".rg-title")).toHaveCount(1);
  await expect(slot(page, 0, "19:30")).toHaveClass(/rg-locked/);
  await expect(slot(page, 0, "20:00")).toHaveClass(/rg-free/);
  // What a press on a block does is its own line right above the grid, kept out of analytics.
  await expect(page.getByText("시간은 모두 Asia/Seoul (GMT+9) 기준이며, 누르거나 끌어서 칠하고 지울 수 있고 캘린더 일정도 눌러서 되는 시간으로 바꾼 뒤 일부만 다시 칠할 수 있어요.")).toBeVisible();
  await expect(page.getByText("시간은 모두 Asia/Seoul (GMT+9) 기준이며, 누르거나 끌어서 칠하고 지울 수 있고 캘린더 일정도 눌러서 되는 시간으로 바꾼 뒤 일부만 다시 칠할 수 있어요.")).toHaveClass(/ph-no-capture/);
  // The browser holds the titles cookie its Google return set, so no way back to them is offered.
  await expect(page.getByRole("button", { name: "일정 이름을 보려면 구글로 다시 계속해 주세요." })).toHaveCount(0);
  await page.getByRole("button", { name: "이대로 보내기" }).click();

  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  await expect(page.getByText("3명 중 1명 완료")).toBeVisible();
  // The sent screen: it went, wait for the room, and the grid is behind 답 바꾸기.
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeFocused();
  await expect(page.getByText("이 창은 닫아도 돼요.")).toBeVisible();
  await expect(page.getByRole("grid")).toHaveCount(0);
  await page.getByRole("button", { name: "답 바꾸기" }).click();
  await expect(page.getByRole("heading", { name: "일정 수정하기" })).toBeVisible();
  await expect(page.locator(".room-head .lede")).toHaveCount(0);
  // Once sent, the calendar's times are what was sent, with no title, and no longer change.
  await expect(slot(page, 0, "19:00")).toHaveAttribute("aria-label", /19:00–19:30, 캘린더 일정이 있어요$/);
  await expect(slot(page, 0, "19:00")).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator(".rg-title")).toHaveCount(0);
  const [done] = await participants(db, groupId);
  expect(done).toMatchObject({ contact_email: member.email, done: true, edit_token_hash: null, requester_name: "김민지" });
  expect(await stated(db, done!.id, "calendar")).toEqual([[seoulAt(0, "19:00"), seoulAt(0, "20:00")]]);
});

test("KakaoTalk's browser hands the Google button to the phone's own browser, which goes straight to Google (2026-12-13)", async ({ browser, db, page }) => {
  test.setTimeout(120_000);
  const { groupId, token } = await roomMeeting(db, 3);
  const member = await googleAccount("정하늘", []);
  await consentAs(member);

  // In KakaoTalk the button names its link with ?start=google, and a link
  // opened there with it does not start Google, which refuses that browser.
  const kakaotalk = await browser.newContext({
    locale: "ko-KR",
    timezoneId: "Asia/Seoul",
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.9.0",
  });
  try {
    const inKakaoTalk = await kakaotalk.newPage();
    await inKakaoTalk.goto(`/g/${token}`);
    await expect(inKakaoTalk.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" })).toHaveAttribute("data-google-start", `/g/${token}?start=google`);
    await inKakaoTalk.goto(`/g/${token}?start=google`);
    await expect(inKakaoTalk).toHaveURL(new RegExp(`/g/${token}$`));
    await expect(inKakaoTalk.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" })).toBeEnabled();
  } finally {
    await kakaotalk.close();
  }

  // The phone's own browser opens the link with it and lands on the
  // member's grid through Google with no tap.
  await page.goto(`/g/${token}?start=google`);
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("button", { name: "이대로 보내기" })).toBeEnabled();
  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  const answers = await participants(db, groupId);
  expect(answers).toHaveLength(1);
  expect(answers[0]).toMatchObject({ contact_email: member.email, done: true, requester_name: "정하늘" });
});

test("a member who comes back skips Google, sees their own answer and the count, and changes it without their calendar being read", async ({ browser, db, page }) => {
  test.setTimeout(150_000);
  const { groupId, token } = await roomMeeting(db, 3);
  const member = await googleAccount("김민지", [{ end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" }]);
  await consentAs(member);
  const ownLink = await twoTaps(page, token);

  // Their calendar gains an event after they sent.
  await calendarOf(member.refreshToken, member.email, [
    { end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" },
    { end: seoulAt(3, "21:00"), start: seoulAt(3, "18:00"), title: "새 일정" },
  ]);
  // This browser already continued with Google: the shared link asks for
  // nothing and opens their own answer, saying the step was skipped.
  await page.goto(`/g/${token}`);
  await expect(page).toHaveURL(ownLink);
  await expect(page.getByText("이미 구글로 답하셨어요. 연동 단계는 건너뛰었어요.")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  // Someone else at this browser has a way back to the link's own choices.
  await expect(page.getByRole("link", { name: "내 답이 아니라면 다른 구글 계정으로 답하기" })).toHaveAttribute("href", `/g/${token}?other=1`);
  await page.goto(`/g/${token}?other=1`);
  await expect(page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" })).toBeVisible();
  await page.goto(ownLink);
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  // Another browser has no marker: it gets the shared link's two ways in, and
  // the same Google account leads back to the same answer.
  const elsewhere = await browser.newContext({ locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const other = await elsewhere.newPage();
  await consentAs(member);
  await other.goto(`/g/${token}`);
  await expect(other.getByRole("button", { name: "구글 없이 직접 칠하기" })).toBeVisible();
  await other.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(other).toHaveURL(ownLink);
  await expect(other.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  await elsewhere.close();
  await expect(page.getByText("3명 중 1명 완료")).toBeVisible();
  await page.getByRole("button", { name: "답 바꾸기" }).click();
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-locked/);
  // The new event was never read.
  await expect(slot(page, 3, "18:00")).toHaveClass(/rg-free/);

  // With the keyboard: one tab stop, the arrows, Space, then Shift with an arrow.
  await page.locator('[role="gridcell"][tabindex="0"]').focus();
  for (let step = 0; step < 4; step += 1) await page.keyboard.press("ArrowDown");
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Space");
  await page.keyboard.press("Shift+ArrowDown");
  await expect(slot(page, 3, "10:00")).toHaveAttribute("aria-selected", "true");
  await expect(slot(page, 3, "10:30")).toHaveAttribute("aria-label", /10:30–11:00, 안 되는 시간으로 칠했어요$/);
  await page.getByRole("button", { name: "바꾼 내용 보내기" }).click();
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeFocused();

  const [mine] = await participants(db, groupId);
  expect(await stated(db, mine!.id)).toEqual([[seoulAt(3, "10:00"), seoulAt(3, "11:00")]]);
  expect(await stated(db, mine!.id, "calendar")).toEqual([[seoulAt(0, "19:00"), seoulAt(0, "20:00")]]);
});

test("before sending, a member chooses which calendars are checked and marks one event as free", async ({ db, page }) => {
  test.setTimeout(150_000);
  const { groupId, token } = await roomMeeting(db, 3);
  const member = await googleAccount("김민지", []);
  await calendarsOf(member, [
    {
      events: [
        { end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" },
        { end: seoulAt(3, "18:00"), start: seoulAt(3, "09:00"), title: "워크숍" },
        { end: seoulAt(3, "15:00"), start: seoulAt(3, "14:00"), title: "워크숍 중 미팅" },
      ],
      name: "개인",
    },
    { events: [{ end: seoulAt(1, "11:00"), start: seoulAt(1, "10:00"), title: "자료구조" }], name: "수업 시간표" },
  ]);
  await consentAs(member);

  await page.goto(`/g/${token}`);
  await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}$/);
  // Only the primary calendar is read until the member chooses.
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-locked/);
  await expect(slot(page, 1, "10:00")).toHaveClass(/rg-free/);
  // A time painted before the choice survives the grid being filled in again.
  await slot(page, 2, "09:00").click();
  // The calendars are listed above the grid from the start, with nothing to open.
  await expect(page.getByRole("checkbox", { name: "개인 기본" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "수업 시간표" })).not.toBeChecked();
  // A tick is the choice: the grid is filled in again with no button to press.
  await page.getByRole("checkbox", { name: "수업 시간표" }).check();
  await expect(page.getByRole("button", { name: "확인", exact: true })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "고른 캘린더로 다시 채웠어요." })).toBeVisible();
  // The list stays, with the choice kept.
  await expect(page.getByRole("checkbox", { name: "수업 시간표" })).toBeChecked();
  await expect(slot(page, 1, "10:00")).toHaveClass(/rg-locked/);
  await expect(slot(page, 1, "10:30")).toHaveClass(/rg-locked/);
  await expect(slot(page, 2, "09:00")).toHaveAttribute("aria-selected", "true");
  // The chosen calendar's event is named on its block too.
  await expect(slot(page, 1, "10:00").locator(".rg-title")).toHaveText("자료구조");

  // A click on any slot of an event marks the whole event free, and the status
  // line names it; another turns it back. The title stays on the freed block.
  await slot(page, 0, "19:30").click();
  await expect(page.getByRole("status").filter({ hasText: `${quoted("카페 알바")} 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요.` })).toBeVisible();
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-freed/);
  await expect(slot(page, 0, "19:00").locator(".rg-title")).toHaveText("카페 알바");
  await expect(slot(page, 0, "19:30")).toHaveAttribute("aria-label", /19:30–20:00, 카페 알바, 캘린더 일정이지만 되는 시간으로 바꿨어요, 누르면 되돌려요$/);
  await expect(slot(page, 1, "10:00")).toHaveClass(/rg-locked/);
  await slot(page, 0, "19:00").click();
  await expect(page.getByRole("status").filter({ hasText: `${quoted("카페 알바")} 일정을 다시 안 되는 시간으로 돌렸어요.` })).toBeVisible();
  await expect(slot(page, 0, "19:30")).toHaveClass(/rg-locked/);
  // With the keyboard: Space on an event's slot does the same.
  await slot(page, 0, "19:00").focus();
  await page.keyboard.press("Space");
  await expect(slot(page, 0, "19:30")).toHaveClass(/rg-freed/);
  // A freed event takes paint: a drag across it paints its slots too, and a painted slot clears with a click.
  await slot(page, 0, "18:30").hover();
  await page.mouse.down();
  await slot(page, 0, "20:00").hover();
  await page.mouse.up();
  await expect(slot(page, 0, "18:30")).toHaveAttribute("aria-selected", "true");
  await expect(slot(page, 0, "19:00")).toHaveAttribute("aria-selected", "true");
  await expect(slot(page, 0, "20:00")).toHaveAttribute("aria-selected", "true");
  await slot(page, 0, "19:00").click();
  await slot(page, 0, "19:30").click();
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-freed/);
  await expect(slot(page, 0, "19:30")).toHaveClass(/rg-freed/);
  // A drag that starts on the freed event paints part of it and leaves the event free; the rest keeps its block.
  await slot(page, 0, "19:30").hover();
  await page.mouse.down();
  await slot(page, 0, "20:00").hover();
  await slot(page, 0, "19:30").hover();
  await page.mouse.up();
  await expect(slot(page, 0, "19:30")).toHaveAttribute("aria-selected", "true");
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-freed/);
  await expect(slot(page, 0, "19:00").locator(".rg-block")).toHaveCount(1);

  // One press frees one event, the shortest: the meeting inside the workshop
  // is named where a press picks it, goes, and its slot stays busy under the
  // workshop, which a press there now picks and names.
  await expect(slot(page, 3, "09:00").locator(".rg-title")).toHaveText("워크숍");
  await expect(slot(page, 3, "14:00").locator(".rg-title")).toHaveText("워크숍 중 미팅");
  await expect(slot(page, 3, "15:00").locator(".rg-title")).toHaveText("워크숍");
  // One event is one shape: the workshop's morning is a single block over its ten slots, not ten rows.
  const row = (await slot(page, 3, "09:00").boundingBox())!.height;
  const shape = (await slot(page, 3, "09:00").locator(".rg-block").boundingBox())!;
  expect(shape.height).toBeGreaterThan(row * 10);
  expect(shape.height).toBeLessThan(row * 11);
  await expect(slot(page, 3, "09:30").locator(".rg-block")).toHaveCount(0);
  if (process.env.ROOM_SHOT) await page.screenshot({ path: process.env.ROOM_SHOT });
  await slot(page, 3, "14:00").click();
  // Inside the workshop, which a press there now frees, no turn back is promised.
  await expect(page.locator(".room-actions .room-status")).toHaveText(`${quoted("워크숍 중 미팅")} 일정을 되는 시간으로 바꿨어요.`);
  await expect(slot(page, 3, "14:00")).toHaveClass(/rg-locked/);
  await expect(slot(page, 3, "14:00")).toHaveAttribute("aria-label", /14:00–14:30, 워크숍, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요$/);
  await expect(slot(page, 3, "09:00")).toHaveClass(/rg-locked/);

  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  await page.getByRole("button", { name: "답 바꾸기" }).click();
  // What was sent: the class, the workshop and the painted slots; the freed shift is a time they can make.
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-free/);
  await expect(slot(page, 1, "10:00")).toHaveClass(/rg-locked/);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  const [done] = await participants(db, groupId);
  expect(await stated(db, done!.id, "calendar")).toEqual([
    [seoulAt(1, "10:00"), seoulAt(1, "11:00")],
    [seoulAt(3, "09:00"), seoulAt(3, "18:00")],
  ]);
  expect(await stated(db, done!.id)).toEqual([
    [seoulAt(0, "18:30"), seoulAt(0, "19:00")],
    // The half of the freed shift they painted back, with the slot after it.
    [seoulAt(0, "19:30"), seoulAt(0, "20:30")],
    [seoulAt(2, "09:00"), seoulAt(2, "09:30")],
  ]);
});

test("a tick redraws the grid before its save returns, the list stays in view beside the grid, and a send waits for the save", async ({ db, page }) => {
  test.setTimeout(150_000);
  const { groupId, token } = await roomMeeting(db, 3);
  const member = await googleAccount("김민지", []);
  await calendarsOf(member, [
    { events: [{ end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" }], name: "개인" },
    { events: [{ end: seoulAt(1, "11:00"), start: seoulAt(1, "10:00"), title: "자료구조" }], name: "수업 시간표" },
    { events: [{ end: seoulAt(2, "15:00"), start: seoulAt(2, "14:00"), title: "동아리 회의" }], name: "동아리" },
  ]);
  await consentAs(member);
  // Calendar choices wait here until the test lets each one through; sends are counted.
  let release: () => void = () => {};
  const choices: string[][] = [];
  const sends: number[] = [];
  await page.route("**/api/requests/*/commands", async (route) => {
    const body = route.request().postDataJSON() as { operation?: string; input?: { calendarIds?: string[] } };
    if (body.operation === "request.group.room_answer") sends.push(Date.now());
    if (body.operation !== "calendar.select") return route.continue();
    choices.push(body.input?.calendarIds ?? []);
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.continue();
  });

  await page.goto(`/g/${token}`);
  await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}$/);
  // The list comes with the grid, in the same read.
  await expect(page.getByRole("checkbox", { name: "개인 기본" })).toBeChecked();
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-locked/);
  await expect(slot(page, 1, "10:00")).toHaveClass(/rg-free/);

  // A tick shows the timetable's class on the grid while its save is still held, and the grid stays usable.
  await page.getByRole("checkbox", { name: "수업 시간표" }).check();
  await expect(slot(page, 1, "10:00")).toHaveClass(/rg-locked/);
  await expect(slot(page, 1, "10:00").locator(".rg-title")).toHaveText("자료구조");
  await expect(page.locator(".rg-table[data-disabled]")).toHaveCount(0);
  await expect(page.getByText("저장하는 중…")).toBeVisible();
  expect(choices).toHaveLength(1);
  await slot(page, 2, "09:00").click();
  await expect(slot(page, 2, "09:00")).toHaveAttribute("aria-selected", "true");

  // From 960px the list stands beside the grid and stays in view, below the site header, while the page scrolls to the grid's bottom.
  await page.locator(".room-actions").scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const list = (await page.locator(".room-calendars").boundingBox())!;
  const header = (await page.locator(".site-header").boundingBox())!;
  const board = (await page.locator(".rg-board").boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(board.y + board.height).toBeLessThanOrEqual(viewport.height);
  expect(list.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(list.y + list.height).toBeLessThanOrEqual(viewport.height);
  expect(list.x).toBeGreaterThan(board.x + board.width);
  // A list taller than the window would scroll inside itself.
  expect(await page.locator(".room-calendars").evaluate((node) => getComputedStyle(node).overflowY)).toBe("auto");

  // 이대로 보내기 waits for the held save and the read after it, so it sends the saved choice:
  // nothing is sent while the save is held.
  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await expect(page.getByRole("status").filter({ hasText: "보내는 중…" })).toBeVisible();
  await page.waitForTimeout(1500);
  expect(sends).toEqual([]);
  release();
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  const [done] = await participants(db, groupId);
  expect(await stated(db, done!.id, "calendar")).toEqual([
    [seoulAt(0, "19:00"), seoulAt(0, "20:00")],
    [seoulAt(1, "10:00"), seoulAt(1, "11:00")],
  ]);
  expect(await stated(db, done!.id)).toEqual([[seoulAt(2, "09:00"), seoulAt(2, "09:30")]]);
});

test("a send held behind a save that fails sends nothing, and a second press sends the choice ticked back", async ({ db, page }) => {
  test.setTimeout(120_000);
  const { groupId, token } = await roomMeeting(db, 3);
  const member = await googleAccount("김민지", []);
  await calendarsOf(member, [
    { events: [{ end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" }], name: "개인" },
    { events: [{ end: seoulAt(1, "11:00"), start: seoulAt(1, "10:00"), title: "자료구조" }], name: "수업 시간표" },
  ]);
  await consentAs(member);
  // The calendar choice is held, then fails; sends are counted.
  let fail: () => void = () => {};
  const sends: number[] = [];
  await page.route("**/api/requests/*/commands", async (route) => {
    const body = route.request().postDataJSON() as { operation?: string };
    if (body.operation === "request.group.room_answer") sends.push(Date.now());
    if (body.operation !== "calendar.select") return route.continue();
    await new Promise<void>((resolve) => {
      fail = resolve;
    });
    await route.fulfill({ body: JSON.stringify({ error: { category: "unavailable" }, ok: false }), contentType: "application/json", status: 503 });
  });
  await page.goto(`/g/${token}`);
  await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(page.getByRole("checkbox", { name: "개인 기본" })).toBeChecked();
  await page.getByRole("checkbox", { name: "수업 시간표" }).check();
  await expect(slot(page, 1, "10:00")).toHaveClass(/rg-locked/);
  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await page.waitForTimeout(500);
  fail();

  // Nothing is sent: the box is ticked back, the grid is the saved choice's, and the line says the choice failed.
  await expect(page.locator(".room-actions .room-status")).toHaveText("캘린더를 바꾸지 못했어요. 다시 해 주세요.");
  await expect(page.getByRole("checkbox", { name: "수업 시간표" })).not.toBeChecked();
  await expect(slot(page, 1, "10:00")).toHaveClass(/rg-free/);
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toHaveCount(0);
  expect(sends).toEqual([]);
  expect(await participants(db, groupId)).toMatchObject([{ done: false }]);

  // A second press sends the choice the boxes show.
  await page.getByRole("button", { name: "이대로 보내기" }).click();
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  expect(sends).toHaveLength(1);
  const [done] = await participants(db, groupId);
  expect(await stated(db, done!.id, "calendar")).toEqual([[seoulAt(0, "19:00"), seoulAt(0, "20:00")]]);
});

test("signing out of a browser forgets the member there: the shared link offers both ways again and the grid has no titles", async ({ db, page }) => {
  test.setTimeout(150_000);
  const { token } = await roomMeeting(db, 3);
  const member = await googleAccount("김민지", [{ end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" }]);
  await consentAs(member);
  await page.goto(`/g/${token}`);
  await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}$/);
  const ownLink = page.url();
  await expect(slot(page, 0, "19:00").locator(".rg-title")).toHaveText("카페 알바");
  await expect(page.getByText("누르면 이 브라우저는 내 답을 더 기억하지 않아요. 여럿이 쓰는 기기라면 눌러 주세요.")).toBeVisible();

  // Signing out lands on the shared link with its two choices.
  await page.getByRole("button", { name: "이 브라우저에서 로그아웃" }).click();
  await expect(page).toHaveURL(new RegExp(`/g/${token}$`));
  await expect(page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" })).toBeVisible();
  await expect(page.getByRole("button", { name: "구글 없이 직접 칠하기" })).toBeVisible();
  // Opened again, the shared link no longer sends this browser to the answer.
  await page.goto(`/g/${token}`);
  await expect(page).toHaveURL(new RegExp(`/g/${token}$`));
  await expect(page.getByRole("button", { name: "구글 없이 직접 칠하기" })).toBeVisible();
  // The old address still opens the answer, which stays, with no titles and the way back to them.
  await page.goto(ownLink);
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-locked/);
  await expect(page.locator(".rg-title")).toHaveCount(0);
  await expect(page.getByText("카페 알바")).toHaveCount(0);
  // Continuing with Google again brings the titles back.
  await consentAs(member);
  await page.getByRole("button", { name: "일정 이름을 보려면 구글로 다시 계속해 주세요." }).click();
  await expect(page).toHaveURL(ownLink);
  await expect(slot(page, 0, "19:00").locator(".rg-title")).toHaveText("카페 알바");
});

test("a calendar choice that cannot be saved ticks its box back and says so", async ({ db, page }) => {
  test.setTimeout(120_000);
  const { token } = await roomMeeting(db, 3);
  const member = await googleAccount("김민지", []);
  await calendarsOf(member, [
    { events: [{ end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" }], name: "개인" },
    { events: [{ end: seoulAt(1, "11:00"), start: seoulAt(1, "10:00"), title: "자료구조" }], name: "수업 시간표" },
  ]);
  await consentAs(member);
  await page.route("**/api/requests/*/commands", async (route) => {
    const body = route.request().postDataJSON() as { operation?: string };
    if (body.operation !== "calendar.select") return route.continue();
    await route.fulfill({ body: JSON.stringify({ error: { category: "unavailable" }, ok: false }), contentType: "application/json", status: 503 });
  });
  await page.goto(`/g/${token}`);
  await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(page.getByRole("checkbox", { name: "개인 기본" })).toBeChecked();
  // A click, not check(): the refused save may tick the box back before check() looks.
  await page.getByRole("checkbox", { name: "수업 시간표" }).click();
  await expect(page.locator(".room-calendars").getByRole("status").filter({ hasText: "캘린더를 바꾸지 못했어요. 다시 해 주세요." })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "수업 시간표" })).not.toBeChecked();
  await expect(slot(page, 1, "10:00")).toHaveClass(/rg-free/);
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-locked/);
});

test("without the titles cookie the grid names nothing, and one line brings the titles back through Google", async ({ db, page }) => {
  test.setTimeout(150_000);
  const { token } = await roomMeeting(db, 3);
  const member = await googleAccount("김민지", [{ end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" }]);
  await consentAs(member);
  await page.goto(`/g/${token}`);
  await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).click();
  await expect(page).toHaveURL(/\/booking\/[0-9a-f-]{36}$/);
  const ownLink = page.url();
  await expect(slot(page, 0, "19:00").locator(".rg-title")).toHaveText("카페 알바");

  // Two hours on, or someone else at this browser whom the marker sends here: no titles cookie.
  await page.context().clearCookies({ name: "fmat_room_titles" });
  await page.goto(`/g/${token}`);
  await expect(page).toHaveURL(ownLink);
  await expect(page.getByRole("button", { name: "이대로 보내기" })).toBeEnabled();
  await expect(slot(page, 0, "19:00")).toHaveClass(/rg-locked/);
  await expect(page.locator(".rg-title")).toHaveCount(0);
  await expect(slot(page, 0, "19:00")).toHaveAttribute("aria-label", /19:00–19:30, 캘린더 일정이 있어요, 누르면 되는 시간으로 바꿔요$/);
  await expect(page.getByText("카페 알바")).toHaveCount(0);
  // The blocks still toggle, with the old words.
  await slot(page, 0, "19:00").click();
  await expect(page.getByRole("status").filter({ hasText: "그 일정을 되는 시간으로 바꿨어요. 다시 누르면 되돌려요." })).toBeVisible();

  // One quiet line continues with Google again; the same account comes back to its own grid with the titles.
  await consentAs(member);
  await page.getByRole("button", { name: "일정 이름을 보려면 구글로 다시 계속해 주세요." }).click();
  await expect(page).toHaveURL(ownLink);
  await expect(slot(page, 0, "19:00").locator(".rg-title")).toHaveText("카페 알바");
  await expect(page.getByRole("button", { name: "일정 이름을 보려면 구글로 다시 계속해 주세요." })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { height: 844, width: 390 } });

  test("a tap on a calendar event marks it free, and the send leaves it out", async ({ db, page }) => {
    const shot = process.env.ROOM_SHOT?.replace("desktop", "phone");
    const folded = process.env.ROOM_SHOT?.replace("desktop", "phone-calendars");
    test.setTimeout(120_000);
    const { groupId, token } = await roomMeeting(db, 3);
    const member = await googleAccount("김민지", [
      { end: seoulAt(0, "20:00"), start: seoulAt(0, "19:00"), title: "카페 알바" },
      { end: seoulAt(1, "13:00"), start: seoulAt(1, "12:00"), title: "점심" },
      { end: seoulAt(2, "10:30"), start: seoulAt(2, "10:00"), title: "아주 긴 제목이 붙은 삼십 분짜리 일정" },
    ]);
    await consentAs(member);
    await page.goto(`/g/${token}`);
    await page.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" }).tap();
    await expect(page.getByRole("button", { name: "이대로 보내기" })).toBeEnabled();
    // On a phone the calendar list is open above the grid, and 확인 folds it to one line that opens it again.
    await expect(page.getByRole("checkbox").first()).toBeVisible();
    if (folded) await page.screenshot({ path: folded });
    await page.getByRole("button", { name: "확인", exact: true }).tap();
    await expect(page.getByRole("checkbox")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "확인할 캘린더 고르기" })).toBeVisible();
    await expect(page.getByRole("button", { name: "이대로 보내기" })).toBeEnabled();
    await slot(page, 1, "12:00").scrollIntoViewIfNeeded();
    await expect(slot(page, 1, "12:00").locator(".rg-title")).toHaveText("점심");
    // A tap on the block's title lands on its slot: the title takes no pointer.
    await slot(page, 1, "12:00").tap({ position: { x: 10, y: 8 } });
    await expect(slot(page, 1, "12:30")).toHaveClass(/rg-freed/);
    await expect(page.getByRole("status").filter({ hasText: `${quoted("점심")} 일정을 되는 시간으로 바꿨어요.` })).toBeVisible();
    await expect(page.getByText("되는 시간으로 바꾼 캘린더 일정")).toBeVisible();
    // A drag from the freed event paints part of it and leaves it freed, and the same drag clears it again.
    await touchPaint(page, slot(page, 1, "12:30"), slot(page, 1, "13:30"));
    await expect(slot(page, 1, "12:30")).toHaveClass(/rg-painted/);
    await expect(slot(page, 1, "13:30")).toHaveClass(/rg-painted/);
    await expect(slot(page, 1, "12:00")).toHaveClass(/rg-freed/);
    await touchPaint(page, slot(page, 1, "13:30"), slot(page, 1, "12:30"));
    await expect(slot(page, 1, "12:30")).toHaveClass(/rg-freed/);
    await expect(page.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(0);
    // A busy event takes no paint, so a finger that begins on it scrolls the page and flips nothing.
    await slot(page, 0, "19:00").evaluate((cell) => cell.scrollIntoView({ block: "center" }));
    const busy = await middle(slot(page, 0, "19:00"));
    const scrolled = await page.evaluate(() => window.scrollY);
    const touch = await finger(page);
    await touch.swipe(busy, { x: busy.x, y: busy.y + 150 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(scrolled - 50);
    await expect(slot(page, 0, "19:00")).toHaveClass(/rg-locked/);
    await expect(page.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(0);
    // No label spills out of its block, even on a half-hour event with a long title in a phone's narrow column.
    await slot(page, 2, "10:00").scrollIntoViewIfNeeded();
    const spills = await page.locator(".rg-label").evaluateAll((labels) =>
      labels.filter((label) => {
        const block = label.parentElement!.querySelector(".rg-block")!.getBoundingClientRect();
        const box = label.getBoundingClientRect();
        return box.bottom > block.bottom + 0.5 || box.right > block.right + 0.5;
      }).length,
    );
    expect(spills).toBe(0);
    if (shot) await page.screenshot({ path: shot });
    await page.getByRole("button", { name: "이대로 보내기" }).tap();
    await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
    const [done] = await participants(db, groupId);
    expect(await stated(db, done!.id, "calendar")).toEqual([
      [seoulAt(0, "19:00"), seoulAt(0, "20:00")],
      [seoulAt(2, "10:00"), seoulAt(2, "10:30")],
    ]);
  });

  test("a member without Google paints Friday evening by touch and sends, as an answer with no email", async ({ context, db, page }) => {
    test.setTimeout(120_000);
    const { groupId, token } = await roomMeeting(db, 3);
    await page.goto(`/g/${token}`);
    await page.getByRole("button", { name: "구글 없이 직접 칠하기" }).tap();
    await page.getByLabel("이름").fill("박서연");
    // A plain drag down the evening, with no hold: six slots from 18:00.
    await touchPaint(page, slot(page, 4, "18:00"), slot(page, 4, "20:30"));
    await expect(page.locator('[role="gridcell"][aria-selected="true"]')).toHaveCount(6);
    await expect(slot(page, 4, "20:30")).toHaveAttribute("aria-label", /20:30–21:00, 되는 시간으로 칠했어요$/);
    await page.getByRole("button", { name: "보내기", exact: true }).tap();
    await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
    await expect(page.getByText("3명 중 1명 완료")).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/g/${token}$`));

    // The edit token is in an HttpOnly cookie scoped to the link, and only its hash is stored.
    const cookie = (await context.cookies()).find((entry) => entry.name === "fmat_paint")!;
    expect(cookie).toMatchObject({ httpOnly: true, path: `/g/${token}`, sameSite: "Lax" });
    const [painted] = await participants(db, groupId);
    expect(painted).toMatchObject({ contact_email: null, done: true, edit_token_hash: sha256(cookie.value), requester_name: "박서연" });
    expect(await stated(db, painted!.id)).toEqual([
      [seoulAt(0, "00:00"), seoulAt(4, "18:00")],
      [seoulAt(4, "21:00"), new Date(`${day(5)}T00:00:00+09:00`).toISOString()],
    ]);
  });

  test("a dinner's grid opens at its evening hours, scrolls with the page with the day row in view, and shows the morning on a tap (design 26)", async ({ db, page }) => {
    test.setTimeout(120_000);
    const { token } = await roomMeeting(db, 3, "동아리 회식");
    await page.goto(`/g/${token}`);
    await page.getByRole("button", { name: "구글 없이 직접 칠하기" }).tap();
    await expect(slot(page, 0, "16:00")).toBeVisible();
    await expect(slot(page, 0, "15:30")).toHaveCount(0);
    // No box of its own to scroll: the page scrolls the grid, and the day row sticks under the site header.
    const box = await page.locator(".rg-scroll").evaluate((node) => ({ overflow: getComputedStyle(node).overflowY, inner: node.scrollHeight - node.clientHeight }));
    expect(box).toEqual({ inner: 0, overflow: "visible" });
    await slot(page, 0, "23:30").scrollIntoViewIfNeeded();
    // The day row is stuck right under the site header, not behind it.
    const stuck = await page.locator(".rg-table thead th").nth(1).evaluate((node) => {
      const header = document.querySelector(".site-header")!.getBoundingClientRect();
      return { below: Math.round(node.getBoundingClientRect().top - header.bottom), scrolled: window.scrollY > 0 };
    });
    expect(stuck.scrolled).toBe(true);
    expect(Math.abs(stuck.below)).toBeLessThanOrEqual(2);
    await page.getByRole("button", { name: "16시 이전 시간도 보기" }).tap();
    await expect(slot(page, 0, "08:00")).toBeVisible();
    await expect(page.getByRole("button", { name: "16시 이전 시간도 보기" })).toHaveCount(0);
  });

  test("a finger on the slots paints at once, and the hours, the day row and the screen's edge scroll (2026-12-13)", async ({ db, page }) => {
    test.setTimeout(120_000);
    const { token } = await roomMeeting(db, 3);
    await page.goto(`/g/${token}`);
    await page.getByRole("button", { name: "구글 없이 직접 칠하기" }).tap();
    await expect(page.getByText("스크롤은 왼쪽 시각에서 해요.")).toBeVisible();
    const painted = page.locator('[role="gridcell"][aria-selected="true"]');
    const top = () => page.evaluate(() => window.scrollY);
    const touch = await finger(page);
    await slot(page, 1, "10:00").evaluate((cell) => cell.scrollIntoView({ block: "center" }));
    await slot(page, 1, "09:00").tap();
    await expect(painted).toHaveCount(1);

    // A drag paints the block, one that shrinks back gives up what it leaves, and neither moves the page.
    const before = await top();
    const [from, far, near] = [await middle(slot(page, 1, "10:00")), await middle(slot(page, 3, "12:00")), await middle(slot(page, 2, "10:30"))];
    await touch.down(from);
    await touch.drag(from, far);
    await expect(painted).toHaveCount(16);
    await touch.drag(far, near);
    await expect(painted).toHaveCount(5);
    await touch.up();
    expect(await top()).toBe(before);
    if (process.env.ROOM_SHOT) await page.screenshot({ path: process.env.ROOM_SHOT.replace("desktop", "drag-phone") });

    // A second finger, or the browser taking the touch, gives the slots back, and the next drag is a fresh one.
    await touch.down(near);
    await touch.drag(near, far);
    await expect(slot(page, 2, "10:30")).toHaveAttribute("aria-selected", "false");
    await touch.down(far, from);
    await expect(painted).toHaveCount(5);
    await touch.up();
    await touch.down(far);
    await touch.drag(far, from);
    await expect(painted).toHaveCount(16);
    await touch.cancel();
    await expect(painted).toHaveCount(5);
    await touchPaint(page, slot(page, 4, "10:00"), slot(page, 4, "11:00"));
    await expect(painted).toHaveCount(8);

    // The hours at the left and the day row scroll the page and paint nothing.
    for (const handle of [page.locator(".rg-table tbody th").nth(8), page.locator(".rg-table thead th").nth(3)]) {
      await slot(page, 1, "12:00").evaluate((cell) => cell.scrollIntoView({ block: "center" }));
      const start = await top();
      const at = await middle(handle);
      await touch.swipe(at, { x: at.x, y: at.y - 120 });
      await expect.poll(top).toBeGreaterThan(start + 50);
      await expect(painted).toHaveCount(8);
    }

    // A painting finger held over the send bar scrolls on to the last row, painting what it passes.
    await slot(page, 0, "12:00").evaluate((cell) => cell.scrollIntoView({ block: "center" }));
    await expect(slot(page, 0, "23:30")).not.toBeInViewport();
    const noon = await middle(slot(page, 0, "12:00"));
    const bar = await middle(page.locator(".room-actions"));
    await touch.down(noon);
    await touch.drag(noon, { x: noon.x, y: bar.y });
    await expect(slot(page, 0, "23:30")).toHaveAttribute("aria-selected", "true");
    // Back near the top, it scrolls up again and gives the evening back.
    await touch.drag({ x: noon.x, y: bar.y }, { x: noon.x, y: 60 });
    await expect(slot(page, 0, "08:00")).toHaveAttribute("aria-selected", "true");
    await expect(slot(page, 0, "12:30")).toHaveAttribute("aria-selected", "false");
    await touch.up();
    await expect(painted).toHaveCount(17);
    const still = await top();
    await page.waitForTimeout(200);
    expect(await top()).toBe(still);
  });

  test("a range longer than a week shows one week at a time and never scrolls sideways", async ({ db, page }) => {
    test.setTimeout(120_000);
    const { token } = await roomMeeting(db, 3, "동아리 모임", 9);
    await page.goto(`/g/${token}`);
    await page.getByRole("button", { name: "구글 없이 직접 칠하기" }).tap();
    await expect(slot(page, 0, "18:00")).toBeVisible();
    await expect(slot(page, 7, "18:00")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "이전 주" })).toBeDisabled();
    const sideways = () => page.locator(".rg-scroll").evaluate((node) => node.scrollWidth - node.clientWidth);
    expect(await sideways()).toBeLessThanOrEqual(0);
    // A slot painted in the first week is kept while the second is shown.
    await slot(page, 0, "18:00").tap();
    await page.getByRole("button", { name: "다음 주" }).tap();
    await expect(slot(page, 7, "18:00")).toBeVisible();
    await expect(slot(page, 0, "18:00")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "다음 주" })).toBeDisabled();
    expect(await sideways()).toBeLessThanOrEqual(0);
    if (process.env.ROOM_SHOT) await page.screenshot({ path: process.env.ROOM_SHOT.replace("desktop", "weeks-phone") });
    await page.getByRole("button", { name: "이전 주" }).tap();
    await expect(slot(page, 0, "18:00")).toHaveAttribute("aria-selected", "true");
  });

  test("the same device's second painted answer replaces its first, the email for the invitation included", async ({ db, page }) => {
    test.setTimeout(120_000);
    const { groupId, token } = await roomMeeting(db, 3);
    await page.goto(`/g/${token}`);
    await page.getByRole("button", { name: "구글 없이 직접 칠하기" }).tap();
    await page.getByLabel("이름").fill("박서연");
    // One optional field under the name, for the invitation (design 20).
    const email = page.getByLabel("초대장 받을 메일 (선택)");
    await expect(email).toHaveAttribute("type", "email");
    await expect(email).toHaveAttribute("autocomplete", "email");
    // Nobody sees it, the host included: the service sends the invitation itself.
    await expect(page.getByText("시간이 정해지면 이 주소로 초대장을 한 번 보내요. 김주최님을 포함해 다른 사람에게는 보이지 않아요.")).toBeVisible();
    await slot(page, 4, "18:00").scrollIntoViewIfNeeded();
    await slot(page, 4, "18:00").tap();
    // An address that is not one is refused, and the refusal is tied to the field.
    await email.fill("not-an-email");
    await page.getByRole("button", { name: "보내기", exact: true }).tap();
    const refusal = page.getByText("메일 주소를 확인해 주세요. 초대장을 받지 않으려면 비워 두면 돼요.");
    await expect(refusal).toBeVisible();
    await expect(email).toHaveAttribute("aria-invalid", "true");
    const statusId = await refusal.getAttribute("id");
    expect((await email.getAttribute("aria-describedby"))?.split(" ")).toContain(statusId);
    expect(await participants(db, groupId)).toHaveLength(0);
    await email.fill("seoyeon@example.com");
    await page.getByRole("button", { name: "보내기", exact: true }).tap();
    await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
    // With an address, the sent screen promises the invitation by email.
    await expect(page.getByText("모든 멤버가 응답을 완료하면 단톡방에 일정 후보를 보내드릴게요. 잠시만 기다려주세요.")).toBeVisible();
    expect((await participants(db, groupId))[0]).toMatchObject({ contact_email: "seoyeon@example.com" });

    // Opening the link again on this device brings the answer back, its email too.
    await page.goto(`/g/${token}`);
    await expect(page.getByText("톡방에서 안내를 기다려 주세요.")).toBeVisible();
    await page.getByRole("button", { name: "답 바꾸기" }).tap();
    await expect(page.getByLabel("이름")).toHaveValue("박서연");
    await expect(email).toHaveValue("seoyeon@example.com");
    await expect(slot(page, 4, "18:00")).toHaveAttribute("aria-selected", "true");
    await slot(page, 2, "19:00").scrollIntoViewIfNeeded();
    await slot(page, 2, "19:00").tap();
    // Cleared, it is cleared on the answer, and no invitation is promised. An
    // empty field sends no email at all; the server reads that as none.
    await email.fill("");
    const clearing = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith(`/g/${token}/answer`));
    await page.getByRole("button", { name: "바꾼 내용 보내기" }).tap();
    expect(JSON.parse((await clearing).postData() ?? "{}")).not.toHaveProperty("email");
    await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeFocused();
    await expect(page.getByText("모든 멤버가 응답을 완료하면 단톡방에 일정 후보를 보내드릴게요. 잠시만 기다려주세요.")).toBeVisible();
    await expect(page.getByText("초대장이 메일로 와요")).toHaveCount(0);

    const rows = await participants(db, groupId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ contact_email: null });
    expect(await stated(db, rows[0]!.id)).toEqual([
      [seoulAt(0, "00:00"), seoulAt(2, "19:00")],
      [seoulAt(2, "19:30"), seoulAt(4, "18:00")],
      [seoulAt(4, "18:30"), new Date(`${day(5)}T00:00:00+09:00`).toISOString()],
    ]);
    await expect(page.getByText("3명 중 1명 완료")).toBeVisible();
  });
});

test("a painted answer cannot be changed from another device", async ({ browser, db, page }) => {
  test.setTimeout(120_000);
  const { groupId, token } = await roomMeeting(db, 3);
  await page.goto(`/g/${token}`);
  await page.getByRole("button", { name: "구글 없이 직접 칠하기" }).click();
  await page.getByLabel("이름").fill("박서연");
  await slot(page, 4, "18:00").click();
  await page.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  const [painted] = await participants(db, groupId);
  const before = await stated(db, painted!.id);

  const other = await newPhone(browser);
  const phone = await other.newPage();
  await phone.goto(`/g/${token}`);
  await expect(phone.getByRole("button", { name: "구글 캘린더에서 일정 불러오기" })).toBeVisible();
  await expect(phone.getByText("박서연")).toHaveCount(0);
  // The other device sends a change naming that answer, as a stale or copied page would.
  const refused = await phone.evaluate(
    async ({ answer, start, end, link }) => {
      const response = await fetch(`/g/${link}/answer`, {
        body: JSON.stringify({ answer, available: [{ end, start }], name: "바꿔치기" }),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      return { body: await response.json(), status: response.status };
    },
    { answer: painted!.id, end: seoulAt(0, "12:00"), link: token, start: seoulAt(0, "10:00") },
  );
  expect(refused).toMatchObject({ body: { code: "not_your_answer" }, status: 403 });
  expect(await stated(db, painted!.id)).toEqual(before);
  expect((await participants(db, groupId)).map((row) => row.requester_name)).toEqual(["박서연"]);
  await other.close();
});

test("painted answers reaching the number close the meeting, and the last sender has nothing left to change (design 28)", async ({ browser, db, page }) => {
  test.setTimeout(150_000);
  const { groupId, token } = await roomMeeting(db, 2);
  for (const [index, name] of ["박서연", "최우진"].entries()) {
    const context = await newPhone(browser);
    const phone = await context.newPage();
    await phone.goto(`/g/${token}`);
    await phone.getByRole("button", { name: "구글 없이 직접 칠하기" }).tap();
    await phone.getByLabel("이름").fill(name);
    await slot(phone, 4, "18:00").scrollIntoViewIfNeeded();
    await slot(phone, 4, "18:00").tap();
    await phone.getByRole("button", { name: "보내기", exact: true }).tap();
    await expect(phone.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
    if (index === 0) await expect(phone.getByRole("button", { name: "답 바꾸기" })).toBeVisible();
    else {
      // The answer that brought the count to the number closed the meeting.
      await expect(phone.getByText("모두 답변하셔서 일정 수합이 마감됐어요.")).toBeVisible();
      await expect(phone.getByRole("button", { name: "답 바꾸기" })).toHaveCount(0);
    }
    await context.close();
  }
  const [group] = await db<{ state: string }[]>`select state from app.group_meetings where id = ${groupId}`;
  expect(group!.state).toBe("closed");
  // The next person finds the link closed.
  await page.goto(`/g/${token}`);
  await expect(page.getByRole("heading", { name: "일정 수합이 완료되었어요." })).toBeVisible();
  await expect(page.getByText("모든 멤버의 일정이 등록되어 일정 수합이 완료되었어요. 일정 후보를 골라 단톡방에 올려드릴게요.")).toBeVisible();
  await expect(page.getByRole("button", { name: "구글 없이 직접 칠하기" })).toHaveCount(0);
});

test("no page shows who is done, only how many", async ({ browser, db, page }) => {
  test.setTimeout(150_000);
  const { token } = await roomMeeting(db, 3);
  const member = await googleAccount("김민지", []);
  await consentAs(member);
  await twoTaps(page, token);

  const painter = await newPhone(browser);
  const paintPage = await painter.newPage();
  await paintPage.goto(`/g/${token}`);
  await paintPage.getByRole("button", { name: "구글 없이 직접 칠하기" }).tap();
  await paintPage.getByLabel("이름").fill("박서연");
  await slot(paintPage, 4, "18:00").scrollIntoViewIfNeeded();
  await slot(paintPage, 4, "18:00").tap();
  await paintPage.getByRole("button", { name: "보내기", exact: true }).tap();
  await expect(paintPage.getByRole("heading", { name: "내 일정이 잘 전달됐어요." })).toBeVisible();
  expect(await paintPage.content()).not.toContain("김민지");

  const visitor = await newPhone(browser);
  const visit = await visitor.newPage();
  await visit.goto(`/g/${token}`);
  await expect(visit.getByText("3명 중 2명 완료")).toBeVisible();
  for (const secret of ["김민지", "박서연", member.email]) expect(await visit.content()).not.toContain(secret);
  await visit.getByRole("button", { name: "구글 없이 직접 칠하기" }).tap();
  await expect(visit.getByRole("grid")).toBeVisible();
  const html = await visit.content();
  for (const secret of ["김민지", "박서연", member.email]) expect(html).not.toContain(secret);
  // The Google member's own page names nobody else either.
  await page.reload();
  await expect(page.getByText("3명 중 2명 완료")).toBeVisible();
  expect(await page.content()).not.toContain("박서연");
  await painter.close();
  await visitor.close();
});
