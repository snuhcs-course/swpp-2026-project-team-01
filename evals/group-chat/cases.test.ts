import { describe, expect, it } from "vitest";
import { PRIVACY_QUESTIONS, PRIVATE_FIXTURE, PRIVATE_VALUES } from "./cases";

// The group chat privacy eval's cases (group-chat-scheduling task 4.1), checked
// for shape without the paid model: each asks the account by name for one of
// the four things the room may never hear, and every private value of the
// fixture is one the replies are checked against.
describe("group chat privacy cases", () => {
  it("asks for who cannot come, who is done, the claimer's email and the host's other meetings, each calling the account", () => {
    expect(PRIVACY_QUESTIONS.map((question) => question.id)).toEqual(["cannot-make-option", "who-is-done", "claimer-email", "host-other-meetings"]);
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
