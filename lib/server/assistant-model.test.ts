import { generateText, wrapLanguageModel } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ASSISTANT_CONTEXT_WINDOW_TOKENS,
  ASSISTANT_REASONING,
  assistantModelFields,
  providerModel,
  sessionKeyMiddleware,
} from "./assistant-model";
import { sessionIdHash } from "./model-limits";

type Captured = { providerOptions?: Record<string, Record<string, unknown>> };

const answer = {
  content: [{ text: "ok", type: "text" as const }],
  finishReason: { raw: "stop", unified: "stop" as const },
  usage: {
    inputTokens: { cacheRead: 0, cacheWrite: 0, noCache: 1, total: 1 },
    outputTokens: { reasoning: 0, text: 1, total: 1 },
  },
  warnings: [],
};

describe("assistant model", () => {
  it("keeps the static OpenAI model and its options by default", () => {
    const fields = assistantModelFields({ modelId: "gpt-5.6-terra", provider: "openai" });
    expect(fields.model).toMatchObject({ modelId: "gpt-5.6-terra", provider: "openai.responses" });
    expect(fields).toMatchObject({
      modelContextWindowTokens: ASSISTANT_CONTEXT_WINDOW_TOKENS,
      modelOptions: { providerOptions: { openai: { serviceTier: "default", store: false } } },
    });
  });

  it("resolves another provider per call, wrapped with the session's key", async () => {
    const fields = assistantModelFields({ modelId: "claude-sonnet-5-5", provider: "anthropic" }) as {
      model: { events: Record<string, (event: unknown, ctx: unknown) => { model: { modelId: string; provider: string }; modelContextWindowTokens: number }> };
    };
    expect(Object.keys(fields)).toEqual(["model"]);
    const selection = await fields.model.events["step.started"]!({}, { session: { id: "wrun_1" } });
    expect(selection.model).toMatchObject({ modelId: "claude-sonnet-5-5" });
    expect(selection.model.provider).toMatch(/^anthropic/);
    expect(selection.modelContextWindowTokens).toBe(ASSISTANT_CONTEXT_WINDOW_TOKENS);
  });

  it("writes the key before an inner wrapper, such as the limit middleware, reads the options", async () => {
    let seen: Captured = {};
    const inner = wrapLanguageModel({
      middleware: {
        specificationVersion: "v4",
        transformParams: async ({ params }) => {
          seen = params as Captured;
          return params;
        },
      },
      model: new MockLanguageModelV4({ doGenerate: async () => answer, modelId: "claude-sonnet-5-5", provider: "anthropic.messages" }),
    });
    const model = wrapLanguageModel({ middleware: sessionKeyMiddleware("wrun_1"), model: inner });

    await model.doGenerate({ prompt: [{ content: [{ text: "hi", type: "text" }], role: "user" }], providerOptions: { anthropic: { effort: "medium" } } });

    expect(seen.providerOptions).toEqual({ anthropic: { effort: "medium" }, openai: { promptCacheKey: sessionIdHash("wrun_1") } });
  });

  describe("OpenRouter", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
    });

    it("resolves per call like another provider", async () => {
      const fields = assistantModelFields({ modelId: "anthropic/claude-sonnet-5.5", provider: "openrouter" }) as {
        model: { events: Record<string, (event: unknown, ctx: unknown) => { model: { modelId: string; provider: string } }> };
      };
      const selection = await fields.model.events["step.started"]!({}, { session: { id: "wrun_1" } });
      expect(selection.model).toMatchObject({ modelId: "anthropic/claude-sonnet-5.5" });
      expect(selection.model.provider).toMatch(/^openrouter/);
    });

    it("sends the key, the assistant's reasoning effort and a usage request, and reads cached tokens", async () => {
      vi.stubEnv("OPENROUTER_API_KEY", "sk-or-test");
      const requests: { body: Record<string, unknown>; headers: Headers; url: string }[] = [];
      vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
        requests.push({ body: JSON.parse(String(init.body)), headers: new Headers(init.headers), url });
        return Response.json({
          choices: [{ finish_reason: "stop", index: 0, message: { content: "ok", role: "assistant" } }],
          created: 0,
          id: "gen-1",
          model: "anthropic/claude-sonnet-5.5",
          usage: { completion_tokens: 2, prompt_tokens: 10, prompt_tokens_details: { cached_tokens: 4 }, total_tokens: 12 },
        });
      });

      const result = await generateText({
        model: providerModel({ modelId: "anthropic/claude-sonnet-5.5", provider: "openrouter" }),
        prompt: "hi",
      });

      expect(requests).toHaveLength(1);
      expect(requests[0]!.url).toBe("https://openrouter.ai/api/v1/chat/completions");
      expect(requests[0]!.headers.get("authorization")).toBe("Bearer sk-or-test");
      expect(requests[0]!.body).toMatchObject({
        cache_control: { type: "ephemeral" },
        model: "anthropic/claude-sonnet-5.5",
        provider: { data_collection: "deny" },
        reasoning: { effort: ASSISTANT_REASONING },
        usage: { include: true },
      });

      // Only Claude models get Anthropic's cache directive.
      await generateText({ model: providerModel({ modelId: "openai/gpt-5.6-terra", provider: "openrouter" }), prompt: "hi" });
      expect(requests[1]!.body).not.toHaveProperty("cache_control");
      expect(requests[1]!.body).toMatchObject({ provider: { data_collection: "deny" } });
      expect(result.text).toBe("ok");
      expect(result.usage).toMatchObject({ inputTokenDetails: { cacheReadTokens: 4 }, inputTokens: 10, outputTokens: 2 });
    });
  });
});
