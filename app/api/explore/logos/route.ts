import { exploreResponse } from "../../../../lib/explore";

export const dynamic = "force-dynamic";

/** Public, like the company list these belong to. */
export const GET = (request: Request) => exploreResponse(request, "logos");
