import { writeFileSync } from "node:fs";
import { type DynamicResolveContext, serializeModelInputSchema } from "eve/tools";
import { describe, expect, it, vi } from "vitest";
import account, { accountMemoryProvider } from "../memory/account";
import intakeTools from "../tools/intake";
import setupTools from "../tools/setup";

// The memory provider's tools resolve only after the account is authorized; the
// tool definitions themselves are the real ones.
vi.mock("../../lib/server/database", () => ({ database: () => "test-db" }));
vi.mock("../../lib/server/host-assistant-context", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/server/host-assistant-context")>()),
  contextAuthority: vi.fn(async () => ({ actor: { id: "owner", kind: "host_account" } })),
}));

// Every direct account tool is sent on every model request, so the set's size
// comes out of the 0.6 × 32,000-token compaction threshold (agent/agent.ts)
// before any history. A deferred tool stays out of that list: the model reaches
// it through eve__tool, and eve adds eve__search and eve__tool instead. This
// budget covers the direct authored account tools as eve sends them to the
// Responses API (name, description, model JSON Schema); eve's own catalog and
// task tools and the dev-only self-modification tool come on top. Measured at
// 21,161 B on 2026-11-28; raise it only together with a fresh first-request
// measurement. Set ACCOUNT_TOOL_SIZES_OUT to a file path to write the per-tool
// table.
const ACCOUNT_TOOL_BUDGET_BYTES = 21 * 1024;

type Tool = { deferred?: boolean; description?: string; inputSchema: unknown };
const owner = { attributes: { audience: "host_setup", discussionId: "d", generation: "1" }, principalId: "owner", principalType: "user" };

function wire(name: string, tool: Tool) {
  return JSON.stringify({ type: "function", name, description: tool.description, parameters: serializeModelInputSchema(tool.inputSchema as never), strict: false });
}

async function accountToolSet() {
  const context = { channel: {}, messages: [], model: null, session: { auth: { current: owner, initiator: owner }, id: "session-1" } } as unknown as DynamicResolveContext;
  const setup = (await setupTools.events["session.started"]!({}, context)) as Record<string, Tool>;
  const intake = (await intakeTools.events["session.started"]!({}, context)) as Record<string, Tool>;
  const memory = (await accountMemoryProvider.tools!({
    ...context,
    memory: { scope: { key: "scoped-key", namespace: "private", value: "owner" }, slot: "account" },
    turn: { id: "turn-one", input: [], sequence: 1 },
  } as never)) as Record<string, Tool>;
  const memoryDescription = (account as { description?: string }).description;
  expect(memoryDescription).toEqual(expect.any(String));
  return [
    ...Object.entries({ ...setup, ...intake }).map(([name, tool]) => [name, wire(name, tool), tool.deferred === true] as const),
    // eve names a memory tool <slot>__<key> and puts the memory's description first.
    ...Object.entries(memory).map(([key, tool]) => [`account__${key}`, wire(`account__${key}`, { ...tool, description: `${memoryDescription}\n\n${tool.description}` }), tool.deferred === true] as const),
  ];
}

describe("account tool size", () => {
  it("keeps the serialized direct account tools within their budget", async () => {
    const tools = await accountToolSet();
    const sizes = tools.map(([name, json, deferred]) => [name, Buffer.byteLength(json, "utf8"), json, deferred] as const).sort((a, b) => b[1] - a[1]);
    const direct = sizes.filter(([, , , deferred]) => !deferred);
    const deferred = sizes.filter(([, , , isDeferred]) => isDeferred);
    const sum = (rows: typeof sizes) => rows.reduce((total, [, bytes]) => total + bytes, 0);
    if (process.env.ACCOUNT_TOOL_SIZES_OUT) {
      const parts = (json: string) => {
        const tool = JSON.parse(json) as { description?: string; parameters: unknown };
        return [Buffer.byteLength(tool.description ?? "", "utf8"), Buffer.byteLength(JSON.stringify(tool.parameters), "utf8")];
      };
      const table = (rows: typeof sizes, label: string) =>
        `| tool | total B | description B | schema B |\n|---|---:|---:|---:|\n${rows.map(([name, bytes, json]) => `| ${name} | ${bytes} | ${parts(json).join(" | ")} |`).join("\n")}\n| **${label} (${rows.length})** | ${sum(rows)} | | |\n`;
      writeFileSync(process.env.ACCOUNT_TOOL_SIZES_OUT, `### Direct\n\n${table(direct, "direct")}\n### Deferred\n\n${table(deferred, "deferred")}`);
    }

    expect(direct.length).toBe(26);
    expect(deferred.length).toBe(20);
    expect(sum(direct)).toBeLessThanOrEqual(ACCOUNT_TOOL_BUDGET_BYTES);
  });
});
