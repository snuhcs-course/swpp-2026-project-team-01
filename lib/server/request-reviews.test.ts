import { describe, expect, it } from "vitest";
import { checkTimes, intentProblem, localPatchSchema, splitStatedPatch, storedPatch } from "./request-reviews";

const at = (iso: string) => Date.parse(iso);

describe("storedPatch", () => {
  it("turns a meeting link into a link plan and keeps times as stated", () => {
    const times = [{ effect: "only" as const, from: "2026-11-02", to: "2026-11-02", start: "10:00", end: "11:00" }];
    expect(storedPatch({ meetingLink: "https://meet.example.test/x", times })).toEqual({
      linkPlan: { kind: "requester_link", url: "https://meet.example.test/x" },
      times,
    });
  });

  it("accepts statements of every effect and refuses ones that say nothing", () => {
    expect(localPatchSchema.safeParse({ times: [{ effect: "prefer", weekdays: ["monday"], start: "12:00", end: "18:00" }, { effect: "exclude", weekdays: ["friday"] }, { effect: "only", start: "15:00" }] }).success).toBe(true);
    expect(localPatchSchema.safeParse({ times: [{ effect: "only" }] }).success).toBe(false);
    expect(localPatchSchema.safeParse({ times: [{ effect: "only", start: "12:00", end: "12:00" }] }).success).toBe(false);
    expect(localPatchSchema.safeParse({ times: [{ effect: "only", from: "2026-11-09", to: "2026-11-02" }] }).success).toBe(false);
    expect(localPatchSchema.safeParse({ times: [{ effect: "only", from: "2026-02-30" }] }).success).toBe(false);
    expect(localPatchSchema.safeParse({ times: [] }).success).toBe(true);
  });
});

describe("checkTimes", () => {
  const day = { effect: "only" as const, from: "2026-11-02", to: "2026-11-02", start: "19:00", end: "20:00" };
  const seoul = { timezone: "Asia/Seoul" };

  it("allows what is left of a time that has begun, and refuses one wholly past", () => {
    // 19:00–20:00 Seoul is 10:00–11:00 UTC.
    expect(checkTimes(seoul, { times: [day] }, at("2026-11-02T10:01:00Z"))).toBeNull();
    expect(checkTimes(seoul, { times: [{ ...day, to: "2026-11-01", from: "2026-11-01" }] }, at("2026-11-02T10:01:00Z"))).toBe("past_window");
  });

  it("fits the times to the duration merged from the patch and the details", () => {
    const now = at("2026-11-01T00:00:00Z");
    expect(checkTimes({ ...seoul, durationMinutes: 90 }, { times: [day] }, now)).toBe("too_short");
    expect(checkTimes({ ...seoul, durationMinutes: 30 }, { durationMinutes: 90, times: [day] }, now)).toBe("too_short");
    expect(checkTimes({ ...seoul, durationMinutes: 30, times: [day] }, { durationMinutes: 90 }, now)).toBe("too_short");
    expect(checkTimes(seoul, { times: [day] }, now)).toBeNull();
  });

  it("checks nothing for preferences alone", () => {
    expect(checkTimes(seoul, { times: [{ effect: "avoid", weekdays: ["monday"] }] }, at("2026-11-02T10:01:00Z"))).toBeNull();
  });
});

describe("intentProblem", () => {
  it("requires a patch for details and availability and none for question and unknown", () => {
    expect(intentProblem({ clarifications: [], intent: "details", patch: null })).toBe("empty_patch");
    expect(intentProblem({ clarifications: ["missing_date"], intent: "question", patch: { purpose: "x" } })).toBe("patch_on_question");
    expect(intentProblem({ clarifications: [], intent: "unknown", patch: null })).toBe("missing_clarification");
    expect(intentProblem({ clarifications: ["booked"], intent: "question", patch: null })).toBe("unsupported_clarification");
    expect(intentProblem({ clarifications: ["missing_time"], intent: "question", patch: null })).toBeNull();
  });
});

describe("splitStatedPatch (#411)", () => {
  const window = { effect: "only" as const, from: "2099-03-02", to: "2099-03-02", start: "10:00", end: "12:00" };
  const afternoon = { effect: "prefer" as const, from: "2099-03-02", to: "2099-03-02", start: "12:00", end: "18:00" };
  const fresh = { durationMinutes: 60, mode: null, purpose: null };

  it("applies explicit details and times at once, holding nothing", () => {
    const patch = { mode: "in_person" as const, location: "Gangnam Station", purpose: "Investment advice", times: [window] };
    expect(splitStatedPatch(fresh, patch)).toEqual({ applied: patch, changes: true, held: null });
  });

  it("holds assumed time bounds and applies the stated purpose and form", () => {
    const patch = { mode: "online" as const, purpose: "Investment advice", times: [window, afternoon] };
    expect(splitStatedPatch(fresh, patch, { time: true })).toEqual({
      applied: { mode: "online", purpose: "Investment advice" },
      changes: true,
      held: { times: [window, afternoon] },
    });
  });

  it("holds in person and its place when the form was taken from a named place (#378)", () => {
    const patch = { location: "강남역", mode: "in_person" as const, purpose: "투자 상담" };
    expect(splitStatedPatch(fresh, patch, { mode: true })).toEqual({
      applied: { purpose: "투자 상담" },
      changes: true,
      held: { location: "강남역", mode: "in_person" },
    });
    expect(splitStatedPatch(fresh, { location: "강남역", mode: "in_person" }, { mode: true })).toMatchObject({ applied: null });
  });

  it("holds a value that differs from what the request holds, and the times that must fit a changed length", () => {
    const held = splitStatedPatch({ durationMinutes: 60, mode: "online", purpose: "Old" }, { durationMinutes: 30, mode: "online", times: [window] });
    expect(held).toEqual({ applied: { mode: "online" }, changes: false, held: { durationMinutes: 30, times: [window] } });

    const changedPurpose = splitStatedPatch({ purpose: "Old" }, { purpose: "New", travelMode: "transit" });
    expect(changedPurpose).toEqual({ applied: { travelMode: "transit" }, changes: true, held: { purpose: "New" } });
  });

  it("treats the same value as stated, and an empty stored value as not yet held", () => {
    expect(splitStatedPatch({ durationMinutes: 60, mode: "online" }, { durationMinutes: 60, mode: "online" })).toEqual({
      applied: { durationMinutes: 60, mode: "online" },
      changes: false,
      held: null,
    });
    expect(splitStatedPatch({ location: null }, { location: "Seongsu" })).toMatchObject({ applied: { location: "Seongsu" }, held: null });
  });

  it("keeps name and email for the protected review", () => {
    expect(splitStatedPatch(fresh, { contactName: "Grace", purpose: "Lunch" })).toEqual({
      applied: { purpose: "Lunch" },
      changes: true,
      held: { contactName: "Grace" },
    });
  });

  it("applies a new set of times over earlier ones without a card", () => {
    const earlier = { times: [{ ...window, from: "2099-03-01", to: "2099-03-01" }] };
    expect(splitStatedPatch(earlier, { times: [window] })).toMatchObject({ applied: { times: [window] }, held: null });
  });

  it("holds the place, link and travel with a change of form", () => {
    expect(splitStatedPatch({ mode: "online" }, { location: "성수", mode: "in_person", purpose: "Coffee" })).toEqual({
      applied: { purpose: "Coffee" },
      changes: true,
      held: { location: "성수", mode: "in_person" },
    });
  });

  it("compares stored values regardless of key order", () => {
    const stored = { linkPlan: { url: "https://meet.example.test/x", kind: "requester_link" as const } };
    const restated = { linkPlan: { kind: "requester_link" as const, url: "https://meet.example.test/x" } };
    expect(splitStatedPatch(stored, restated)).toEqual({ applied: restated, changes: false, held: null });
  });
});
