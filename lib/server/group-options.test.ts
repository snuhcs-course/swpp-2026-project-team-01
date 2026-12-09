import { describe, expect, it, vi } from "vitest";
import type { WeeklyWindow } from "../contracts/setup";
import type { BusyInterval, HostRules, LegQuery, RouteOutcome } from "./feasibility";
import { findGroupOptions, type GroupParticipantInput, type GroupSearch, hostlessRules, OPTIONS_SHOWN, mealHours, withinMeal } from "./group-options";

// The group meeting search (group-scheduling: Host told when the group closes).

function kst(date: string, clock: string) {
  return new Date(`${date}T${clock}:00+09:00`);
}

const weekdays = (start: string, end: string): WeeklyWindow[] =>
  (["monday", "tuesday", "wednesday", "thursday", "friday"] as const).map((weekday) => ({ end, start, weekday }));

const HOST: HostRules = {
  bufferAfterMinutes: 0,
  bufferBeforeMinutes: 0,
  meetingMode: "either",
  timezone: "Asia/Seoul",
  travelBufferMinutes: 0,
  travelMode: "transit",
  weeklyLimit: null,
  weeklyLimitCounts: "bookings",
  weeklyWindows: weekdays("10:00", "17:00"),
};

const hash = (text: string) => `h:${Buffer.from(text).toString("hex")}`;
const ref = (text: string) => ({ key: hash(text), text });

function busy(start: Date, end: Date, place: string | null = null): BusyInterval {
  return {
    allDay: false,
    end: end.getTime(),
    endpoint: place ? { key: hash(place), kind: "place", text: place } : { kind: "unknown", reason: "no_location" },
    meeting: false,
    start: start.getTime(),
  };
}

function participant(requestId: string, overrides: Partial<GroupParticipantInput> = {}): GroupParticipantInput {
  return { busy: [], preferredHours: [], requestId, timezone: "Asia/Seoul", travelMode: "transit", usualPlace: null, ...overrides };
}

function search(overrides: Partial<GroupSearch> = {}): GroupSearch {
  return {
    bookedStarts: [],
    durationMinutes: 60,
    host: HOST,
    hostBusy: [],
    hostPlaces: [ref("강남역")],
    meetAvailable: true,
    now: new Date("2026-11-01T00:00:00Z"),
    participants: [participant("a"), participant("b")],
    range: { end: kst("2026-11-04", "00:00"), start: kst("2026-11-02", "00:00") },
    timezone: "Asia/Seoul",
    ...overrides,
  };
}

// Every trip takes the given minutes.
function routes(minutes: number) {
  return vi.fn(async (queries: readonly LegQuery[]) => {
    const { legQueryKey } = await import("./feasibility");
    return new Map<string, RouteOutcome>(queries.map((query) => [legQueryKey(query), { durationSeconds: minutes * 60, outcome: "route" }]));
  });
}

describe("group meeting options", () => {
  it("offers times at the host's place that fit everyone, without looking further", async () => {
    const between = vi.fn(async () => "Middle Station");
    const options = await findGroupOptions(search(), { between, estimate: routes(10), hash });

    expect(options.length).toBeGreaterThanOrEqual(OPTIONS_SHOWN);
    expect(options.every((option) => option.mode === "in_person" && option.place === "강남역" && option.missing.length === 0)).toBe(true);
    expect(between).not.toHaveBeenCalled();
  });

  it("leaves out a time a participant confirmed they cannot meet", async () => {
    const options = await findGroupOptions(
      search({ participants: [participant("a", { busy: [busy(kst("2026-11-02", "00:00"), kst("2026-11-03", "00:00"))] }), participant("b")] }),
      { between: async () => null, estimate: routes(10), hash },
    );

    expect(options.length).toBeGreaterThan(0);
    expect(options.every((option) => option.start >= kst("2026-11-03", "00:00"))).toBe(true);
  });

  it("names who cannot make each option when no time fits everyone", async () => {
    const options = await findGroupOptions(
      search({ participants: [participant("a", { busy: [busy(kst("2026-11-02", "00:00"), kst("2026-11-04", "00:00"))] }), participant("b")] }),
      { between: async () => null, estimate: routes(10), hash },
    );

    expect(options.length).toBeGreaterThan(0);
    expect(options.every((option) => option.missing.length === 1 && option.missing[0] === "a")).toBe(true);
  });

  it("checks a participant's trip from the event before, at its stored place", async () => {
    // Busy at Suwon until 12:00 on Monday: with a 90-minute trip, 12:00 and
    // 13:00 at Gangnam do not fit them, 14:00 does.
    const a = participant("a", { busy: [busy(kst("2026-11-02", "11:00"), kst("2026-11-02", "12:00"), "수원역")] });
    const options = await findGroupOptions(
      search({ participants: [a], range: { end: kst("2026-11-03", "00:00"), start: kst("2026-11-02", "00:00") } }),
      { between: async () => null, estimate: routes(90), hash },
    );
    const starts = options.map((option) => option.start.getTime());

    expect(starts).not.toContain(kst("2026-11-02", "12:00").getTime());
    expect(starts).not.toContain(kst("2026-11-02", "13:00").getTime());
    expect(starts).toContain(kst("2026-11-02", "14:00").getTime());
  });

  it("tries the participants' usual places, then a place between them, when the host has none", async () => {
    const between = vi.fn(async () => "Middle Station");
    const options = await findGroupOptions(
      search({
        hostPlaces: [],
        participants: [participant("a", { usualPlace: ref("신촌") }), participant("b", { usualPlace: ref("잠실") })],
      }),
      { between, estimate: routes(10), hash },
    );

    expect(options[0]?.place).toMatch(/신촌|잠실/);
    expect(between).not.toHaveBeenCalled();
  });

  it("looks for a place between the participants while fewer than three options fit everyone", async () => {
    // One two-hour opening in the range gives one time at each place.
    const between = vi.fn(async () => "Middle Station");
    await findGroupOptions(
      search({
        durationMinutes: 120,
        host: { ...HOST, weeklyWindows: weekdays("10:00", "12:00") },
        participants: [participant("a", { usualPlace: ref("신촌") }), participant("b", { usualPlace: ref("잠실") })],
        range: { end: kst("2026-11-03", "00:00"), start: kst("2026-11-02", "00:00") },
      }),
      { between, estimate: routes(10), hash },
    );

    expect(between).toHaveBeenCalledWith(["신촌", "잠실"]);
  });

  it("offers online times when there is no place to meet", async () => {
    const options = await findGroupOptions(search({ hostPlaces: [] }), { between: async () => null, estimate: routes(10), hash });

    expect(options.length).toBeGreaterThan(0);
    expect(options.every((option) => option.mode === "online" && option.place === null)).toBe(true);
  });

  it("offers nothing online without Google Meet", async () => {
    const options = await findGroupOptions(search({ hostPlaces: [], meetAvailable: false }), { between: async () => null, estimate: routes(10), hash });

    expect(options).toEqual([]);
  });

  it("orders times inside the participants' preferred hours first", async () => {
    const options = await findGroupOptions(
      search({ participants: [participant("a", { preferredHours: [{ end: "17:00", start: "15:00" }] }), participant("b", { preferredHours: [{ end: "17:00", start: "15:00" }] })] }),
      { between: async () => null, estimate: routes(10), hash },
    );
    const clock = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Seoul" });

    expect(clock.format(options[0]!.start) >= "15:00").toBe(true);
  });

  it("finds the one evening everyone is free in a long range the host is mostly free in", async () => {
    // Two weeks, the host free 10:00–21:00 every weekday: far more host times
    // than the engine keeps. Only the second Thursday evening is free for both.
    const range = { end: kst("2026-11-16", "00:00"), start: kst("2026-11-02", "00:00") };
    const everyDay = (until: Date) => [busy(range.start, until), busy(new Date(until.getTime() + 2 * 3_600_000), range.end)];
    const options = await findGroupOptions(
      search({
        host: { ...HOST, weeklyWindows: weekdays("10:00", "21:00") },
        hostPlaces: [ref("강남역"), ref("역삼역")],
        participants: [participant("a", { busy: everyDay(kst("2026-11-12", "19:00")) }), participant("b", { busy: everyDay(kst("2026-11-12", "19:00")) })],
        range,
      }),
      { between: async () => null, estimate: routes(10), hash },
    );

    expect(options.length).toBeGreaterThan(0);
    expect(options.every((option) => option.missing.length === 0 && option.start >= kst("2026-11-12", "19:00") && option.end <= kst("2026-11-12", "21:00"))).toBe(true);
  });

  it("keeps one place per time", async () => {
    const options = await findGroupOptions(search({ hostPlaces: [ref("강남역"), ref("역삼역")] }), { between: async () => null, estimate: routes(10), hash });
    const starts = options.map((option) => option.start.getTime());

    expect(new Set(starts).size).toBe(starts.length);
  });
});

// A meeting with no host (group-chat-scheduling design 12): the grid's hours
// as the only rules, times with no place, on the half hour.
describe("a meeting with no host's options", () => {
  const hostless = (overrides: Partial<GroupSearch> = {}) =>
    search({ host: hostlessRules("Asia/Seoul"), hostPlaces: [], meetAvailable: false, unplaced: true, ...overrides });

  it("finds times inside 08:00 to midnight every day from the answers alone, with no place, on the half hour", async () => {
    // Free only Saturday 19:00 to 21:00 (a weekend: no host hours would allow it).
    const blocked = (who: string) =>
      participant(who, { busy: [busy(kst("2026-11-07", "00:00"), kst("2026-11-07", "19:00")), busy(kst("2026-11-07", "21:00"), kst("2026-11-08", "00:00"))] });
    const between = vi.fn(async () => null);
    const options = await findGroupOptions(
      hostless({ participants: [blocked("a"), blocked("b")], range: { end: kst("2026-11-08", "00:00"), start: kst("2026-11-07", "00:00") } }),
      { between, estimate: routes(10), hash },
    );
    expect(options.map((option) => [option.start.toISOString(), option.mode, option.place, option.missing])).toEqual([
      [kst("2026-11-07", "19:00").toISOString(), "unplaced", null, []],
      [kst("2026-11-07", "19:30").toISOString(), "unplaced", null, []],
      [kst("2026-11-07", "20:00").toISOString(), "unplaced", null, []],
    ]);
    expect(between).not.toHaveBeenCalled();
  });

  it("keeps only half-hour starts under the engine's cap, so a common free time starting at :15 is still found for everyone", async () => {
    // Fourteen days; A is busy 08:00 to 13:15 every day, B is free.
    const days = Array.from({ length: 14 }, (_, index) => `2026-11-${String(2 + index).padStart(2, "0")}`);
    const busyA = participant("a", { busy: days.map((date) => busy(kst(date, "08:00"), kst(date, "13:15"))) });
    const options = await findGroupOptions(
      hostless({ participants: [busyA, participant("b")], range: { end: kst("2026-11-16", "00:00"), start: kst("2026-11-02", "00:00") } }),
      { between: vi.fn(async () => null), estimate: routes(10), hash },
    );
    expect(options.length).toBeGreaterThanOrEqual(OPTIONS_SHOWN);
    for (const option of options) {
      expect(option.missing).toEqual([]);
      const local = new Date(option.start.getTime() + 9 * 3_600_000);
      expect(local.getUTCMinutes() % 30).toBe(0);
      expect(local.getUTCHours() * 60 + local.getUTCMinutes()).toBeGreaterThanOrEqual(13 * 60 + 30);
    }
  });

  it("spreads its first options across the evening, the afternoon and the morning of different days, and none before 10:00", async () => {
    const options = await findGroupOptions(
      hostless({ participants: [participant("a"), participant("b")], range: { end: kst("2026-11-16", "00:00"), start: kst("2026-11-02", "00:00") } }),
      { between: vi.fn(async () => null), estimate: routes(10), hash },
    );
    const first = options.slice(0, OPTIONS_SHOWN).map((option) => new Date(option.start.getTime() + 9 * 3_600_000));
    const hours = first.map((date) => date.getUTCHours());
    expect(hours[0]).toBeGreaterThanOrEqual(18);
    expect(hours[1]).toBeGreaterThanOrEqual(13);
    expect(hours[1]).toBeLessThan(18);
    expect(hours[2]).toBeGreaterThanOrEqual(10);
    expect(hours[2]).toBeLessThan(13);
    expect(new Set(first.map((date) => date.toISOString().slice(0, 10))).size).toBe(OPTIONS_SHOWN);
    // The hours before 10:00 come only after every evening, afternoon and morning time kept.
    const local = options.map((option) => new Date(option.start.getTime() + 9 * 3_600_000).getUTCHours());
    const firstEarly = local.findIndex((hour) => hour < 10);
    if (firstEarly >= 0) expect(local.slice(firstEarly).every((hour) => hour < 10 || hour >= 22)).toBe(true);
  });

  it("never offers a time before 08:00, and offers the most people's times when none fits everyone", async () => {
    const early = participant("a", { busy: [busy(kst("2026-11-07", "08:00"), kst("2026-11-08", "00:00"))] });
    const options = await findGroupOptions(
      hostless({ participants: [early, participant("b")], range: { end: kst("2026-11-08", "00:00"), start: kst("2026-11-07", "00:00") } }),
      { between: vi.fn(async () => null), estimate: routes(10), hash },
    );
    expect(options.length).toBeGreaterThan(0);
    for (const option of options) {
      expect(option.missing).toEqual(["a"]);
      expect(option.start.getTime()).toBeGreaterThanOrEqual(kst("2026-11-07", "08:00").getTime());
      expect(new Date(option.start.getTime() + 9 * 3_600_000).getUTCMinutes() % 30).toBe(0);
    }
  });
});

// A meeting with no host whose call named a place (group-chat-scheduling
// design 24): in person at that place, each participant's trips checked.
describe("a meeting with no host and a place", () => {
  const place = ref("강남역");
  const saturday = { end: kst("2026-11-08", "00:00"), start: kst("2026-11-07", "00:00") };
  const placed = (participants: GroupParticipantInput[]) =>
    search({ host: { ...hostlessRules("Asia/Seoul"), meetingMode: "in_person" }, hostPlaces: [], meetAvailable: false, meetingPlace: place, participants, range: saturday, unplaced: true });
  // Busy until 17:00 at their own place, free after.
  const afternoonAt = (who: string, at: string | null, painted = false) => participant(who, { busy: [busy(kst("2026-11-07", "08:00"), kst("2026-11-07", "17:00"), at)], painted });
  // 판교 to 강남역 takes 90 minutes, 신촌 to 강남역 30; anything else is not estimated.
  const minutes: Record<string, number> = { 신촌: 30, 판교: 90 };
  const estimate = vi.fn(async (queries: readonly LegQuery[]) => {
    const { legQueryKey } = await import("./feasibility");
    return new Map<string, RouteOutcome>(
      queries.filter((query) => query.origin in minutes).map((query) => [legQueryKey(query), { durationSeconds: minutes[query.origin]! * 60, outcome: "route" }]),
    );
  });

  const opts = { between: vi.fn(async () => null), estimate, hash };
  const at1730 = kst("2026-11-07", "17:30").getTime();

  it("offers times at the place only, and drops a time a participant cannot reach from their last event", async () => {
    const options = await findGroupOptions(placed([afternoonAt("a", "판교"), afternoonAt("b", "신촌"), afternoonAt("c", "신촌")]), opts);
    expect(options.length).toBeGreaterThan(0);
    expect(options.every((option) => option.mode === "in_person" && option.place === "강남역")).toBe(true);
    // A leaves 판교 at 17:00 and arrives at 18:30: no option that fits everyone starts before then.
    const full = options.filter((option) => option.missing.length === 0);
    expect(full.length).toBeGreaterThan(0);
    expect(full.every((option) => option.start.getTime() >= kst("2026-11-07", "18:30").getTime())).toBe(true);
    // Three answered with Google, and no trip of theirs is too long or unestimated.
    expect(full.every((option) => option.travelChecked)).toBe(true);
    // A time A's trip is too long for, which B and C make, says nothing about travel.
    const dropped = options.filter((option) => option.missing.includes("a"));
    expect(dropped.every((option) => !option.travelChecked)).toBe(true);
  });

  it("keeps a time whose trip the route service cannot estimate, and then says nothing about travel", async () => {
    const options = await findGroupOptions(placed([afternoonAt("a", "어딘가 먼 곳"), afternoonAt("b", "신촌"), afternoonAt("c", "신촌")]), opts);
    expect(options.some((option) => option.start.getTime() === at1730 && option.missing.length === 0)).toBe(true);
    expect(options.every((option) => !option.travelChecked)).toBe(true);
  });

  it("claims travel only from three members who answered with Google, and a member with no event that day does not withhold it", async () => {
    // One and two Google members: never, whatever their trips.
    for (const members of [[afternoonAt("a", "신촌")], [afternoonAt("a", "신촌"), afternoonAt("b", "신촌")]]) {
      expect((await findGroupOptions(placed(members), opts)).every((option) => !option.travelChecked)).toBe(true);
    }
    // Two Google members and a painted one are still fewer than three Google members.
    const withPainted = await findGroupOptions(placed([afternoonAt("a", "신촌"), afternoonAt("b", "신촌"), afternoonAt("c", null, true)]), opts);
    expect(withPainted.every((option) => !option.travelChecked)).toBe(true);
    // Three Google members, one of them free all day: the claim stands.
    const three = await findGroupOptions(placed([afternoonAt("a", "신촌"), afternoonAt("b", "신촌"), participant("c")]), opts);
    expect(three.find((option) => option.start.getTime() === at1730)?.travelChecked).toBe(true);
    // Three Google members, one whose event has no place: its trip is unresolved, so no claim.
    const unplaced = await findGroupOptions(placed([afternoonAt("a", "신촌"), afternoonAt("b", "신촌"), afternoonAt("c", null)]), opts);
    expect(unplaced.find((option) => option.start.getTime() === at1730)?.travelChecked).toBe(false);
  });

  it("leaves a meeting with no place unplaced, with no travel claim", async () => {
    const options = await findGroupOptions(
      search({ host: hostlessRules("Asia/Seoul"), hostPlaces: [], meetAvailable: false, participants: [afternoonAt("a", "판교")], range: saturday, unplaced: true }),
      { between: vi.fn(async () => null), estimate, hash },
    );
    expect(options.every((option) => option.mode === "unplaced" && option.place === null && !option.travelChecked)).toBe(true);
    expect(options.some((option) => option.start.getTime() === kst("2026-11-07", "17:00").getTime())).toBe(true);
  });
});

// A meal named in the purpose keeps the options in its hours (group-chat-scheduling design 21).
describe("mealHours and withinMeal", () => {
  it("reads one meal from the purpose, and none from two or from none", () => {
    expect(mealHours("저녁먹을 일정")).toEqual({ end: "22:00", label: "저녁", start: "17:00" });
    expect(mealHours("팀 회식")).toEqual({ end: "22:00", label: "저녁", start: "17:00" });
    expect(mealHours("점심 약속")).toEqual({ end: "14:00", label: "점심", start: "11:00" });
    expect(mealHours("스터디")).toBeNull();
    expect(mealHours("점심이나 저녁")).toBeNull();
    expect(mealHours(null)).toBeNull();
  });

  it("narrows the windows to the meal, and keeps them when none meets it", () => {
    const day = (start: string, end: string) => ({ end, start, weekday: "friday" as const });
    expect(withinMeal([day("08:00", "24:00")], mealHours("저녁"))).toEqual([day("17:00", "22:00")]);
    expect(withinMeal([day("09:00", "18:00")], mealHours("저녁"))).toEqual([day("17:00", "18:00")]);
    expect(withinMeal([day("09:00", "12:00")], mealHours("저녁"))).toEqual([day("09:00", "12:00")]);
    expect(withinMeal([day("08:00", "24:00")], null)).toEqual([day("08:00", "24:00")]);
  });
});
