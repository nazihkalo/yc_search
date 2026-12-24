import { NextResponse } from "next/server";

import { smartSearch } from "../../../../../lib/stack/tool-queries";
import { getCatalog } from "../../../cached";
import { companyToken, findHref, versusHref } from "../../../links";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const type = params.get("type");
    const hits = await smartSearch(params.get("q") ?? "", type === "vendor" || type === "company" ? type : null, await getCatalog(), {
      versus: versusHref, find: findHref, companies: (companies) => `/compare?${new URLSearchParams(companies.map((company) => ["c", companyToken(company)]))}`,
    });
    return NextResponse.json(hits, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
  } catch (error) {
    console.error("stack search failed", error);
    return NextResponse.json({ error: "Search is unavailable" }, { status: 500 });
  }
}
