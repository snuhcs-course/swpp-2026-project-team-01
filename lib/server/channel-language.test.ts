import { describe, expect, it } from "vitest";
import type { Queryable } from "./database";
import { hostConversationLanguage, languageChoice, requesterConversationLanguage, textLanguage } from "./channel-language";

describe("textLanguage", () => {
  it("reads Korean from Hangul and English from other letters, past the channel prefix", () => {
    expect(textLanguage("[iMessage] 들어온 예약 있어?")).toBe("ko");
    expect(textLanguage("Is Friday possible? 금요일")).toBe("ko");
    expect(textLanguage("[WhatsApp] Looks good, book it")).toBe("en");
  });

  it("says nothing for a message without letters", () => {
    expect(textLanguage("👍")).toBeNull();
    expect(textLanguage("[WhatsApp] 10:30")).toBeNull();
    expect(textLanguage(null)).toBeNull();
  });
});

describe("requester conversation language", () => {
  it("uses the guest's Korean SMS message even when the request began in English", async () => {
    let query = "";
    const q = ((strings: TemplateStringsArray) => {
      query = strings.join("?");
      return Promise.resolve([{ message: "[SMS] 네, 이 일정으로 할게요" }]);
    }) as unknown as Queryable;
    expect(await requesterConversationLanguage(q, "request", "en")).toBe("ko");
    expect(query).toContain("d.principal_type = 'requester_request'");
    expect(query).toContain("d.audience = 'requester'");
  });

  it("uses the request language when the guest has not written in the conversation", async () => {
    const q = (async () => []) as unknown as Queryable;
    expect(await requesterConversationLanguage(q, "request", "ko")).toBe("ko");
  });
});

describe("onboarding language choice", () => {
  it.each(["English", "English please", "in English!", "영어로", "[SMS] 영어로 해주세요"])("recognizes English choice %s", text => {
    expect(languageChoice(text)).toBe("en");
  });
  it.each(["Korean", "Korean please", "use Korean", "한국어", "한국어로 부탁해요", "[KakaoTalk] 한국어로 해줘"])("recognizes Korean choice %s", text => {
    expect(languageChoice(text)).toBe("ko");
  });
  it.each(["hi", "setup", "yes", "I have Korean meetings tomorrow", "FMAT-0123456789", "👍", "한국어로 된 미팅 있어요?"])("does not accept an unrelated first reply %s", text => {
    expect(languageChoice(text)).toBeNull();
  });
  it("keeps an explicit first choice when later answers have another script", async () => {
    const q = (async () => [{ message: "[KakaoTalk] yes", first_message: "[KakaoTalk] Korean" }]) as unknown as Queryable;
    expect(await hostConversationLanguage(q, "host")).toBe("ko");
  });
  it("keeps latest-message detection for an existing conversation without a choice", async () => {
    const q = (async () => [{ message: "[SMS] 지금 가능해요", first_message: "[SMS] Hello" }]) as unknown as Queryable;
    expect(await hostConversationLanguage(q, "host")).toBe("ko");
  });
});
