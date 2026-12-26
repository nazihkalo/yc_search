import { callerOf, CORS, mcp, MCP_PER_MINUTE, within } from "../../agent/serve";
import { SITE_URL } from "../../brand";

// The MCP server agents connect to. It keeps nothing between requests, needs no key and only reads.
export const dynamic = "force-dynamic";

const withCors = (response: Response) => { const headers = new Headers(response.headers); for (const [key, value] of Object.entries(CORS)) headers.set(key, value); return new Response(response.body, { status: response.status, headers }); };

async function handle(request: Request) {
  if (!within(`mcp ${callerOf(request)}`, MCP_PER_MINUTE)) return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests. Try again in a minute." } }, { status: 429, headers: { ...CORS, "Retry-After": "60" } });
  return withCors(await mcp.fetch(request));
}
export const POST = handle;
export const DELETE = handle;
/** A person who opens the address in a browser is sent to the guide; a client asking for a stream gets the server's own answer. */
export const GET = (request: Request) => (request.headers.get("accept")?.includes("text/html") ? Response.redirect(`${SITE_URL}/agents`, 302) : handle(request));
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
