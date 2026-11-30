import { describe, expect, it } from "vitest";
import { noticeOf } from "./notices";

describe("a Google return's notice", () => {
  it("is the page's own notice or nothing", () => {
    const notices = { cancelled: "Cancelled." };
    expect(noticeOf(notices, "cancelled")).toBe("Cancelled.");
    expect(noticeOf(notices, "other")).toBeNull();
    expect(noticeOf(notices, null)).toBeNull();
    for (const name of ["__proto__", "constructor", "toString", "hasOwnProperty"]) expect(noticeOf(notices, name)).toBeNull();
  });
});
