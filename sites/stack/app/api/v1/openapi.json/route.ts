import { openApi } from "../../../../agent/openapi";
import { CORS } from "../../../../agent/serve";

export const dynamic = "force-static";
export const GET = () => Response.json(openApi(), { headers: { ...CORS, "Cache-Control": "public, max-age=3600" } });
