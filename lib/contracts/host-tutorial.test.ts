import { describe, expect, it } from "vitest";
import { TUTORIAL_FEEDBACK, TUTORIAL_TEXT } from "./host-tutorial";

// The tutorial offer (issue #377): it says what the tutorial is before asking
// and the Korean gives the host a natural way to accept in chat.
describe("tutorial offer", () => {
  it("explains the sample request before the question", () => {
    expect(TUTORIAL_TEXT.en.offer).toMatch(/^❓ Practice a sample request:[^?]*No real guest gets a message\. Try it\?$/);
    expect(TUTORIAL_TEXT.ko.offer).toBe("❓ 샘플 요청으로 예약 튜토리얼을 해보실래요? 가상 게스트의 요청을 승인하거나 바꿀 수 있어요. 원하시면 '튜토리얼 해볼래'라고 답변해주세요.");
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
