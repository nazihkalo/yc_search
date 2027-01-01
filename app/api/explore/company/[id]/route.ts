import { getExploreCompany } from "../../../../../lib/explore";

export const dynamic = "force-dynamic";

/** Public, and only for the YC companies the Explore page lists. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const noStore = { headers: { "Cache-Control": "no-store" } };
  try {
    const company = /^\d{1,9}$/.test(id) ? await getExploreCompany(Number(id)) : null;
    if (!company) return Response.json({ error: "Not found" }, { status: 404, ...noStore });
    return Response.json(company, { headers: { "Cache-Control": "public, max-age=3600, s-maxage=3600" } });
  } catch (error) {
    console.error("[explore] failed to load company", error);
    return Response.json({ error: "Could not load this company" }, { status: 500, ...noStore });
  }
}
