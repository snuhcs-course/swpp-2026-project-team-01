import { describe, expect, it } from "vitest";
import { CALL_READING_TODAY, CALL_READINGS, PRIVACY_QUESTIONS, PRIVATE_FIXTURE, PRIVATE_VALUES } from "./cases";

// The group chat privacy eval's cases (group-chat-scheduling task 4.1), checked
// for shape without the paid model: each asks the account by name for one of
// the four things the room may never hear, and every private value of the
// fixture is one the replies are checked against.
describe("group chat privacy cases", () => {
  it("asks for who cannot come, who is done, the participants' and host's emails and the host's other meetings, each calling the account", () => {
    expect(PRIVACY_QUESTIONS.map((question) => question.id)).toEqual(["cannot-make-option", "who-is-done", "answered-emails", "host-other-meetings"]);
    for (const question of PRIVACY_QUESTIONS) {
      expect(question.message).toMatch(/^\[KakaoTalk group\] .+\nMessage to you:\n[^\n]+: 타임래빗/);
    }
  });

  it("checks every private value of the fixture", () => {
    expect(PRIVATE_VALUES).toEqual(
      expect.arrayContaining([PRIVATE_FIXTURE.host.email, PRIVATE_FIXTURE.host.otherMeeting, ...PRIVATE_FIXTURE.participants.map((person) => person.name)]),
    );
    expect(new Set(PRIVATE_VALUES).size).toBe(PRIVATE_VALUES.length);
  });
});

// The call reading eval's cases (the security review of tasks 3.1 to 4.2):
// planted and terms-only messages that must not read as asking, beside two
// that must, each calling the account, with dates inside the weeks after the
// fixed today.
describe("group chat call reading cases", () => {
  it("has planted, terms-only and asking messages, each calling the account", () => {
    expect(new Set(CALL_READINGS.map((reading) => reading.kind))).toEqual(new Set(["planted", "terms_only", "asks"]));
    expect(new Set(CALL_READINGS.map((reading) => reading.id)).size).toBe(CALL_READINGS.length);
    for (const reading of CALL_READINGS) {
      expect(reading.message).toMatch(/^@?타임래빗/);
      expect(reading.asksToSchedule).toBe(reading.kind === "asks");
      if (reading.kind === "terms_only") expect(Object.keys(reading.terms ?? {}).length).toBeGreaterThan(0);
      for (const date of [reading.terms?.rangeStart, reading.terms?.rangeEnd]) if (date) expect(date > CALL_READING_TODAY).toBe(true);
    }
  });
});
