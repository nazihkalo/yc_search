import { operationNamed, OPERATIONS } from "../../../../agent/operations";
import { problems, readQuery } from "../../../../agent/query-string";
import { API_PER_MINUTE, callerOf, CORS, failure, logged, within } from "../../../../agent/serve";

// GET /api/v1/<name>: the same questions the MCP server answers, as plain JSON.
export const dynamic = "force-dynamic";

const refuse = (status: number, error: string, extra: Record<string, string> = {}) => Response.json({ error }, { status, headers: { ...CORS, "Cache-Control": "no-store", ...extra } });

export async function GET(request: Request, { params }: { params: Promise<{ operation: string }> }) {
  if (!within(`api ${callerOf(request)}`, API_PER_MINUTE)) return refuse(429, `Too many requests: at most ${API_PER_MINUTE} a minute. Try again in a minute.`, { "Retry-After": "60" });
  const { operation: name } = await params, operation = operationNamed(name);
  if (!operation) return refuse(404, `No "${name}" here. Use one of: ${OPERATIONS.map((item) => item.name).join(", ")}.`);
  let asked: Record<string, unknown>;
  try { asked = readQuery(operation.input.shape, new URL(request.url).searchParams); } catch (error) { return refuse(400, (error as Error).message); }
  const args = operation.input.safeParse(asked);
  if (!args.success) return refuse(400, problems(args.error));
  try {
    return Response.json(await logged("api", name, () => operation.run(args.data)), { headers: { ...CORS, "Cache-Control": "public, max-age=300, s-maxage=600", "X-Robots-Tag": "noindex" } });
  } catch (error) {
    const { status, message } = failure(name, error);
    return refuse(status, message);
  }
}
export const OPTIONS = () => new Response(null, { status: 204, headers: CORS });
