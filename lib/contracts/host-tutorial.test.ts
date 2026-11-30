import { describe, expect, it } from "vitest";
import { TUTORIAL_FEEDBACK, TUTORIAL_TEXT } from "./host-tutorial";

// The tutorial offer (issue #377): it says what the tutorial is before asking,
// that no real person is messaged, and the Korean says the same as the English.
describe("tutorial offer", () => {
  it("explains the sample request before the question", () => {
    expect(TUTORIAL_TEXT.en.offer).toMatch(/^❓ Practice a sample request:[^?]*No real guest gets a message\. Try it\?$/);
    expect(TUTORIAL_TEXT.ko.offer).toMatch(/^❓ 샘플 요청으로 예약을 연습해요\.[^?]*실제 게스트에게는 메시지가 가지 않아요\. 해볼까요\?$/);
  });

  it("calls the sample a sample request in Korean too, as the English does", () => {
    for (const text of [TUTORIAL_TEXT.ko.offer, TUTORIAL_FEEDBACK.ko.approve, TUTORIAL_FEEDBACK.ko.decline, TUTORIAL_FEEDBACK.ko.change]) {
      expect(text).toContain(TUTORIAL_TEXT.ko.sample);
      expect(text).not.toContain("튜토리얼 요청");
    }
    expect(TUTORIAL_TEXT.en.offer).toContain(TUTORIAL_TEXT.en.sample.toLowerCase());
  });

  it("stays one short message", () => {
    for (const language of ["en", "ko"] as const) expect(TUTORIAL_TEXT[language].offer.length).toBeLessThanOrEqual(140);
  });
});
