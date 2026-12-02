import { randomInt, randomUUID } from "node:crypto";
import type { Database } from "../../lib/server/database";
import { outboxSealContext } from "../../lib/server/imessage-outbox";
import { groupOfRoom } from "../../lib/server/kakaotalk-groups";
import { kakaotalkUserHash } from "../../lib/server/kakaotalk-identities";
import { createClaimableStart } from "../../lib/server/kakaotalk-room-meetings";
import { openToken, parseTokenKey } from "../../lib/server/token-encryption";
import { completeGoogleLeg, createGoogleUser } from "../integration/support/auth";
import { makeHostReady } from "../integration/support/ready-host";
import { MONDAY } from "../integration/support/scheduling";
import { expect, signedInHost, test } from "./support/session";
import { E2E_TOKEN_ENCRYPTION_KEY } from "./support/token-key";

// A KakaoTalk room's claim page (group-chat-scheduling task 2.4, design 3a), against the real web service and
// the local Auth flow, with only Google's leg simulated in the database. Nothing starts a room meeting from a
// call yet (task 3.2), so the test makes the start the way that tool will. A new person continues with Google
// from the page, becomes the host and goes on to setup; a signed-in host who can take requests taps once and
// the meeting opens; and the spent link then names no one to anybody else.

const tokenKey = parseTokenKey(E2E_TOKEN_ENCRYPTION_KEY);
// What a claim gives the caller, said before either way of claiming (design 3a, "What a claim records").
const STANDING = "주최해도 이 모임 하나만 이 계정으로 열려요. 김민수님이 방에서 ‘Thyme 맞아’를 보내 확인하면, 그다음부터 김민수님이 카카오톡 방에서 Thyme을 부를 때마다 이 계정으로 모임이 열려요.";

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

async function claimLink(db: Database, origin: string, purpose: string) {
  // Each worker's own room: newKakaoTalkRoom counts from the time its module loaded, which two workers can share.
  const room = await groupOfRoom(db, tokenKey, `${Date.now()}${randomInt(1_000_000).toString().padStart(6, "0")}`);
  const caller = kakaotalkUserHash(tokenKey, String(700_000_000_000 + Math.floor(Math.random() * 1e9)));
  const created = await db.begin((tx) =>
    createClaimableStart(tx, { origin, tokenKey }, {
      groupId: room!.id,
      organizerHash: caller,
      organizerName: "김민수",
      terms: { durationMinutes: 90, participants: 4, purpose, rangeEnd: addDays(MONDAY, 4), rangeStart: MONDAY },
    }),
  );
  if ("problem" in created) throw new Error(`The start was refused: ${created.problem}`);
  return { ...created, roomHash: room!.roomHash };
}

async function startOf(db: Database, startId: string) {
  const [row] = await db<{ host_account_id: string | null; group_meeting_id: string | null }[]>`
    select host_account_id, group_meeting_id from app.kakaotalk_room_meetings where id = ${startId}
  `;
  return row ?? null;
}

async function roomLines(db: Database, roomHash: string) {
  const rows = await db<{ id: string; text_ciphertext: string; sealed_key_id: string }[]>`
    select id, text_ciphertext, sealed_key_id from app.imessage_outbox
    where recipient_hash = ${roomHash} and dedupe_key like 'group-room:%' order by created_at, id
  `;
  return rows.map((row) => openToken([tokenKey], { ciphertext: row.text_ciphertext, keyId: row.sealed_key_id }, outboxSealContext(row.id)));
}

test("a new person claims a room's meeting by continuing with Google, then goes on to setup", async ({ db, page, baseURL }, testInfo) => {
  const purpose = `스터디 ${randomUUID().slice(0, 4)}`;
  const start = await claimLink(db, baseURL!, purpose);
  const user = await createGoogleUser(db, `host${randomUUID().replaceAll("-", "").slice(0, 12)}@example.test`);
  await db`update auth.users set raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || ${db.json({ full_name: "김주최" })} where id = ${user.userId}`;

  const opened = await page.goto(start.claimUrl);
  expect(opened!.headers()["referrer-policy"]).toBe("same-origin");
  expect(opened!.headers()["x-robots-tag"]).toBe("noindex");
  expect(opened!.headers()["cache-control"]).toContain("no-store");
  await expect(page.getByRole("heading", { name: purpose })).toBeVisible();
  await expect(page.getByText(/^김민수님이 \d+월 \d+일/)).toBeVisible();
  await expect(page.getByText("계속하는 사람이 이 모임의 주최자가 돼요.", { exact: false })).toBeVisible();
  await expect(page.getByText(STANDING)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("claim-open.png") });
  // Opening the page claims nothing.
  expect(await startOf(db, start.startId)).toEqual({ group_meeting_id: null, host_account_id: null });

  // Only Google's leg is simulated: the sign-in route runs as it is, then the callback.
  await page.route("**/auth/sign-in?return=claim**", async (route) => {
    const response = await route.fetch({ maxRedirects: 0 });
    const authorize = new URL(response.headers().location!);
    await fetch(authorize, { redirect: "manual" });
    const code = await completeGoogleLeg(db, authorize.searchParams.get("code_challenge")!, user.userId, { accessToken: `ya29.${randomUUID()}`, refreshToken: null });
    await route.fulfill({ response, headers: { ...response.headers(), location: `${baseURL}/auth/callback?code=${code}` } });
  });
  await page.getByRole("link", { name: "구글로 계속하기" }).click();
  await page.waitForURL(start.claimUrl);
  await expect(page.getByRole("status")).toHaveText("이 모임의 주최자가 됐어요. 설정을 마치면 방에 모두가 답할 링크를 올릴게요.");
  await page.screenshot({ path: testInfo.outputPath("claim-waiting.png") });

  const [account] = await db<{ host_account_id: string }[]>`select host_account_id from app.google_identities where auth_user_id = ${user.userId}`;
  expect(await startOf(db, start.startId)).toEqual({ group_meeting_id: null, host_account_id: account!.host_account_id });
  expect(await roomLines(db, start.roomHash)).toEqual([
    expect.stringMatching(/^주최자가 정해졌어요\(구글 계정 이름: 김주최\)\. 준비가 끝나면 모두가 답할 링크를 올릴게요\. 김민수님, 이 구글 계정이 본인 것이면 'Thyme 맞아'를/),
  ]);

  // The new host goes on to the ordinary setup on /app.
  await page.getByRole("link", { name: "설정 계속하기" }).click();
  await page.waitForURL(`${baseURL}/app`);
});

test("a signed-in host taps once, the meeting opens, and the spent link names no one to anyone else", async ({ browser, context, db, page, baseURL }, testInfo) => {
  const purpose = `저녁 ${randomUUID().slice(0, 4)}`;
  const start = await claimLink(db, baseURL!, purpose);
  const host = await signedInHost(db, context, baseURL!);
  await db`update app.host_accounts set display_name = '박준비' where id = ${host.hostAccountId}`;
  await makeHostReady(db, host.hostAccountId, { displayName: "박준비" });

  await page.goto(start.claimUrl);
  await expect(page.getByRole("heading", { name: purpose })).toBeVisible();
  await expect(page.getByRole("link", { name: "구글로 계속하기" })).toHaveCount(0);
  await expect(page.getByText(STANDING)).toBeVisible();
  expect(await startOf(db, start.startId)).toEqual({ group_meeting_id: null, host_account_id: null });

  await page.getByRole("button", { name: "이 계정으로 주최하기" }).click();
  await expect(page.getByRole("status")).toHaveText("모임이 열렸어요. 방에 모두가 답할 링크를 올렸어요.");
  await page.screenshot({ path: testInfo.outputPath("claim-meeting.png") });
  const shared = await page.getByRole("link", { name: "모임 링크 열기" }).getAttribute("href");
  expect(shared).toMatch(new RegExp(`^${baseURL}/g/[A-Za-z0-9_-]{16}$`));
  expect(await startOf(db, start.startId)).toMatchObject({ host_account_id: host.hostAccountId, group_meeting_id: expect.any(String) });
  // The claimed line, then the introduction's three messages, the link alone on the second's last line.
  const lines = await roomLines(db, start.roomHash);
  expect(lines).toHaveLength(4);
  expect(lines[0]).toContain("주최자가 정해졌어요(구글 계정 이름: 박준비).");
  expect(lines[2]!.split("\n").at(-1)).toBe(shared!);

  const stranger = await browser.newContext();
  const other = await stranger.newPage();
  await other.goto(start.claimUrl);
  await expect(other.getByRole("heading", { name: "이 링크는 닫혔어요" })).toBeVisible();
  const text = await other.locator("main").innerText();
  expect(text).not.toContain(purpose);
  expect(text).not.toContain("김민수");
  expect(text).not.toContain("박준비");
  await other.screenshot({ path: testInfo.outputPath("claim-closed.png") });
  await stranger.close();
});
