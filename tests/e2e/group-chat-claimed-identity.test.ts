import { randomInt, randomUUID } from "node:crypto";
import { groupOfRoom } from "../../lib/server/kakaotalk-groups";
import { kakaotalkUserHash } from "../../lib/server/kakaotalk-identities";
import { handleRoomMessage } from "../../lib/server/kakaotalk-room-commands";
import { claimRoomStart, createClaimableStart } from "../../lib/server/kakaotalk-room-meetings";
import { parseTokenKey } from "../../lib/server/token-encryption";
import { MONDAY } from "../integration/support/scheduling";
import { openConnectedApps } from "./support/connected-apps";
import { expect, signedInHost, test } from "./support/session";
import { E2E_TOKEN_ENCRYPTION_KEY } from "./support/token-key";

// The KakaoTalk member a claim tied to the host's account, in Connected apps (group-chat-scheduling task 2.6,
// design 3a), against the real web service and the local stack. The test makes the start and its claim the
// way the claim page does, sealed under the web service's key, and the member's 'Thyme 맞아' in the room
// the way the receipt job handles it, which alone records the identity. The host sees the member by the name the claim page showed, asks to remove them, keeps them
// once, then removes them; the start stays as it was.

const tokenKey = parseTokenKey(E2E_TOKEN_ENCRYPTION_KEY);
const CONFIRM =
  "Remove 김민수? Their next call in a KakaoTalk group posts a new claim link instead of opening a meeting on your account. Meetings already started stay as they are.";

function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

// The lapse sweep takes every due start in the database and opens its room with the running suite's key, so
// the start this test makes is deleted when it ends.
const made: string[] = [];

test.afterEach(async ({ db }) => {
  if (made.length) await db`delete from app.kakaotalk_room_meetings where id in ${db(made.splice(0))}`;
});

test("a host removes the KakaoTalk member a claim tied to their account, in Connected apps", async ({ context, db, page, baseURL }, testInfo) => {
  const host = await signedInHost(db, context, baseURL!);
  // Each worker's own room and caller.
  const roomId = `${Date.now()}${randomInt(1_000_000).toString().padStart(6, "0")}`;
  const room = await groupOfRoom(db, tokenKey, roomId);
  const caller = kakaotalkUserHash(tokenKey, String(500_000_000_000 + randomInt(1_000_000_000)));
  const created = await db.begin((tx) =>
    createClaimableStart(tx, { origin: baseURL!, tokenKey }, {
      groupId: room!.id,
      organizerHash: caller,
      organizerName: "김민수",
      terms: { durationMinutes: 60, participants: 4, purpose: "스터디", rangeEnd: addDays(MONDAY, 4), rangeStart: MONDAY },
    }),
  );
  if ("problem" in created) throw new Error(`The start was refused: ${created.problem}`);
  made.push(created.startId);
  const token = new URL(created.claimUrl).pathname.split("/").at(-1)!;
  const deps = { db, origin: baseURL!, tokenKey, tokenKeys: [tokenKey] };
  expect(await claimRoomStart(deps, token, host.hostAccountId)).toMatchObject({ outcome: "claimed" });
  const identity = async () => (await db`select 1 from app.kakaotalk_identities where user_hash = ${caller} and kind = 'claimed'`).length;
  expect(await identity()).toBe(0);
  await db`update app.kakaotalk_groups set open_chat = false where id = ${room!.id}`;
  const confirmed = await db.begin((tx) =>
    handleRoomMessage(tx, { ...deps, activeRelay: "mac", enabled: true, names: ["타임래빗"] }, { receiptId: randomUUID(), roomId, text: "타임래빗 맞아", userHash: caller }),
  );
  expect(confirmed).toBe("command");
  expect(await identity()).toBe(1);
  const start = async () => db`select host_account_id, claimed_at, expires_at from app.kakaotalk_room_meetings where id = ${created.startId}`;
  const before = await start();
  await page.goto("/app");
  await expect(page.getByRole("main", { name: "Workspace" })).toBeVisible({ timeout: 45_000 });
  const dialog = await openConnectedApps(page);
  const row = dialog.getByRole("group", { name: "김민수 on KakaoTalk" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  await expect(row).toContainText("Can open group meetings on your account by calling Thyme in a KakaoTalk group.");
  await page.screenshot({ path: testInfo.outputPath("claimed-identity.png") });

  // Asking, then keeping it, removes nothing.
  await row.getByRole("button", { name: "Remove 김민수" }).click();
  await expect(row.getByText(CONFIRM)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("claimed-identity-confirm.png") });
  await row.getByRole("button", { name: "Keep it" }).click();
  await expect(row.getByText(CONFIRM)).toHaveCount(0);
  expect(await identity()).toBe(1);

  await row.getByRole("button", { name: "Remove 김민수" }).click();
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(dialog.getByText("Removed. Their next call in a KakaoTalk group posts a new claim link.")).toBeVisible();
  await expect(row).toHaveCount(0);
  expect(await identity()).toBe(0);
  expect(await start()).toEqual(before);

  // Opened again, Connected apps shows no member.
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  const read = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/host/imessage/claimed-identity");
  const reopened = await openConnectedApps(page);
  expect(await (await read).json()).toEqual({ claimed: null });
  await expect(reopened.locator("[data-claimed-identity]")).toHaveCount(0);
});
