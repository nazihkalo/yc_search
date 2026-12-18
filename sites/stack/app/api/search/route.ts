import { NextResponse } from "next/server";

import { searchGraph } from "../../../../../lib/stack/queries";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const type = params.get("type");
    const hits = await searchGraph(params.get("q") ?? "", type === "vendor" || type === "company" ? type : null);
    return NextResponse.json(hits, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
  } catch (error) {
    console.error("stack search failed", error);
    return NextResponse.json({ error: "Search is unavailable" }, { status: 500 });
  }
}
