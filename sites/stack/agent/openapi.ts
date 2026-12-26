import { z } from "zod";

import { BRAND, SITE_URL } from "../brand";
import { OPERATIONS } from "./operations";

/** The API described for other software, from the same list that answers it. */
export function openApi() {
  const answers = { "200": { description: "The answer", content: { "application/json": { schema: { type: "object" } } } }, "400": { description: "An input is wrong; error says which" }, "404": { description: "Nothing on record by that name; error lists the closest" }, "429": { description: "Too many requests; wait a minute" } };
  return {
    openapi: "3.1.0",
    info: { title: BRAND.name, version: "1.0.0", description: `${BRAND.description} Free, read-only, no key.` },
    servers: [{ url: `${SITE_URL}/api/v1` }],
    paths: Object.fromEntries(OPERATIONS.map((item) => {
      const schema = z.toJSONSchema(item.input, { io: "input" }) as { properties?: Record<string, Record<string, unknown>>; required?: string[] };
      return [`/${item.name}`, { get: { operationId: item.name, summary: item.title, description: item.description, parameters: Object.entries(schema.properties ?? {}).map(([name, { description, ...rest }]) => {
        const amounts = name === "usage";
        return { name, in: "query", required: schema.required?.includes(name) ?? false, description: amounts ? `${description}, as metric:amount` : description, schema: amounts ? { type: "array", items: { type: "string" }, example: ["emails:50000"] } : rest, ...(rest.type === "array" ? { style: "form", explode: true } : {}) };
      }), responses: answers } }];
    })),
  };
}
