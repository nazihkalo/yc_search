import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";

import { BRAND, SITE_URL } from "../brand";
import { AskError } from "./resolve";
import { NOTE, OPERATIONS } from "./operations";

// The parts the API and the MCP server share: who may call how often, and how a failure is told.

const MINUTE = 60_000, MAX_CALLERS = 10_000;
const windows = new Map<string, { start: number; calls: number }>();
/** Calls in the current minute, in this process's memory: addresses are never written anywhere. */
export function within(caller: string, perMinute: number, now = Date.now()) {
  const open = windows.get(caller), current = open && now - open.start < MINUTE ? open : { start: now, calls: 0 };
  current.calls++;
  windows.delete(caller);
  windows.set(caller, current);
  if (windows.size > MAX_CALLERS) windows.delete(windows.keys().next().value!);
  return current.calls <= perMinute;
}
export const callerOf = (request: Request) => request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
export const API_PER_MINUTE = 60;
// One hosted assistant asks for all its users from a few addresses, so this one is wide.
export const MCP_PER_MINUTE = 1200;

export const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name, Last-Event-ID", "Access-Control-Expose-Headers": "Mcp-Session-Id, Retry-After" };

/** What the caller is told. Only mistakes they can fix are described; the rest is logged here. */
export function failure(name: string, error: unknown): { status: number; message: string } {
  if (error instanceof AskError) return { status: error.status, message: error.message };
  console.error(`agent ${name} failed`, error);
  return { status: 500, message: "This is unavailable right now. Try again in a minute." };
}
/** Which question was asked and how long it took, never what was in it. */
export const logged = async <T>(via: "api" | "mcp", name: string, run: () => Promise<T>): Promise<T> => {
  const start = Date.now();
  try { return await run(); } finally { console.log(`agent ${via} ${name} ${Date.now() - start}ms`); }
};

const INSTRUCTIONS = `${BRAND.name} (${SITE_URL}) records which tools companies use, each with a public source, and what those tools cost. Names work in place of ids. Use top_tools for "what do companies like X use for Y", find_companies for "who uses X", get_company for one company, compare_tools for a choice between tools, get_pricing and estimate_cost for prices. ${NOTE} Give the source or page link with what you report.`;

export const mcp = createMcpHandler(() => {
  const server = new McpServer({ name: "what-companies-use", title: BRAND.name, version: "1.0.0", websiteUrl: SITE_URL, icons: [{ src: `${SITE_URL}/icon.svg`, mimeType: "image/svg+xml" }] }, { instructions: INSTRUCTIONS });
  for (const item of OPERATIONS) {
    server.registerTool(item.name, { title: item.title, description: item.description, inputSchema: item.input, annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } }, async (args) => {
      try {
        return { content: [{ type: "text" as const, text: JSON.stringify(await logged("mcp", item.name, () => item.run(args))) }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text" as const, text: failure(item.name, error).message }] };
      }
    });
  }
  return server;
}, { onerror: (error) => console.error("mcp request failed", error.message) });
