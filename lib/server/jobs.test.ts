import { describe, expect, it } from "vitest";
import { unexpectedFailure } from "./jobs";

describe("unexpectedFailure", () => {
  it("keeps an error's class, code, short message and code locations, and nothing else", () => {
    const error = Object.assign(new TypeError("Cannot read properties of undefined (reading 'id')"), { code: "XX000", detail: "Key (address)=(person@example.com)" });
    const logged = unexpectedFailure(error) as { stack: string[] };
    expect(logged).toMatchObject({ code: "XX000", error: "TypeError", message: "Cannot read properties of undefined (reading 'id')" });
    expect(logged.stack.length).toBeGreaterThan(0);
    expect(JSON.stringify(logged)).not.toContain("person@example.com");
  });

  it("cuts a long message and names a thrown value that is not an error by its type", () => {
    expect((unexpectedFailure(new Error("x".repeat(500))) as { message: string }).message).toHaveLength(200);
    expect(unexpectedFailure("text")).toEqual({ error: "string" });
  });
});
