import { describe, expect, it } from "vitest";
import { ROOM_EVENT_TITLE_LENGTH, ROOM_EVENT_TITLE_LIMIT } from "../contracts/group-meeting";
import type { ListedTime } from "./group-participants";
import { eventTitle, ROOM_TITLES_COOKIE, ROOM_TITLES_SECONDS, roomEvents, roomTitlesAllowed, roomTitlesCookie } from "./group-room-answers";
import { parseTokenKey } from "./token-encryption";

// The events on a room meeting member's own grid (group-chat-scheduling design
// 4, "As built (2026-12-02)"): one entry per start and end, named by the
// titles of the events it stands for only while the browser holds the titles
// cookie of that member's Google return.

const at = (clock: string) => Date.parse(`2026-12-07T${clock}:00+09:00`);
const iso = (clock: string) => new Date(at(clock)).toISOString();

function time(start: string, end: string, title: string | null | undefined, source: "calendar" | "stated" = "calendar"): ListedTime {
  const startAt = at(start);
  const endAt = at(end);
  return {
    allDay: false,
    end: new Date(endAt).toISOString(),
    endAt,
    place: null,
    source,
    start: new Date(startAt).toISOString(),
    startAt,
    ...(title === undefined ? {} : { title }),
  };
}

describe("a room meeting member's calendar events", () => {
  it("merges events of the same start and end into one entry, each distinct title once, and counts the events left unnamed", () => {
    const events = roomEvents(
      [
        time("19:00", "21:00", "동아리 회식"),
        time("19:00", "21:00", "스터디"),
        time("19:00", "21:00", "동아리 회식"),
        time("19:00", "21:00", null),
        time("20:00", "21:00", "겹치는 약속"),
      ],
      { titles: true },
    );
    expect(events).toEqual([
      { end: iso("21:00"), more: 1, start: iso("19:00"), titles: ["동아리 회식", "스터디"] },
      { end: iso("21:00"), more: 0, start: iso("20:00"), titles: ["겹치는 약속"] },
    ]);
  });

  it("carries no title and no count unless asked", () => {
    expect(roomEvents([time("19:00", "21:00", "동아리 회식"), time("19:00", "21:00", "스터디")])).toEqual([{ end: iso("21:00"), start: iso("19:00") }]);
  });

  it("gives an untitled event no title, counts it, and leaves out the times the member stated", () => {
    expect(roomEvents([time("09:00", "10:00", null), time("11:00", "12:00", "  ​ "), time("11:00", "12:00", null), time("13:00", "14:00", "말한 일정", "stated")], { titles: true })).toEqual([
      { end: iso("10:00"), more: 1, start: iso("09:00"), titles: [] },
      { end: iso("12:00"), more: 2, start: iso("11:00"), titles: [] },
    ]);
  });

  it("names at most five titles and counts the events past them", () => {
    const many = Array.from({ length: ROOM_EVENT_TITLE_LIMIT + 2 }, (_, index) => time("09:00", "10:00", `일정 ${index + 1}`));
    const [entry] = roomEvents([...many, time("09:00", "10:00", "일정 1")], { titles: true });
    expect(entry).toMatchObject({ more: 2, titles: ["일정 1", "일정 2", "일정 3", "일정 4", "일정 5"] });
  });
});

describe("an event's title as its owner sees it", () => {
  it("takes out controls and bidi overrides but keeps what shapes the text, with no compatibility folding", () => {
    expect(eventTitle("‮뒤집힌\n제목\t")).toBe("뒤집힌 제목");
    // Full-width letters and the ㈜ sign stay as written (NFKC would fold them); NFC composes Hangul jamo.
    expect(eventTitle("ＡＢＣ ㈜회의")).toBe("ＡＢＣ ㈜회의");
    expect(eventTitle("한")).toBe("한");
    // A family emoji (joiners), a heart with its variation selector and a flag with tag characters survive whole.
    const family = "👩‍👩‍👧";
    const heart = "❤️";
    const england = "🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}";
    expect(eventTitle(`${family} ${heart} ${england}`)).toBe(`${family} ${heart} ${england}`);
    expect(eventTitle(null)).toBeNull();
    expect(eventTitle(" ​⁦ ")).toBeNull();
  });

  it("cuts a long title on a grapheme boundary, with an ellipsis", () => {
    const long = "가".repeat(ROOM_EVENT_TITLE_LENGTH + 20);
    const cut = eventTitle(long)!;
    expect(Array.from(cut)).toHaveLength(ROOM_EVENT_TITLE_LENGTH);
    expect(cut.endsWith("…")).toBe(true);
    const exact = "나".repeat(ROOM_EVENT_TITLE_LENGTH);
    expect(eventTitle(exact)).toBe(exact);
    // Emoji made of several code points are never split.
    const family = "👩‍👩‍👧";
    const cutFamilies = eventTitle(family.repeat(ROOM_EVENT_TITLE_LENGTH + 1))!;
    expect(cutFamilies).toBe(`${family.repeat(ROOM_EVENT_TITLE_LENGTH - 1)}…`);
  });
});

describe("the titles cookie", () => {
  const key = parseTokenKey(Buffer.alloc(32, 7).toString("base64"));
  const other = parseTokenKey(Buffer.alloc(32, 9).toString("base64"));
  const booking = "6f1f7f9e-6c1d-4b8f-9d55-0f6a0c1d2e3f";
  const now = Date.parse("2026-12-02T03:00:00Z");
  const valueOf = (set: string) => set.split(";")[0]!;

  it("is HttpOnly, SameSite=Lax, on the member's own view, for as long as the marker (60 days), and Secure over https", () => {
    const set = roomTitlesCookie(key, booking.toUpperCase(), "https://findmeatime.com", now);
    expect(set).toMatch(new RegExp(`^${ROOM_TITLES_COOKIE}=\\d+\\.[0-9a-f]{64}; Path=/api/requests/${booking}/room-answer; Max-Age=${ROOM_TITLES_SECONDS}; HttpOnly; SameSite=Lax; Secure$`));
    expect(ROOM_TITLES_SECONDS).toBe(60 * 86_400);
    expect(roomTitlesCookie(key, booking, "http://localhost:3000", now)).not.toContain("Secure");
  });

  it("names one booking, under the token key, until it expires", () => {
    const cookie = valueOf(roomTitlesCookie(key, booking, "https://findmeatime.com", now));
    expect(roomTitlesAllowed([key], booking, cookie, now)).toBe(true);
    expect(roomTitlesAllowed([key], booking.toUpperCase(), `a=1; ${cookie}`, now + 60_000)).toBe(true);
    // Another booking, another key, past its 60 days, no cookie or a forged one: no titles.
    expect(roomTitlesAllowed([key], "7f1f7f9e-6c1d-4b8f-9d55-0f6a0c1d2e3f", cookie, now)).toBe(false);
    expect(roomTitlesAllowed([other], booking, cookie, now)).toBe(false);
    expect(roomTitlesAllowed([key], booking, cookie, now + ROOM_TITLES_SECONDS * 1000 - 60_000)).toBe(true);
    expect(roomTitlesAllowed([key], booking, cookie, now + ROOM_TITLES_SECONDS * 1000)).toBe(false);
    expect(roomTitlesAllowed([key], booking, null, now)).toBe(false);
    const [expires] = cookie.slice(ROOM_TITLES_COOKIE.length + 1).split(".");
    expect(roomTitlesAllowed([key], booking, `${ROOM_TITLES_COOKIE}=${Number(expires) + 86_400}.${"0".repeat(64)}`, now)).toBe(false);
    // An expiry moved later breaks the HMAC.
    const moved = cookie.replace(`=${expires}.`, `=${Number(expires) + 60}.`);
    expect(roomTitlesAllowed([key], booking, moved, now)).toBe(false);
  });
});
