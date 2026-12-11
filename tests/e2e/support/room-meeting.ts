import { randomUUID } from "node:crypto";
import type { Database } from "../../../lib/server/database";
import { insertGroupMeeting } from "../../../lib/server/group-meetings";
import { parseTokenKey } from "../../../lib/server/token-encryption";
import { bindRoom } from "../../integration/support/room-meetings";
import { futureMonday } from "../../integration/support/scheduling";
import { readyRequestHost } from "./requester";
import { E2E_TOKEN_ENCRYPTION_KEY } from "./token-key";

// A room meeting for the browser tests (group-chat-scheduling task 2.5): a
// ready host's group meeting over Monday to Friday of a coming week, in Korean
// and Asia/Seoul as a KakaoTalk room's would be, bound to a room by inserting
// the binding row, since nothing outside tests creates one yet. The fake
// Google is the members' consent screen and calendars.

const FAKE_GOOGLE_ORIGIN = `http://127.0.0.1:${process.env.FAKE_GOOGLE_PORT ?? "3103"}`;
const tokenKey = parseTokenKey(E2E_TOKEN_ENCRYPTION_KEY);

export const MONDAY = futureMonday();
export function day(offset: number) {
  const date = new Date(`${MONDAY}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
/** A slot of the grid: a weekday of the test week and a Seoul clock, as an ISO instant. */
export const seoulAt = (offset: number, clock: string) => new Date(`${day(offset)}T${clock}:00+09:00`).toISOString();

export async function roomMeeting(db: Database, participants: number, purpose = "동아리 모임", lastDay = 4) {
  const host = await readyRequestHost(db, "김주최");
  const { id: groupId, token } = await db.begin((tx) =>
    insertGroupMeeting(tx, {
      hostAccountId: host.hostAccountId,
      language: "ko",
      terms: { durationMinutes: 120, participants, purpose, rangeEnd: day(lastDay), rangeStart: day(0) },
      timezone: "Asia/Seoul",
      tokenKey,
    }),
  );
  await bindRoom(db, groupId);
  return { groupId, host, token };
}

export type GoogleAccount = { readonly email: string; readonly name: string; readonly refreshToken: string; readonly subject: string };

// A member's Google account whose refresh token reads the given primary calendar.
export async function googleAccount(name: string, events: readonly { readonly start: string; readonly end: string; readonly title: string }[]): Promise<GoogleAccount> {
  const account = { email: `room-${randomUUID().slice(0, 8)}@example.test`, name, refreshToken: `1//e2e-room-${randomUUID()}`, subject: `e2e-${randomUUID()}` };
  await calendarOf(account.refreshToken, account.email, events);
  return account;
}

// The fake consent screen's next answer: that account, with Calendar granted.
// scopes: the scopes the account grants, every one asked for when left out.
export async function consentAs(account: GoogleAccount, scopes?: readonly string[]) {
  const consent = await fetch(`${FAKE_GOOGLE_ORIGIN}/__consent`, {
    body: JSON.stringify({
      decision: "approve",
      identity: { email: account.email, email_verified: true, name: account.name, sub: account.subject },
      refreshToken: account.refreshToken,
      ...(scopes ? { scopes } : {}),
    }),
    method: "POST",
  });
  if (!consent.ok) throw new Error(`Setting the fake consent failed with ${consent.status}.`);
}

type RoomEvent = { readonly start: string; readonly end: string; readonly title: string };

// Replaces a member's calendars: the first is the primary one, named for the account.
export async function calendarsOf(account: GoogleAccount, calendars: readonly { readonly name: string; readonly events: readonly RoomEvent[] }[]) {
  const ids = calendars.map((_, index) => (index === 0 ? account.email : `cal-${index}-${randomUUID().slice(0, 8)}@group.calendar.test`));
  const fixture = await fetch(`${FAKE_GOOGLE_ORIGIN}/__fixture/${encodeURIComponent(account.refreshToken)}`, {
    body: JSON.stringify({
      calendars: calendars.map((calendar, index) => ({ accessRole: "owner", id: ids[index], primary: index === 0, summary: calendar.name, timeZone: "Asia/Seoul" })),
      events: Object.fromEntries(
        calendars.map((calendar, index) => [
          ids[index],
          calendar.events.map((event) => ({ end: { dateTime: event.end }, id: `ev${randomUUID().replaceAll("-", "")}`, start: { dateTime: event.start }, status: "confirmed", summary: event.title })),
        ]),
      ),
    }),
    method: "POST",
  });
  if (!fixture.ok) throw new Error(`Posting the fake Google fixture failed with ${fixture.status}.`);
}

// Replaces what a member's calendar holds.
export async function calendarOf(refreshToken: string, email: string, events: readonly { readonly start: string; readonly end: string; readonly title: string }[]) {
  const fixture = await fetch(`${FAKE_GOOGLE_ORIGIN}/__fixture/${encodeURIComponent(refreshToken)}`, {
    body: JSON.stringify({
      calendars: [{ accessRole: "owner", id: email, primary: true, summary: "개인", timeZone: "Asia/Seoul" }],
      events: { [email]: events.map((event) => ({ end: { dateTime: event.end }, id: `ev${randomUUID().replaceAll("-", "")}`, start: { dateTime: event.start }, status: "confirmed", summary: event.title })) },
    }),
    method: "POST",
  });
  if (!fixture.ok) throw new Error(`Posting the fake Google fixture failed with ${fixture.status}.`);
}
