import { z } from "zod";

// Reads an operation's inputs from a web address: lists as repeated keys (uses=clerk&uses=stripe)
// and amounts of use as metric:amount (usage=emails:50000). The operation's own schema checks the rest.

const bare = (schema: unknown): z.ZodType => {
  let inner = schema as z.ZodType;
  while (inner instanceof z.ZodOptional || inner instanceof z.ZodDefault) inner = inner.unwrap() as z.ZodType;
  return inner;
};
const asNumber = (text: string) => (text.trim() === "" ? text : Number(text));

export function readQuery(shape: z.ZodRawShape, params: URLSearchParams): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  for (const key of new Set(params.keys())) {
    // An unknown name is almost always a typo, and ignoring it would answer a different question.
    if (!(key in shape)) throw new Error(`Unknown input "${key}". This takes: ${Object.keys(shape).join(", ") || "no inputs"}.`);
    const schema = bare(shape[key]), values = params.getAll(key);
    if (schema instanceof z.ZodArray) {
      args[key] = bare(schema.element) instanceof z.ZodObject
        ? values.flatMap((value) => value.split(",")).map((value) => { const at = value.lastIndexOf(":"); return { metric: value.slice(0, Math.max(at, 0)), amount: asNumber(value.slice(at + 1)) }; })
        : values;
    } else if (values.length > 1) throw new Error(`Give "${key}" once.`);
    else if (schema instanceof z.ZodNumber) args[key] = asNumber(values[0]);
    else if (schema instanceof z.ZodBoolean) args[key] = values[0] === "true" || values[0] === "1" ? true : values[0] === "false" || values[0] === "0" ? false : values[0];
    else args[key] = values[0];
  }
  return args;
}

export const problems = (error: z.ZodError) => error.issues.map((issue) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; ");
