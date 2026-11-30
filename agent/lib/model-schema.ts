import type { z } from "zod";

// Every account tool's JSON Schema is sent on every model request, so it counts
// against the compaction threshold before any history. Zod spells some checks
// out at length: a uuid or date-time string carries its whole regular
// expression beside its format, and an integer carries ±2^53-1 bounds. The
// model reads the format alone just as well. This drops those from the schema
// the model sees; the tool still validates input with the original Zod schema,
// so what a call may contain is unchanged.
const SAFE_INTEGER = Number.MAX_SAFE_INTEGER;

function compact(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(compact);
  if (typeof schema !== "object" || schema === null) return schema;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(schema)) result[key] = compact(value);
  if ("format" in result) delete result.pattern;
  if (result.maximum === SAFE_INTEGER) delete result.maximum;
  if (result.minimum === -SAFE_INTEGER) delete result.minimum;
  return result;
}

// The same schema (its prototype, so parsing and instanceof are the original
// ones) with a compact model-facing JSON Schema.
export function modelSchema<T extends z.ZodType>(schema: T): T {
  const standard = schema["~standard"];
  const emitters = standard.jsonSchema;
  return Object.defineProperty(Object.create(schema) as T, "~standard", {
    value: {
      ...standard,
      jsonSchema: {
        input: (options: Parameters<typeof emitters.input>[0]) => compact(emitters.input(options)),
        output: (options: Parameters<typeof emitters.output>[0]) => compact(emitters.output(options)),
      },
    },
  });
}
