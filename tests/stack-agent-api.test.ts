import assert from "node:assert/strict";
import { test } from "node:test";

import { CLIENTS, MCP_URL } from "../sites/stack/agent/clients";
import { openApi } from "../sites/stack/agent/openapi";
import { operationNamed, OPERATIONS } from "../sites/stack/agent/operations";
import { problems, readQuery } from "../sites/stack/agent/query-string";
import { AskError, resolveCategory } from "../sites/stack/agent/resolve";
import { failure, mcp, within } from "../sites/stack/agent/serve";

const read = (name: string, query: string) => { const { input } = operationNamed(name)!; return input.safeParse(readQuery(input.shape, new URLSearchParams(query))); };

test("a web address is read into the inputs a question takes", () => {
  assert.deepEqual(read("find_companies", "uses=clerk&uses=stripe&group=yc&limit=5").data, { uses: ["clerk", "stripe"], group: "yc", limit: 5, offset: 0 });
  assert.deepEqual(read("estimate_cost", "usage=emails:50000&usage=seats:3&tools=resend&include_free_plans=false").data, { usage: [{ metric: "emails", amount: 50000 }, { metric: "seats", amount: 3 }], tools: ["resend"], billing: "monthly", include_free_plans: false });
});

test("a wrong input is refused and named, never ignored", () => {
  assert.throws(() => read("find_companies", "tool=clerk"), /Unknown input "tool".*uses/);
  assert.throws(() => read("search", "query=a&query=b"), /Give "query" once/);
  for (const [name, query, field] of [["find_companies", "uses=clerk&limit=900", "limit"], ["find_companies", "uses=clerk&limit=many", "limit"], ["find_companies", "", "uses"], ["estimate_cost", "usage=emails&tools=resend", "usage"], ["estimate_cost", "usage=emails:&tools=resend", "usage"]]) {
    const result = read(name, query);
    assert.equal(result.success, false, query);
    assert.match(problems(result.error!), new RegExp(`^${field}`));
  }
});

test("a category is found by id, label or an everyday word, and an unclear one lists the choices", () => {
  assert.equal(resolveCategory("app-db").id, "app-db");
  assert.equal(resolveCategory("Application Databases").id, "app-db");
  assert.equal(resolveCategory("auth").id, "identity-providers");
  assert.throws(() => resolveCategory("databases"), /vector-databases.*app-db/);
  assert.throws(() => resolveCategory("zzz"), (error: AskError) => error.status === 404);
});

test("only a caller's own mistake is explained; other errors stay inside", () => {
  assert.equal(failure("x", new AskError("No tool")).message, "No tool");
  const logged = console.error; console.error = () => {};
  try { const told = failure("x", new Error("password=hunter2")); assert.equal(told.status, 500); assert.doesNotMatch(told.message, /hunter2/); } finally { console.error = logged; }
});

test("calls are counted for each caller and start again after a minute", () => {
  assert.deepEqual([1, 2, 3].map(() => within("a", 2, 1000)), [true, true, false]);
  assert.equal(within("b", 2, 1000), true);
  assert.equal(within("a", 2, 62_000), true);
});

test("the MCP server and the API description offer the same questions, all read-only", async () => {
  const names = OPERATIONS.map((item) => item.name).sort();
  assert.deepEqual(Object.keys(openApi().paths).map((path) => path.slice(1)).sort(), names);
  const response = await mcp.fetch(new Request("https://x.test/mcp", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }));
  const text = await response.text(), { result } = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] } };
  assert.deepEqual(result.tools.map((tool) => tool.name).sort(), names);
  assert.ok(result.tools.every((tool) => tool.annotations.readOnlyHint));
});

test("every assistant's steps lead to the server's address", () => {
  for (const client of CLIENTS) {
    if (client.paste) assert.ok(client.paste.text.includes(MCP_URL), client.name);
    const config = client.open && new URL(client.open.href).searchParams.get("config");
    if (config) assert.deepEqual(JSON.parse(Buffer.from(config, "base64").toString()), { url: MCP_URL });
  }
});
