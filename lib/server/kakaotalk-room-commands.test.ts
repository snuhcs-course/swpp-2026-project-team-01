import { describe, expect, it } from "vitest";
import { GROUP_NAMES } from "./kakaotalk-groups";
import { parseRoomCommand } from "./kakaotalk-room-commands";

// The room's fixed commands (group-chat-scheduling design 7, task 3.1), read
// from the message's text alone. Who sent it decides whether a parsed command
// acts (the integration suite); these say only what is a command at all.
describe("parseRoomCommand", () => {
  const parse = (text: string) => parseRoomCommand(text, GROUP_NAMES);

  it("reads a confirmation with or without the account's name", () => {
    expect(parse("2번으로 확정")).toEqual({ kind: "confirm", position: 2 });
    expect(parse("2번 확정")).toEqual({ kind: "confirm", position: 2 });
    expect(parse("타임래빗 3번으로 확정!")).toEqual({ kind: "confirm", position: 3 });
    expect(parse("@타임래빗, 1 번 확정")).toEqual({ kind: "confirm", position: 1 });
    expect(parse("2번으로 확정해 주세요")).toBeNull();
    expect(parse("2번이 좋을 것 같아 확정하자")).toBeNull();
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
    expect(parse("Thyme 2번으로 확정")).toEqual({ kind: "confirm", position: 2 });
    expect(parse("타임래빗 마감")).toEqual({ kind: "close" });
    expect(parse("Thymes 마감")).toBeNull();
    expect(parse("Thyme 안녕")).toBeNull();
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
