import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { LanguageModel } from "ai";

// A model behind OpenRouter (issue #511), for an `openrouter/<vendor>/<model>`
// choice (model-choice.ts). eve has helpers for OpenAI and Anthropic only, so
// this uses OpenRouter's own AI SDK provider, which reads OPENROUTER_API_KEY
// when a call is made: a missing key fails that call, not the build.
//
// - The provider ignores the AI SDK's call-level reasoning effort, so the effort
//   is a model setting here.
// - `usage.include` asks OpenRouter to report each call's tokens, cached ones
//   included, which the model limits settle against (model-limits.ts); strict
//   compatibility makes a stream report them too.
// - `data_collection: "deny"` routes only to upstream endpoints that do not
//   store prompts for training, as `store: false` keeps OpenAI's direct calls
//   unstored.
// - eve marks Anthropic prompt-cache breakpoints only for its own Anthropic
//   models, so a Claude model here turns on Anthropic's automatic caching;
//   without it every step would pay the full input price.
//
// OpenRouter's prices for the models listed in MODEL_PRICES equal the vendor's
// (checked 2026-11-29).

export type OpenRouterReasoning = "low" | "medium" | "high";

export function openrouterModel(modelId: string, reasoning?: OpenRouterReasoning): LanguageModel {
  const provider = createOpenRouter({ appName: "Find Me a Time", compatibility: "strict" });

  return provider.chat(modelId, {
    ...(modelId.startsWith("anthropic/") ? { cache_control: { type: "ephemeral" as const } } : {}),
    ...(reasoning ? { reasoning: { effort: reasoning } } : {}),
    provider: { data_collection: "deny" },
    usage: { include: true },
  });
}
