import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { markdownRewrite } from "./session-proxy";

describe("agent-shared booking URL discovery", () => {
  it("serves the host's public instructions for a Markdown request", () => {
    const request = new NextRequest("https://findmeatime.com/agent/Ada", { headers: { accept: "text/markdown" } });
    const response = markdownRewrite(request);
    expect(new URL(response?.headers.get("x-middleware-rewrite") ?? "").pathname).toBe("/ada/SKILL.md");
    expect(response?.headers.get("set-cookie")).toBeNull();
  });

  it("leaves HTML and invalid handles to the page route", () => {
    expect(markdownRewrite(new NextRequest("https://findmeatime.com/agent/ada", { headers: { accept: "text/html" } }))).toBeNull();
    expect(markdownRewrite(new NextRequest("https://findmeatime.com/agent/host", { headers: { accept: "text/markdown" } }))).toBeNull();
  });
});
