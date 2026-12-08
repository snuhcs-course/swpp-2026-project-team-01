import { afterEach, describe, expect, it } from "vitest";
import { setAnalyticsSinkForTests } from "../../lib/server/product-analytics";
import hook from "./analytics";

type Sent = { distinctId: string; event: string; properties: Record<string, unknown> };

function context(principal: unknown) {
  return { session: { auth: { current: principal } } } as never;
}

describe("the analytics hook", () => {
  afterEach(() => {
    setAnalyticsSinkForTests(undefined);
  });

  it("returns the send, so eve keeps the step until PostHog has answered", async () => {
    const sent: Sent[] = [];
    let release!: () => void;
    const flushed = new Promise<void>((resolve) => (release = resolve));
    setAnalyticsSinkForTests({ capture: (message) => sent.push(message), flush: () => flushed });

    const handler = hook.events!["turn.completed"] as (event: unknown, ctx: never) => Promise<void> | void;
    let settled = false;
    const result = Promise.resolve(handler({}, context({ attributes: { audience: "host_setup" }, principalId: "host-1" }))).then(() => (settled = true));
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(settled).toBe(false);
    release();
    await result;
    expect(sent).toEqual([{ distinctId: "host-1", event: "agent_turn_completed", properties: expect.objectContaining({ audience: "host_setup" }) }]);
  });

  it("reports a tool's name and failure, never its input or output, and a guest under a pseudonym", async () => {
    const sent: Sent[] = [];
    setAnalyticsSinkForTests({ capture: (message) => sent.push(message), flush: () => Promise.resolve() });
    const handler = hook.events!["action.result"] as (event: unknown, ctx: never) => Promise<void> | void;
    await handler(
      { data: { result: { input: { email: "jane@example.test" }, isError: true, output: "Jane's calendar", toolName: "check_times" }, status: "completed" } },
      context({ attributes: { audience: "requester" }, principalId: "guest-1" }),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.properties).toMatchObject({ audience: "requester", is_error: true, status: "completed", tool: "check_times" });
    expect(sent[0]!.distinctId).not.toContain("guest-1");
    expect(JSON.stringify(sent)).not.toMatch(/jane|Jane/);
  });
});
