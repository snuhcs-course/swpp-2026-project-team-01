import { describe, expect, it, vi } from "vitest";
import type { Queryable } from "./database";
import { awaitingHostLanguage, firstCalendarStepKey, firstCalendarStepPending, HOST_INTRODUCTION, HOST_LANGUAGE_QUESTION, HOST_ONBOARDING_WELCOME } from "./host-onboarding-language";

function query(rows: unknown[][]) {
  return vi.fn(async () => rows.shift() ?? []) as unknown as Queryable;
}

describe("new host language gate", () => {
  it("puts Thyme's identity and purpose before the English language question, with no tutorial", () => {
    expect(HOST_ONBOARDING_WELCOME).toBe(`${HOST_INTRODUCTION}\n\n${HOST_LANGUAGE_QUESTION}`);
    expect(HOST_INTRODUCTION).toBe("Hi, I'm Thyme, your scheduling assistant. I'll help you set up your meeting availability.");
    expect(HOST_LANGUAGE_QUESTION).toBe("Which language would you like me to use? English or 한국어?");
    expect(HOST_ONBOARDING_WELCOME).not.toMatch(/quick steps|1\/4|2\/4/);
  });
  it("waits before the first accepted input", async () => {
    expect(await awaitingHostLanguage(query([[], []]), "host")).toBe(true);
  });
  it("does not restart a configured host", async () => {
    const q = query([[{ exists: 1 }]]);
    expect(await awaitingHostLanguage(q, "host")).toBe(false);
    expect(q).toHaveBeenCalledTimes(1);
  });
  it("continues an already-started conversation or a retried language input", async () => {
    expect(await awaitingHostLanguage(query([[], [{ id: "accepted-choice" }]]), "host")).toBe(false);
  });
  it("holds the hours prompt until the first calendar step is recorded", async () => {
    expect(await firstCalendarStepPending(query([[{ message: "[KakaoTalk] 한국어" }], []]), "host", "binding")).toBe(true);
    const recorded = query([[{ message: "[KakaoTalk] 한국어" }], [{ id: "calendar-step" }]]);
    expect(await firstCalendarStepPending(recorded, "host", "binding")).toBe(false);
    expect(firstCalendarStepKey("binding")).toBe("onboarding-calendar:binding");
  });
  it("does not alter an existing conversation that did not start with a language choice", async () => {
    const existing = query([[{ message: "[KakaoTalk] Hello" }]]);
    expect(await firstCalendarStepPending(existing, "host", "binding")).toBe(false);
    expect(existing).toHaveBeenCalledTimes(1);
  });
});
