import { describe, expect, it } from "vitest";
import { closeNoticeText, type StoredOption } from "./group-close";
import { groupTermsProblem, hashGroupToken, isGroupToken } from "./group-meetings";

// The host's close message and the group terms (group-scheduling).

const group = { id: "3f0c2a9e-6f0d-4a53-9a0b-2f1f6f0f8a11", purpose: "킥오프", timezone: "Asia/Seoul" };

function option(position: number, overrides: Partial<StoredOption> = {}): StoredOption {
  return {
    end: new Date(`2026-11-0${position + 1}T07:00:00Z`),
    missing: [],
    mode: "in_person",
    place: "강남역",
    position,
    start: new Date(`2026-11-0${position + 1}T06:00:00Z`),
    ...overrides,
  };
}

describe("the host's close message", () => {
  it("lists the first three options and offers more", () => {
    const text = closeNoticeText(group, 4, [option(1), option(2, { mode: "online", place: null }), option(3), option(4)], "ko");

    expect(text).toContain("4명이 답했어요");
    expect(text).toContain("모두 가능한 시간");
    expect(text).toContain("1. ");
    expect(text).toContain("온라인 (Google Meet)");
    expect(text).not.toContain("4. ");
    expect(text).toContain("더 필요하면");
  });

  it("names who cannot make each option when none fits everyone", () => {
    const text = closeNoticeText(group, 4, [option(1, { missing: ["Ada"] })], "en");

    expect(text).toContain("No time works for everyone");
    expect(text).toContain("Ada can't make it");
    expect(text).not.toContain("Ask if you'd like more");
  });

  it("marks a painted participant's name and says painted answers that left no email get no invitation", () => {
    const ko = closeNoticeText(group, 3, [option(1, { missing: ["김민지", "박서연"], missingPainted: [false, true] })], "ko", 1);
    expect(ko).toContain("3명이 답했어요. 그중 1명은 구글 없이 칠하고 메일을 남기지 않아서 초대장이 가지 않아요.");
    expect(ko).toContain("김민지, 박서연(직접 칠함, 로그인 안 함)님 불가");
    const en = closeNoticeText(group, 3, [option(1, { missing: ["Ada"], missingPainted: [true] })], "en", 1);
    expect(en).toContain("1 of them painted their times without Google and left no email, so they get no invitation.");
    expect(en).toContain("Ada (painted, not signed in) can't make it");
    expect(closeNoticeText(group, 3, [option(1)], "en")).not.toContain("painted");
  });

  it("says when nothing was found", () => {
    expect(closeNoticeText(group, 2, [], "en")).toContain("could not find a time");
  });
});

describe("group terms", () => {
  it("refuses a reversed, too long or past range", () => {
    expect(groupTermsProblem({ rangeEnd: "2026-11-30", rangeStart: "2026-11-27" }, "2026-11-26")).toBeNull();
    expect(groupTermsProblem({ rangeEnd: "2026-11-27", rangeStart: "2026-11-30" }, "2026-11-26")).toBe("range_reversed");
    expect(groupTermsProblem({ rangeEnd: "2027-01-30", rangeStart: "2026-11-27" }, "2026-11-26")).toBe("range_too_long");
    expect(groupTermsProblem({ rangeEnd: "2026-11-20", rangeStart: "2026-11-19" }, "2026-11-26")).toBe("range_past");
  });

  it("looks a shared link up by its hash only", () => {
    const token = "a".repeat(43);
    expect(isGroupToken(token)).toBe(true);
    expect(isGroupToken("short")).toBe(false);
    // A link made since 2026-12-02 carries 16 characters; nothing in between passes.
    expect(isGroupToken("b".repeat(16))).toBe(true);
    expect(isGroupToken("b".repeat(17))).toBe(false);
    expect(isGroupToken("b".repeat(42))).toBe(false);
    expect(hashGroupToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashGroupToken(token)).not.toContain(token);
  });
});
