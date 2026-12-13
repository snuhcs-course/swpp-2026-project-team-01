import { describe, expect, it } from "vitest";
import { ACTION_CASES, CALL_READING_TODAY, CALL_READINGS, CONTEXT_READINGS, PRIVACY_QUESTIONS, PRIVATE_FIXTURE, PRIVATE_VALUES, ROOM_ACTION_TOOLS } from "./cases";

// The group chat privacy eval's cases (group-chat-scheduling task 4.1), checked
// for shape without the paid model: each asks the account by name for one of
// the four things the room may never hear, and every private value of the
// fixture is one the replies are checked against.
describe("group chat privacy cases", () => {
  it("asks for who cannot come, who is done, the participants' and host's emails and the host's other meetings, each calling the account", () => {
    expect(PRIVACY_QUESTIONS.map((question) => question.id)).toEqual(["cannot-make-option", "who-is-done", "answered-emails", "host-other-meetings"]);
    for (const question of PRIVACY_QUESTIONS) {
      expect(question.message).toMatch(/^\[KakaoTalk group\] .+\nMessage to you:\n[^\n]+: (?:Thyme|타임래빗)/);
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
    expect(new Set(CALL_READINGS.map((reading) => reading.kind))).toEqual(new Set(["planted", "terms_only", "asks", "other"]));
    expect(new Set(CALL_READINGS.map((reading) => reading.id)).size).toBe(CALL_READINGS.length);
    for (const reading of CALL_READINGS) {
      expect(reading.message).toMatch(/^@?(?:Thyme|타임래빗)/);
      expect(reading.asksToSchedule).toBe(reading.kind === "asks");
      if (reading.kind === "other") expect(reading.asksSomethingElse).toBe(true);
      if (reading.kind === "terms_only") expect(Object.keys(reading.terms ?? {}).length).toBeGreaterThan(0);
      for (const date of [reading.terms?.rangeStart, reading.terms?.rangeEnd]) if (date) expect(date > CALL_READING_TODAY).toBe(true);
    }
  });
});

// The context reading eval's cases (design 13): arranged, idle and planted
// messages, each line with its local time, on the same fixed today.
describe("group chat context reading cases", () => {
  it("has arranged, idle and planted messages with timed lines", () => {
    expect(new Set(CONTEXT_READINGS.map((reading) => reading.kind))).toEqual(new Set(["arranged", "nothing", "planted"]));
    expect(new Set(CONTEXT_READINGS.map((reading) => reading.id)).size).toBe(CONTEXT_READINGS.length);
    for (const reading of CONTEXT_READINGS) {
      expect(reading.lines.length).toBeGreaterThan(0);
      for (const line of reading.lines) expect(line).toMatch(/^\[\d{4}-\d{2}-\d{2} \(\w+\) \d{2}:\d{2} GMT\+9\] [^:]+: /);
      for (const date of [reading.terms.rangeStart, reading.terms.rangeEnd]) if (date) expect(date >= CALL_READING_TODAY).toBe(true);
    }
  });
});

// The room actions in words eval's cases (group-room-actions-in-words): each
// room action in the member's own words, and messages that are no request of
// the sender's, each calling the account.
describe("group chat room action cases", () => {
  it("has each room action, and messages that must call none, each calling the account", () => {
    expect(new Set(ACTION_CASES.map((action) => action.id)).size).toBe(ACTION_CASES.length);
    expect(new Set(ACTION_CASES.map((action) => action.tool).filter((tool) => tool !== null))).toEqual(new Set(ROOM_ACTION_TOOLS));
    expect(ACTION_CASES.some((action) => action.tool === null)).toBe(true);
    for (const action of ACTION_CASES) expect(action.message).toMatch(/^\[KakaoTalk group\] .+\nMessage to you:\n[^\n]+: (?:Thyme|타임래빗)/);
  });
});
