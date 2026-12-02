import { MockLanguageModelV4 } from "ai/test";
import { describe, expect, it } from "vitest";
import { createDatabase } from "./database";
import { limitModel, ModelLimitError } from "./model-limits";

type CallOptions = MockLanguageModelV4["doGenerateCalls"][number];
type Prompt = CallOptions["prompt"];

// The input check runs before attribution, and a call without a prompt cache
// key is refused as unattributed before any query: "unattributed" means the
// prompt passed the input check, with no database reached.
const db = createDatabase("postgres://unused:unused@127.0.0.1:1/unused");

async function codeFor(prompt: Prompt) {
  const provider = new MockLanguageModelV4({ modelId: "claude-haiku-5-5", provider: "anthropic.messages" });
  const refused = await Promise.resolve(limitModel(provider, () => ({ db })).doGenerate({ prompt })).then(() => null, (error: unknown) => error);
  expect(refused).toBeInstanceOf(ModelLimitError);
  expect(provider.doGenerateCalls).toHaveLength(0);
  return (refused as ModelLimitError).code;
}

const custom = { kind: "anthropic.redacted", type: "custom" } as const;
type ToolResult = Extract<Extract<Prompt[number], { role: "tool" }>["content"][number], { type: "tool-result" }>;
const toolResult = (value: Extract<ToolResult["output"], { type: "content" }>["value"]): Prompt[number] => ({
  content: [{ output: { type: "content", value }, toolCallId: "c1", toolName: "read_schedule", type: "tool-result" }],
  role: "tool",
});

describe("model input check", () => {
  it("lets an Anthropic step after a tool call carry custom parts", async () => {
    expect(await codeFor([
      { content: [{ text: "Find me a time.", type: "text" }], role: "user" },
      { content: [custom, { input: "{}", toolCallId: "c1", toolName: "read_schedule", type: "tool-call" }], role: "assistant" },
      toolResult([{ text: "Free on Tuesday.", type: "text" }, { type: "custom" }]),
    ])).toBe("unattributed");
  });

  it("still refuses files and a user's custom part as attachments", async () => {
    const file = { data: { data: "aGVsbG8=", type: "data" }, mediaType: "text/plain", type: "file" } as const;
    expect(await codeFor([{ content: [{ text: "See the file.", type: "text" }, file], role: "user" }])).toBe("attachment");
    expect(await codeFor([toolResult([{ data: { data: "aGVsbG8=", type: "data" }, mediaType: "image/png", type: "file" }])])).toBe("attachment");
    // A user message cannot carry a custom part by type; the check still
    // refuses one that arrives at run time.
    expect(await codeFor([{ content: [custom], role: "user" } as unknown as Prompt[number]])).toBe("attachment");
  });
});
