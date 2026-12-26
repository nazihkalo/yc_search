import { PEERS } from "../../../../lib/stack/peers";
import { STACK_CATEGORIES } from "../../../../lib/stack/providers";
import { OPERATIONS } from "../../agent/operations";
import { BRAND, SITE_URL } from "../../brand";

// A plain-text guide for language models and agents: what the site is, where the
// data comes from and which addresses answer which question. Built from the
// category list, so it needs no database and changes only with a deploy.
export const dynamic = "force-static";

export function GET() {
  const groups = [...new Set(STACK_CATEGORIES.map((category) => category.group))];
  const body = [
    `# ${BRAND.name}`,
    "",
    `> ${BRAND.description} Free to read; no account needed.`,
    "",
    "Each company and tool pair links to the public page that supports it: a company's subprocessor, security or privacy page, a customer story, or a vendor's own customer page. Counts are companies with public evidence, not market share. Companies covered include Y Combinator companies and lists such as the Forbes AI 50 and Forbes Cloud 100.",
    "",
    "## How to use the site",
    "",
    `- Who uses a tool: ${SITE_URL}/vendor/<tool>, for example ${SITE_URL}/vendor/cloudflare`,
    `- What a company uses: ${SITE_URL}/company/<company>, for example ${SITE_URL}/company/lovable`,
    `- One part of a company's stack: ${SITE_URL}/company/<company>/<topic>, for example ${SITE_URL}/company/lovable/database`,
    `- Tools in a category, ranked by how many companies use them: ${SITE_URL}/category/<category>`,
    `- Published prices of the tools in one category, converted to the same units: ${SITE_URL}/pricing/<category>, for example ${SITE_URL}/pricing/observability`,
    `- Two to four tools side by side, by who uses them: ${SITE_URL}/versus/<tool>/<tool>, for example ${SITE_URL}/versus/clerk/auth0`,
    `- Usual tool for each job in a group of companies: ${SITE_URL}/?peers=<${PEERS.map((peers) => peers.id).join("|")}>`,
    `- Tools a group uses for one job: ${SITE_URL}/shortlist?category=<category>&peers=<group>, or in place of peers sector=sector:<id>, list=<id> and to=<year>`,
    `- Companies using some tools and not others: ${SITE_URL}/find?with=<tool>&with=<tool>&without=<tool>`,
    `- Tools dropped and added on published vendor lists: ${SITE_URL}/switches`,
    `- Filter any list to a group of companies with ?cohort=yc, ?cohort=forbes_ai50 or ?cohort=forbes_cloud100`,
    `- How the data is collected and what it does not show: ${SITE_URL}/method`,
    `- Every page: ${SITE_URL}/sitemap.xml`,
    "",
    "## For agents and code",
    "",
    `- MCP server (Streamable HTTP, no sign-in): ${SITE_URL}/mcp`,
    `- The same answers as JSON: ${SITE_URL}/api/v1/<name>, for example ${SITE_URL}/api/v1/top_tools?category=app-db&group=ai`,
    ...OPERATIONS.map((item) => `  - ${item.name}: ${item.description}`),
    `- OpenAPI description: ${SITE_URL}/api/v1/openapi.json`,
    `- How to connect each assistant: ${SITE_URL}/agents`,
    "",
    "## Categories",
    "",
    ...groups.flatMap((group) => [
      `### ${group}`,
      "",
      ...STACK_CATEGORIES.filter((category) => category.group === group).map((category) => `- [${category.label}](${SITE_URL}/category/${category.id})`),
      "",
    ]),
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
