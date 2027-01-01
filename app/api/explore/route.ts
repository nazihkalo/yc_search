import { exploreResponse } from "../../../lib/explore";

// Public: the Explore page works without an account. It takes no input, so there is one answer
// to cache, and every filter runs in the browser.
export const dynamic = "force-dynamic";

export const GET = (request: Request) => exploreResponse(request, "companies");
