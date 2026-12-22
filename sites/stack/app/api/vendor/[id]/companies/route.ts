import { promisify } from "node:util";
import { gzip } from "node:zlib";

import { NextResponse } from "next/server";

import { pageOf } from "../../../../../../../lib/stack/company-rows";
import { getVendorCompanyRows } from "../../../../../../../lib/stack/queries";

const compress = promisify(gzip);

/** The rest of a vendor page's company list: the page holds only the first rows. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const search = new URL(request.url).searchParams;
  const offset = search.get("offset") ?? "0";
  if (!/^[1-9]\d{0,8}$/.test(id) || !/^\d{1,6}$/.test(offset)) return NextResponse.json({ error: "Unknown list" }, { status: 400 });
  try {
    const rows = await getVendorCompanyRows(Number(id));
    const page = pageOf(rows, { text: search.get("q") ?? "", sector: search.get("sector") ?? "", list: search.get("list") ?? "" }, Number(offset));
    const headers = { "Content-Type": "application/json", "Cache-Control": "public, max-age=60, s-maxage=300", Vary: "Accept-Encoding" };
    // Next compresses pages but not these responses, and 200 rows are about 150 KB of text.
    if (!/\bgzip\b/.test(request.headers.get("accept-encoding") ?? "")) return new NextResponse(JSON.stringify(page), { headers });
    return new NextResponse(new Uint8Array(await compress(JSON.stringify(page))), { headers: { ...headers, "Content-Encoding": "gzip" } });
  } catch (error) {
    console.error("stack vendor companies failed", error);
    return NextResponse.json({ error: "The list is unavailable" }, { status: 500 });
  }
}
