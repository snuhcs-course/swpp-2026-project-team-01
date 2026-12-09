import { describe, expect, it } from "vitest";
import { GROUP_NAMES } from "./kakaotalk-groups";
import { addressedRest, parseRoomCommand } from "./kakaotalk-room-commands";

// The room's fixed commands (group-chat-scheduling design 7, task 3.1), read
// from the message's text alone. Who sent it decides whether a parsed command
// acts (the integration suite); these say only what is a command at all.
describe("parseRoomCommand", () => {
  const parse = (text: string) => parseRoomCommand(text, GROUP_NAMES);

  it("reads a confirmation with or without the account's name", () => {
    expect(parse("2번으로 확정")).toEqual({ exact: true, kind: "confirm", position: 2 });
    expect(parse("2번 확정")).toEqual({ exact: true, kind: "confirm", position: 2 });
    expect(parse("타임래빗 3번으로 확정!")).toEqual({ exact: true, kind: "confirm", position: 3 });
    expect(parse("@타임래빗, 1 번 확정")).toEqual({ exact: true, kind: "confirm", position: 1 });
  });

  it("reads the help commands from anyone, by slash or by name (design 22)", () => {
    for (const text of ["/help", "/guide", "/도움말", "/HELP", "Thyme 도움말", "@티메 Thyme 사용법", "Thyme help"]) expect(parse(text), text).toEqual({ kind: "help" });
    for (const text of ["help", "도움말", "/help me", "Thyme 도움말 좀"]) expect(parse(text), text).toBeNull();
  });

  it("passes over KakaoTalk mentions in front of a command, as a real room sent them (2026-12-09)", () => {
    expect(parse("@티메 Thyme 2번으로 확정")).toEqual({ exact: true, kind: "confirm", position: 2 });
    expect(parse("@티메 2번으로 확정")).toEqual({ exact: true, kind: "confirm", position: 2 });
    expect(parse("@티메 @김철수 Thyme 마감")).toEqual({ kind: "close" });
    expect(parse("@티메 2번으로 할게요")).toEqual({ exact: false, kind: "confirm", position: 2 });
    // A mention alone, or before an ordinary message, is no command.
    expect(parse("@티메")).toBeNull();
    expect(parse("@티메 마감")).toBeNull();
    expect(parse("@김철수 2번 어때?")).toBeNull();
    // At most three mentions are passed over.
    expect(parse("@a @b @c @d 2번으로 확정")).toBeNull();
  });

  it("reads an organizer's repeated order to confirm, as the same room sent it next (2026-12-09)", () => {
    const chosen = (position: number) => ({ exact: false, kind: "confirm", position });
    expect(parse("@티메 Thyme 2번으로 확정하라고")).toEqual(chosen(2));
    for (const text of ["2번으로 확정하라고", "2번으로 하라니까", "2번 확정해라", "2번으로 확정해 달라고", "2번으로 하라구"]) {
      expect(parse(text), text).toEqual(chosen(2));
    }
    // Asked back, it is still a question.
    expect(parse("2번으로 확정하라고?")).toBeNull();
  });

  it("reads a choice of an option in words, with or without the account's name (design 18)", () => {
    const chosen = (position: number) => ({ exact: false, kind: "confirm", position });
    for (const text of [
      "1번으로 할게요",
      "1번으로 해줘",
      "1번으로 확정해 주세요",
      "1번 확정할게",
      "1번으로 가자",
      "1번째로 해주세요",
      "그럼 1번으로 하자",
      "네, 1번으로 부탁드려요",
      "1번으로 결정!",
      "1번 고고",
      "1번 ㄱㄱ",
      "1번 ㅇㅋ",
      "1번으로 정할게",
      "1번으로 잡아주세요",
      "1번으로 부탁드릴게요",
      "1번으로 하시죠",
      "1번으로 확정했어요",
      "1번으로 할게요 ㅎㅎ",
      "1번으로 하자~~ ㅋㅋ 👍",
      "１번으로 할게요",
      "첫 번째로 할게",
      "첫째로 확정해줘",
    ]) {
      expect(parse(text), text).toEqual(chosen(1));
      expect(parse(`Thyme ${text}`), text).toEqual(chosen(1));
    }
    expect(parse("둘째로 하자")).toEqual(chosen(2));
    expect(parse("세 번째로 확정해 주세요.")).toEqual(chosen(3));
    expect(parse("네 네 번째로 하자")).toEqual(chosen(4));
    expect(parse("12번으로 할게요~")).toEqual(chosen(12));
  });

  it("takes an option with no deciding word as a choice only with the account's name: 번 also counts times", () => {
    for (const text of ["1번", "1번이요", "1번요", "음 1번", "네 1번...", "첫번째", "1번입니다"]) {
      expect(parse(text), text).toBeNull();
      expect(parse(`Thyme ${text}`), text).toEqual({ exact: false, kind: "confirm", position: 1 });
    }
  });

  it("takes a question, a wish, a refusal or a longer sentence about an option as no choice", () => {
    for (const text of [
      "1번 어때?",
      "1번으로 할까",
      "1번으로 할까요?",
      "1번으로 하죠?",
      "1번으로 할래요",
      "1번이 좋을 것 같아",
      "1번이 좋겠어요",
      "2번이 좋을 것 같아 확정하자",
      "1번 말고 2번",
      "1번은 안 돼요",
      "1번으로 하면 좋겠다",
      "1번 가능한 사람?",
      "1번 맛있겠다",
      "1번 요일이 언제야",
      "1",
      "1번 2번 중에 골라줘",
      "두 번 말했어",
      "이번으로 하자",
      "일번으로 하자",
      "1번으로 확정 취소",
      "100번으로 확정",
      `1번으로 할게요${".".repeat(60)}`,
    ]) {
      expect(parse(text), text).toBeNull();
      expect(parse(`Thyme ${text}`), text).toBeNull();
    }
  });

  it("needs the account's name for close, cancel, stop and more", () => {
    expect(parse("타임래빗 마감")).toEqual({ kind: "close" });
    expect(parse("타임래빗아 취소")).toEqual({ kind: "cancel" });
    expect(parse("@TimeRabbit stop")).toEqual({ kind: "stop" });
    expect(parse("timerabbit STOP")).toEqual({ kind: "stop" });
    expect(parse("타임래빗, 그만.")).toEqual({ kind: "stop" });
    expect(parse("타임래빗 더")).toEqual({ kind: "more" });
    expect(parse("타임래빗 다른 시간")).toEqual({ kind: "more" });
    for (const bare of ["마감", "취소", "그만", "stop", "더"]) expect(parse(bare)).toBeNull();
  });

  it("reads the commands by the account's name, Thyme, and by its earlier one", () => {
    expect(parse("Thyme 마감")).toEqual({ kind: "close" });
    expect(parse("@Thyme 취소")).toEqual({ kind: "cancel" });
    expect(parse("thyme, 그만")).toEqual({ kind: "stop" });
    expect(parse("Thyme 더")).toEqual({ kind: "more" });
    expect(parse("Thyme 맞아")).toEqual({ kind: "own_claim" });
    expect(parse("Thyme 2번으로 확정")).toEqual({ exact: true, kind: "confirm", position: 2 });
    expect(parse("타임래빗 마감")).toEqual({ kind: "close" });
    expect(parse("Thymes 마감")).toBeNull();
    expect(parse("Thyme 안녕")).toBeNull();
  });

  it("takes a Korean vocative or honorific after a Latin name, a question mark, and invisible spaces", () => {
    expect(parse("Thyme아 그만")).toEqual({ kind: "stop" });
    expect(parse("Thyme야 취소")).toEqual({ kind: "cancel" });
    expect(parse("Thyme님 마감")).toEqual({ kind: "close" });
    expect(parse("Thyme씨, 더")).toEqual({ kind: "more" });
    expect(parse("Thyme? 마감")).toEqual({ kind: "close" });
    expect(parse("타임래빗? 그만")).toEqual({ kind: "stop" });
    expect(parse("@Thyme\u200b 마감")).toEqual({ kind: "close" });
    expect(parse("@Thyme\u00a0취소")).toEqual({ kind: "cancel" });
    expect(parse("\ufeffThyme 그만")).toEqual({ kind: "stop" });
    // Still never inside another word.
    expect(parse("Thymes아 그만")).toBeNull();
    expect(parse("Thyme이 그만")).toBeNull();
  });

  it("tells a call that addresses the account from a word in a sentence", () => {
    expect(addressedRest("Thyme 안녕", GROUP_NAMES)).toBe("안녕");
    expect(addressedRest("@Thyme(dev) hi", ["Thyme(dev)", "Thyme"])).toBe("hi");
    expect(addressedRest("우리 다음 주에 보자 @Thyme 잡아줘", GROUP_NAMES)).toBe("잡아줘");
    expect(addressedRest("야 @타임래빗아 잡아줘", GROUP_NAMES)).toBe("잡아줘");
    expect(addressedRest("@Thyme", GROUP_NAMES)).toBe("");
    for (const text of ["I added thyme to the soup", "#thyme", "https://thyme.example/menu", "me@thyme.example", "@Thymes 안녕", "새타임래빗 안녕"]) {
      expect(addressedRest(text, GROUP_NAMES), text).toBeNull();
    }
  });

  it("takes a suffixed account name off first when the deployment lists it, longest first", () => {
    const production = ["Thyme(dev)", "Thyme", "TimeRabbit", "타임래빗"];
    expect(parseRoomCommand("@Thyme(dev) 마감", production)).toEqual({ kind: "close" });
    expect(parseRoomCommand("Thyme(dev), 취소", production)).toEqual({ kind: "cancel" });
    expect(parseRoomCommand("@Thyme 마감", production)).toEqual({ kind: "close" });
    expect(parseRoomCommand("타임래빗 그만", production)).toEqual({ kind: "stop" });
    // Without it listed, the suffix is left in front of the command, which is then none.
    expect(parse("@Thyme(dev) 마감")).toBeNull();
  });

  it("treats anything more than the command as an ordinary message", () => {
    expect(parse("타임래빗 마감해줘")).toBeNull();
    expect(parse("타임래빗 그만 좀 해")).toBeNull();
    expect(parse("타임래빗 취소할까?")).toBeNull();
    expect(parse("이제 그만")).toBeNull();
    // A name inside another word is not the account's.
    expect(parse("타임래빗츠 마감")).toBeNull();
    expect(parse("TimeRabbits stop")).toBeNull();
  });

  it("takes /kickout only as the whole message", () => {
    expect(parse("/kickout")).toEqual({ kind: "kickout" });
    expect(parse("  /kickout  ")).toEqual({ kind: "kickout" });
    expect(parse("/kickout 해")).toBeNull();
    expect(parse("타임래빗 /kickout")).toBeNull();
  });
});
