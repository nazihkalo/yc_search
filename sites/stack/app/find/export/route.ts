import { csvFile, EXPORT_ROWS, many } from "../../../../../lib/stack/finder";
import { strongestPerKind } from "../../../../../lib/stack/company-rows";
import { EVIDENCE_LABEL } from "../../../../../lib/stack/evidence-kinds";
import { STRENGTH_LABEL, strengthOf } from "../../../../../lib/stack/freshness";
import { findCompanies, getToolsByToken } from "../../../../../lib/stack/tool-queries";
import { SITE_URL } from "../../../brand";
import { companyHref, idFromToken } from "../../../links";
import { groupOf } from "../../../request";

export const dynamic = "force-dynamic";

/** The companies of a search as a CSV file: one row each, with the best source for every tool asked for. */
export async function GET(request: Request) {
  const search = new URL(request.url).searchParams;
  const params = Object.fromEntries([...new Set(search.keys())].map((key) => [key, search.getAll(key)]));
  try {
    const uses = await getToolsByToken(many(params.with), idFromToken);
    if (!uses.length) return new Response("Pick at least one tool", { status: 400 });
    const lacks = (await getToolsByToken(many(params.without), idFromToken)).filter((tool) => !uses.some((other) => other.id === tool.id));
    const { companies } = await findCompanies(uses.map((tool) => tool.id), lacks.map((tool) => tool.id), groupOf(params), 0, EXPORT_ROWS);
    const rows = companies.map((company) => [company.name, company.website, company.one_liner, company.year, SITE_URL + companyHref(company), ...uses.flatMap((tool) => {
      const evidence = company.evidence.filter((item) => item.vendorId === tool.id);
      const best = strongestPerKind(evidence)[0];
      return best ? [STRENGTH_LABEL[strengthOf(evidence)], EVIDENCE_LABEL[best.kind], best.url, best.seenAt.slice(0, 10)] : [null, null, null, null];
    })]);
    const head = ["Company", "Website", "What it does", "Founded", "Page", ...uses.flatMap((tool) => [`${tool.name} evidence`, `${tool.name} source type`, `${tool.name} source`, `${tool.name} last seen`])];
    return new Response(csvFile([head, ...rows]), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="companies.csv"', "Cache-Control": "public, max-age=300", "X-Robots-Tag": "noindex" } });
  } catch (error) {
    console.error("stack export failed", error);
    return new Response("The file is unavailable. Try again.", { status: 500 });
  }
}
