import { describe, expect, it } from "vitest";
import { findModelPrice } from "./model-price-lookup";
import { MODEL_PRICES, modelPrice } from "./model-limits";

describe("model price lookup", () => {
  it("finds native IDs as before", () => {
    expect(modelPrice("gpt-5.6-terra")).toBe(MODEL_PRICES["gpt-5.6-terra"]);
    expect(modelPrice("claude-sonnet-5-5")).toBe(MODEL_PRICES["claude-sonnet-5-5"]);
  });

  it("finds OpenRouter IDs, with or without eve's provider prefix", () => {
    expect(modelPrice("openai/gpt-5.6-terra")).toBe(MODEL_PRICES["gpt-5.6-terra"]);
    expect(modelPrice("anthropic/claude-sonnet-5.5")).toBe(MODEL_PRICES["claude-sonnet-5-5"]);
    expect(modelPrice("openrouter/anthropic/claude-opus-5.5")).toBe(MODEL_PRICES["claude-opus-5-5"]);
  });

  it("finds nothing for unlisted models or inherited keys", () => {
    expect(modelPrice("google/gemini-3.8-flash")).toBeUndefined();
    expect(modelPrice("openai/gpt-5.6-terra-pro")).toBeUndefined();
    expect(findModelPrice("constructor", {})).toBeUndefined();
    expect(findModelPrice("openrouter/__proto__", {})).toBeUndefined();
  });
});
