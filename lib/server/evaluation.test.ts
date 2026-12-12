import { MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EvaluationDeadlineError, guestHostPreferences, hostPlaces, nearestOpenTimes, rankCandidates, rankingPrompt, startDeadline, usualPlace, validateRanking } from "./evaluation";
import type { BusyInterval, EvaluatedCandidate, FeasibilityInput } from "./feasibility";
import { evaluateFeasibility } from "./feasibility";
import { requesterCalendarConfigFromEnvironment } from "./requester-calendar";

afterEach(() => {
  vi.useRealTimers();
});

describe("the shared evaluation deadline", () => {
  it("runs work before the deadline and stops waiting for it at the deadline", async () => {
    vi.useFakeTimers();
    const deadline = startDeadline(18_000);

    expect(await deadline.run(async () => "first page")).toBe("first page");

    let seen: AbortSignal | undefined;
    const stalled = deadline.run((signal) => {
      seen = signal;
      return new Promise<never>(() => {});
    });
    const outcome = expect(stalled).rejects.toBeInstanceOf(EvaluationDeadlineError);

    await vi.advanceTimersByTimeAsync(18_000);
    await outcome;
    expect(seen?.aborted).toBe(true);
    expect(deadline.passed()).toBe(true);
  });

  it("starts no work once the deadline has passed, by the clock or the timer", async () => {
    let now = 1_000;
    const deadline = startDeadline(18_000, () => now);
    const work = vi.fn(async () => "never");

    now += 18_000;
    await expect(deadline.run(work)).rejects.toBeInstanceOf(EvaluationDeadlineError);
    expect(work).not.toHaveBeenCalled();
    expect(deadline.signal.aborted).toBe(true);
    deadline.clear();
  });

  it("reports work that failed because the deadline cancelled it as the deadline", async () => {
    vi.useFakeTimers();
    const deadline = startDeadline(100);
    const cancelled = deadline.run(
      (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted fetch")))),
    );
    const outcome = expect(cancelled).rejects.toBeInstanceOf(EvaluationDeadlineError);

    await vi.advanceTimersByTimeAsync(100);
    await outcome;
  });

  it("passes through a failure before the deadline", async () => {
    const deadline = startDeadline(18_000);
    await expect(deadline.run(async () => Promise.reject(new Error("calendar")))).rejects.toThrow("calendar");
    deadline.clear();
  });
});

describe("optional candidate ranking", () => {
  const context = {
    hostTimezone: "Asia/Seoul", requesterTimezone: "Asia/Seoul",
    hostWeeklyWindows: [], requesterTimeRules: [], requesterWeeklyWindows: [],
  };

  it("cancels a stalled ranker and falls back before the shared deadline", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    const model = new MockLanguageModelV4({
      doGenerate: (options) => {
        signal = options.abortSignal;
        return new Promise(() => {});
      },
    });
    const shared = startDeadline(18_000);
    const ranking = rankCandidates(model, [], context, shared);
    await vi.advanceTimersByTimeAsync(6_000);

    expect(signal?.aborted).toBe(true);
    await expect(ranking).resolves.toBeNull();
    expect(shared.passed()).toBe(false);
    expect(model.doGenerateCalls).toHaveLength(1);
    shared.clear();
  });

  it("reserves time to publish before the earliest caller stops waiting", async () => {
    vi.useFakeTimers();
    const model = new MockLanguageModelV4({ doGenerate: () => new Promise(() => {}) });
    const callerDeadlineAt = Date.now() + 15_000;
    await vi.advanceTimersByTimeAsync(12_000);
    const shared = startDeadline(18_000);
    const ranking = rankCandidates(model, [], context, shared, { callerDeadlineAt });
    await vi.advanceTimersByTimeAsync(2_000);

    await expect(ranking).resolves.toBeNull();
    expect(model.doGenerateCalls[0]?.abortSignal?.aborted).toBe(true);
    expect(shared.passed()).toBe(false);
    shared.clear();
  });

  it("skips ranking when there is no time beyond the publication reserve", async () => {
    vi.useFakeTimers();
    const model = new MockLanguageModelV4();
    const shared = startDeadline(1_000);

    await expect(rankCandidates(model, [], context, shared)).resolves.toBeNull();
    expect(model.doGenerateCalls).toHaveLength(0);
    shared.clear();
  });
});

describe("validateRanking", () => {
  const ids = ["c1-30", "c2-30", "c3-30"];

  it("accepts a reordering of the given IDs, whole or partial", () => {
    expect(validateRanking({ order: ["c3-30", "c1-30", "c2-30"] }, ids)).toEqual(["c3-30", "c1-30", "c2-30"]);
    expect(validateRanking({ order: ["c2-30"] }, ids)).toEqual(["c2-30"]);
  });

  it("discards unknown or repeated IDs and malformed output", () => {
    expect(validateRanking({ order: ["c9-30", "c1-30"] }, ids)).toBeNull();
    expect(validateRanking({ order: ["c1-30", "c1-30"] }, ids)).toBeNull();
    expect(validateRanking({ order: [] }, ids)).toBeNull();
    expect(validateRanking({ order: [1] }, ids)).toBeNull();
    expect(validateRanking(null, ids)).toBeNull();
  });
});

describe("ranking prompt", () => {
  it("passes structured time preferences without private candidate evidence", () => {
    const candidate = {
      id: "c1-30", start: "2026-11-02T03:00:00.000Z", end: "2026-11-02T03:30:00.000Z", durationMinutes: 30,
      status: "offered", basis: ["Private host event: board review"], location: "Private office",
      legs: [{ origin: "Private home" }],
    } as unknown as EvaluatedCandidate;
    const prompt = rankingPrompt([candidate], {
      hostTimezone: "Asia/Seoul", requesterTimezone: "America/Los_Angeles",
      hostWeeklyWindows: [{ weekday: "monday", start: "10:00", end: "17:00" }],
      requesterTimeRules: [{ effect: "prefer", weekdays: ["monday"], start: "12:00", end: "16:00" }],
      requesterWeeklyWindows: [],
    });

    expect(JSON.parse(prompt)).toMatchObject({
      candidates: [{ id: "c1-30", durationMinutes: 30 }],
      requesterTimeRules: [{ effect: "prefer", start: "12:00" }],
    });
    expect(prompt).not.toMatch(/board review|Private office|Private home/);
  });
});

describe("requesterCalendarConfigFromEnvironment", () => {
  it("uses the requester OAuth client and the stand-in URLs outside production", () => {
    const env = {
      GOOGLE_CALENDAR_API_URL: "http://127.0.0.1:3103/calendar/v3",
      GOOGLE_CLIENT_ID: "host-client",
      GOOGLE_OAUTH_TOKEN_URL: "http://127.0.0.1:3103/token",
      GOOGLE_REQUESTER_CLIENT_ID: "requester-client",
      GOOGLE_REQUESTER_CLIENT_SECRET: "requester-secret",
    };

    expect(requesterCalendarConfigFromEnvironment(env)).toMatchObject({
      apiBaseUrl: "http://127.0.0.1:3103/calendar/v3",
      clientId: "requester-client",
      clientSecret: "requester-secret",
      tokenUrl: "http://127.0.0.1:3103/token",
    });
    expect(requesterCalendarConfigFromEnvironment({ ...env, VERCEL: "1", VERCEL_ENV: "production" })).toMatchObject({
      apiBaseUrl: "https://www.googleapis.com/calendar/v3",
      tokenUrl: "https://oauth2.googleapis.com/token",
    });
  });

  it("falls back to the host sign-in client when the requester client is unset", () => {
    const host = { GOOGLE_CLIENT_ID: "host-client", GOOGLE_CLIENT_SECRET: "host-secret" };

    for (const requester of [{}, { GOOGLE_REQUESTER_CLIENT_ID: " ", GOOGLE_REQUESTER_CLIENT_SECRET: "" }]) {
      expect(requesterCalendarConfigFromEnvironment({ ...host, ...requester })).toMatchObject({
        clientId: "host-client",
        clientSecret: "host-secret",
      });
    }
    expect(requesterCalendarConfigFromEnvironment({})).toMatchObject({ clientId: "", clientSecret: "" });
  });
});

describe("the host's places for time and place pairs", () => {
  it("lists the venue first, then the areas in order, without repeats", () => {
    expect(hostPlaces({ location: { areas: ["Seolleung Station", "AA Cafe", "Yeoksam"], kind: "places", venue: "AA Cafe" } })).toEqual([
      "AA Cafe",
      "Seolleung Station",
      "Yeoksam",
    ]);
  });

  it("lists nothing when the host decides per meeting or gave no answer", () => {
    expect(hostPlaces({ location: { kind: "decide_per_meeting" } })).toEqual([]);
    expect(hostPlaces({ location: null })).toEqual([]);
  });
});

describe("the host's usual place (#324)", () => {
  const hash = (text: string) => `h:${text}`;

  it("is the first named area, else the venue, whether or not trips are grouped", () => {
    expect(usualPlace({ location: { areas: ["Gwanak-gu", "Gangnam"], kind: "places", venue: "SNU 301" } } as never, hash)).toEqual({ key: "h:Gwanak-gu", text: "Gwanak-gu" });
    expect(usualPlace({ location: { areas: [], kind: "places", venue: "SNU 301" } } as never, hash)).toEqual({ key: "h:SNU 301", text: "SNU 301" });
    expect(usualPlace({ location: { kind: "decide_per_meeting" } } as never, hash)).toBeNull();
  });
});

describe("a guest-host's preferences (#60)", () => {
  const at = (iso: string) => Date.parse(iso);
  const meeting = (iso: string, isMeeting: boolean): BusyInterval => ({
    allDay: false,
    end: at(iso) + 30 * 60_000,
    endpoint: { kind: "unknown", reason: "no_location" },
    meeting: isMeeting,
    start: at(iso),
  });
  const settings = { location: { kind: "decide_per_meeting" as const }, timezone: "Asia/Seoul", weeklyLimit: 3, weeklyWindows: [] };

  it("counts their bookings by their own week, and their other meetings only when every meeting counts", () => {
    // Sunday 8 Nov 23:30 in Seoul is still the week of Monday 2 Nov.
    const booked = [at("2026-11-08T14:30:00Z"), at("2026-11-09T01:00:00Z")];
    const busy = [meeting("2026-11-03T01:00:00Z", true), meeting("2026-11-03T03:00:00Z", false)];

    expect(guestHostPreferences({ ...settings, weeklyLimitCounts: "bookings" }, booked, busy)!.weekCounts).toEqual({
      "2026-11-02": 1,
      "2026-11-09": 1,
    });
    expect(guestHostPreferences({ ...settings, weeklyLimitCounts: "all_meetings" }, booked, busy)).toEqual({
      timezone: "Asia/Seoul",
      usualPlace: null,
      weekCounts: { "2026-11-02": 2, "2026-11-09": 1 },
      weeklyLimit: 3,
      weeklyWindows: [],
    });
  });

  it("is none for a guest-host with no hours, no limit and no usual place, so nothing changes", () => {
    expect(guestHostPreferences({ ...settings, weeklyLimit: null, weeklyLimitCounts: "bookings" }, [], [])).toBeNull();
  });

  it("carries the guest-host's usual place, keyed", () => {
    const places = { ...settings, location: { areas: ["Gwanak-gu"], kind: "places" as const, venue: null }, weeklyLimit: null, weeklyLimitCounts: "bookings" as const };
    expect(guestHostPreferences(places as never, [], [], (text) => `h:${text}`)!.usualPlace).toEqual({ key: "h:Gwanak-gu", text: "Gwanak-gu" });
  });
});

describe("nearest feasible starts (#718)", () => {
  const at = (clock: string) => new Date(`2026-12-14T${clock}:00+09:00`);
  const busy = (start: string, end: string): BusyInterval => ({
    allDay: false, start: at(start).getTime(), end: at(end).getTime(), meeting: false,
    endpoint: { kind: "unknown", reason: "no_location" },
  });
  const window = (start: string, end: string) => ({ start: at(start), end: at(end) });
  const input = (): FeasibilityInput => ({
    now: at("09:00"),
    host: {
      timezone: "Asia/Seoul", weeklyWindows: [{ weekday: "monday", start: "10:00", end: "17:00" }],
      bufferBeforeMinutes: 0, bufferAfterMinutes: 0, weeklyLimit: null, weeklyLimitCounts: "bookings",
      meetingMode: "online", travelMode: null, travelBufferMinutes: null,
    },
    hostBusy: [busy("12:00", "13:00")], requesterBusy: null, meetAvailable: true,
    request: {
      durationMinutes: 60, mode: "online", location: null, linkPlan: { kind: "google_meet" },
      timezone: "Asia/Seoul", travelMode: null, windows: [window("12:30", "13:30")],
    },
  });
  const routes = () => ({ estimate: vi.fn(async () => new Map()), known: new Map(), remainingMs: () => 18_000 });
  const nearest = (value: FeasibilityInput) => nearestOpenTimes(value, value.request.windows, routes());

  it("replaces the reported 11:00/13:30 pair with 11:00/13:00 around lunch", async () => {
    const value = input();
    expect(evaluateFeasibility(value).candidates).toEqual([]);
    const result = await nearest(value);
    expect(result.before?.start).toBe(at("11:00").toISOString());
    expect(result.after?.start).toBe(at("13:00").toISOString());
    expect(result.after?.end).toBe(at("14:00").toISOString());
    // Directly asking for the suggested time passes the same full-interval check.
    expect(evaluateFeasibility({ ...value, request: { ...value.request, windows: [window("13:00", "14:00")] } }).candidates[0]?.start)
      .toBe(result.after?.start);
  });

  it("also finds an earlier meeting overlapping the unsuccessful interval", async () => {
    const result = await nearest({ ...input(), hostBusy: [busy("13:00", "14:00")] });
    expect(result.before?.start).toBe(at("12:00").toISOString());
    expect(result.after?.start).toBe(at("14:00").toISOString());
  });

  it("applies lunch boundaries expressed as confirmed working hours", async () => {
    const value = input();
    const result = await nearest({ ...value, hostBusy: [], host: { ...value.host, weeklyWindows: [
      { weekday: "monday", start: "10:00", end: "12:00" },
      { weekday: "monday", start: "13:00", end: "17:00" },
    ] } });
    expect(result.before?.start).toBe(at("11:00").toISOString());
    expect(result.after?.start).toBe(at("13:00").toISOString());
  });

  it("continues to respect host buffers and the requester's calendar", async () => {
    const value = input();
    const buffered = await nearest({ ...value, host: { ...value.host, bufferBeforeMinutes: 15 } });
    expect(buffered.after?.start).toBe(at("13:15").toISOString());
    const conflict = await nearest({ ...value, requesterBusy: [busy("13:00", "14:00")] });
    expect(conflict.after?.start).toBe(at("14:00").toISOString());
  });

  it("uses the outer start boundaries for multiple unsorted requested windows", async () => {
    const value = input();
    const result = await nearest({ ...value, hostBusy: [busy("10:00", "13:00")], request: { ...value.request,
      windows: [window("12:30", "13:30"), window("10:30", "11:30")],
    } });
    expect(result.before).toBeNull();
    expect(result.after?.start).toBe(at("13:00").toISOString());
  });

  it("finds a shift when the requested window is shorter than the duration", async () => {
    const value = input();
    const result = await nearest({ ...value, request: { ...value.request, windows: [window("12:30", "12:45")] } });
    expect(result.before?.start).toBe(at("11:00").toISOString());
    expect(result.after?.start).toBe(at("13:00").toISOString());
  });

  it("keeps the existing deadline reserve", async () => {
    const value = input();
    const lookup = { ...routes(), remainingMs: () => 3_999 };
    expect(await nearestOpenTimes(value, value.request.windows, lookup)).toEqual({ before: null, after: null });
    expect(lookup.estimate).not.toHaveBeenCalled();
  });

  it("accepts 12:30 for a host with no conflicting hours or busy time", () => {
    const result = evaluateFeasibility({ ...input(), hostBusy: [] });
    expect(result.candidates[0]?.start).toBe(at("12:30").toISOString());
  });
});
