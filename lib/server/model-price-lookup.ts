// Finds a model's entry in a price table keyed by native model IDs
// (MODEL_PRICES in model-limits.ts), from the ID a provider or eve reports.
// OpenRouter IDs carry the vendor (`anthropic/claude-sonnet-5.5`), eve's reports
// may carry a provider prefix as well (`openrouter/anthropic/...`), and
// OpenRouter writes Anthropic's versions with dots where Anthropic uses dashes.
// Each leading segment is dropped in turn, and each form is also tried with
// dots as dashes. Pure, so the model comparison's metrics share it.
export function findModelPrice<Price>(modelId: string, prices: Readonly<Record<string, Price>>): Price | undefined {
  const segments = modelId.split("/");

  for (let start = 0; start < segments.length; start++) {
    const id = segments.slice(start).join("/");
    for (const key of [id, id.replaceAll(".", "-")]) {
      if (Object.hasOwn(prices, key)) return prices[key];
    }
  }
  return undefined;
}
