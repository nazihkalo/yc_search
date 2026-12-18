import { load } from "cheerio";

import { execute, query } from "../db";
import { STACK_CATEGORIES } from "./providers";

// What kind of company each one is, so every ranking can be narrowed to
// "what do fintech companies use". Two kinds of sector:
//   industry sectors, from YC's own labels and the company's description
//   tool:<category>, for a company that is itself a tracked vendor in that category
// Rules, not a model: the same input always gives the same answer, and raising
// CLASSIFIER_VERSION reclassifies everything.

export const CLASSIFIER_VERSION = 1;

type Sector = { id: string; label: string; yc?: RegExp; text: RegExp };
/** `yc` matches YC's industry, subindustry and tags (strong); `text` matches free text (weak). */
export const SECTORS: Sector[] = [
  { id: "ai", label: "AI & Machine Learning", yc: /^(ai|generative ai|machine learning|ai assistant|aiops|computer vision|conversational ai|reinforcement learning|nlp|deep learning|llm)$/i, text: /\b(a\.?i\.?|artificial intelligence|machine learning|llms?|gen(erative)? ?ai|language models?|ai agents?|agentic|neural)\b/i },
  { id: "devtools", label: "Developer Tools", yc: /^(developer tools|api|open source|devops|design tools)$|engineering, product and design/i, text: /\b(developers?|devops|apis?|sdks?|open[- ]source|engineering teams|code|coding|software teams)\b/i },
  { id: "infrastructure", label: "Infrastructure & Cloud", yc: /^(infrastructure|cloud computing|databases?|kubernetes)$|b2b -> infrastructure/i, text: /\b(cloud|infrastructure|databases?|kubernetes|compute|gpus?|serverless|observability|data ?cent(er|re)s?)\b/i },
  { id: "data", label: "Data & Analytics", yc: /^(analytics|data engineering|big data|business intelligence|data science)$|b2b -> analytics/i, text: /\b(analytics|data (platform|warehouse|pipelines?|teams?|infrastructure)|business intelligence|dashboards?)\b/i },
  { id: "security", label: "Security & Compliance", yc: /^(security|cybersecurity|compliance|privacy|identity)$|b2b -> security/i, text: /\b(security|cyber\w*|compliance|fraud|identity (verification|management)|soc ?2|privacy)\b/i },
  { id: "fintech", label: "Fintech", yc: /fintech|^(payments|banking|insurance|neobank|investing|finance|crypto \/ web3|lending|accounting|insurtech)$|finance and accounting/i, text: /\b(fintech|payments?|banking|banks?|lending|loans?|insur\w+|invest(ing|ment|ors?)|financial|accounting|payroll|crypto\w*|treasury|expense|billing|tax(es)?)\b/i },
  { id: "healthcare", label: "Healthcare & Bio", yc: /healthcare|^(health tech|biotech|digital health|consumer health services|medical devices|therapeutics|diagnostics|telehealth|mental health)$/i, text: /\b(health\w*|medical|clinic\w*|patients?|biotech\w*|pharma\w*|drug|therap\w+|hospitals?|care teams?)\b/i },
  { id: "legal", label: "Legal", yc: /^legaltech$|b2b -> legal/i, text: /\b(legal|law firms?|lawyers?|attorneys?|contracts?|litigation)\b/i },
  { id: "sales-marketing", label: "Sales & Marketing", yc: /^(marketing|sales|advertising|crm|sales enablement)$|b2b -> (sales|marketing)/i, text: /\b(sales|marketing|crm|advertis\w+|seo|go-to-market|gtm|revenue teams?|leads?|outbound)\b/i },
  { id: "hr", label: "HR & Recruiting", yc: /^(hr tech|recruiting)$|human resources|recruiting and talent/i, text: /\b(recruit\w+|hiring|talent|human resources|hr|workforce|employees?)\b/i },
  { id: "productivity", label: "Productivity & Collaboration", yc: /^(productivity|collaboration|workflow automation|automation)$|b2b -> productivity/i, text: /\b(productivity|collaborat\w+|workflows?|project management|meetings?|notes|documents?|workspace)\b/i },
  { id: "support", label: "Customer Support", yc: /^(customer support|customer service|customer success)$/i, text: /\b(customer (support|service|experience|success)|help ?desk|contact cent(er|re))\b/i },
  { id: "commerce", label: "E-commerce & Retail", yc: /^(e-commerce|marketplace|retail)$|b2b -> retail/i, text: /\b(e-?commerce|retail\w*|shop\w*|marketplaces?|merchants?)\b/i },
  { id: "consumer", label: "Consumer", yc: /^consumer|^(social|gaming|entertainment|community|food)$/i, text: /\b(consumers?|social (network|app)|games?|gaming|dating|families|personal)\b/i },
  { id: "education", label: "Education", yc: /^(education|elearning|edtech)$/i, text: /\b(educat\w+|learning platform|schools?|students?|teachers?|tutor\w*|courses?)\b/i },
  { id: "real-estate", label: "Real Estate & Construction", yc: /real estate|^(proptech|construction|housing)$/i, text: /\b(real estate|propert(y|ies)|construction|contractors?|housing|mortgages?|architect\w*)\b/i },
  { id: "industrials", label: "Robotics, Hardware & Manufacturing", yc: /industrials|^(robotics|hardware|hard tech|manufacturing|aerospace|industrial|drones|semiconductors)$/i, text: /\b(robot\w*|manufactur\w+|hardware|aerospace|drones?|semiconductors?|chips|factory|factories|satellites?|autonomous)\b/i },
  { id: "logistics", label: "Supply Chain & Logistics", yc: /^(logistics|supply chain|delivery|transportation)$|supply chain and logistics/i, text: /\b(logistics|supply chain|freight|shipping|fleets?|warehous\w+|deliver(y|ies)|trucking)\b/i },
  { id: "climate-energy", label: "Climate & Energy", yc: /^(climate|energy|sustainability|cleantech)$|industrials -> (climate|energy)/i, text: /\b(climate|energy|carbon|solar|batter(y|ies)|sustainab\w+|electric vehicles?|nuclear|grid)\b/i },
  { id: "government", label: "Government & Defense", yc: /^(govtech|defense)$|government/i, text: /\b(government|defen[cs]e|public sector|military|national security)\b/i },
  { id: "media", label: "Media & Content", yc: /^(video|media|content|creator economy|music)$|consumer -> content/i, text: /\b(video|media|creators?|music|podcasts?|publishing|newsrooms?|streaming)\b/i },
];

export const toolSector = (categoryId: string) => `tool:${categoryId}`;

/** Display name for any sector id, or null when the id is unknown. */
export function sectorLabel(id: string) {
  if (id.startsWith("tool:")) { const category = STACK_CATEGORIES.find((item) => item.id === id.slice(5)); return category ? `${category.label} vendors` : null; }
  return SECTORS.find((sector) => sector.id === id)?.label ?? null;
}

export type SectorInput = { industry?: string | null; subindustry?: string | null; industries?: string[]; tags?: string[]; text?: string | null };

/**
 * Up to three industry sectors, strongest first. A YC label counts for more
 * than a word in a description, and a sector needs a real signal: one passing
 * mention of "sales" on a database company's homepage is not enough.
 */
export function classifySectors(input: SectorInput) {
  const labels = [input.industry, input.subindustry, ...(input.industries ?? []), ...(input.tags ?? [])].filter((value): value is string => Boolean(value));
  const text = input.text ?? "";
  const scored = SECTORS.map((sector, order) => {
    const structured = sector.yc ? labels.filter((label) => sector.yc!.test(label)).length : 0;
    const mentions = (text.match(new RegExp(sector.text.source, "gi")) ?? []).length;
    return { id: sector.id, order, score: structured * 3 + Math.min(mentions, 3) };
  }).filter((item) => item.score >= 2 || (item.score >= 1 && !labels.length && text.length < 200));
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).slice(0, 3).map((item) => item.id);
}

/** A homepage's own one-line description of the company. */
export function descriptionFromHtml(html: string) {
  const $ = load(html);
  const pick = (selector: string) => $(selector).attr("content")?.replace(/\s+/g, " ").trim();
  const description = [pick('meta[name="description"]'), pick('meta[property="og:description"]'), pick('meta[name="twitter:description"]')].find((value) => value && value.length >= 20);
  const title = $("title").first().text().replace(/\s+/g, " ").trim();
  const text = [description, title && !description?.includes(title) ? title : null].filter(Boolean).join(" | ");
  return text ? text.slice(0, 400) : null;
}

const parseList = (value: string | null) => { try { const parsed = JSON.parse(value ?? "[]"); return Array.isArray(parsed) ? parsed.map(String) : []; } catch { return []; } };
const DOMAIN_SQL = "regexp_replace(regexp_replace(LOWER(c.website), '^https?://(www\\.)?', ''), '[/?#:].*$', '')";

/** Classifies companies that are new, have a newly fetched description, or predate the current rules. */
export async function classifyCompanies(limit = 5000) {
  const rows = await query<{ id: number; industry: string | null; subindustry: string | null; industries: string | null; tags: string | null; one_liner: string | null; long_description: string | null; description: string | null }>(`
    SELECT c.id, c.industry, c.subindustry, c.industries, c.tags, c.one_liner, LEFT(c.long_description, 600) AS long_description, p.description
    FROM companies c LEFT JOIN stack_company_profiles p ON p.company_id = c.id
    WHERE p.company_id IS NULL OR p.classified_version IS DISTINCT FROM @version OR p.classified_at IS NULL OR p.classified_at < p.fetched_at
    ORDER BY c.id LIMIT @limit`, { version: CLASSIFIER_VERSION, limit });
  for (const row of rows) {
    const sectors = classifySectors({ industry: row.industry, subindustry: row.subindustry, industries: parseList(row.industries), tags: parseList(row.tags),
      text: [row.one_liner, row.long_description, row.description].filter(Boolean).join(" ") });
    await execute("DELETE FROM stack_company_sectors WHERE company_id = @id AND sector NOT LIKE 'tool:%'", { id: row.id });
    for (const sector of sectors) await execute("INSERT INTO stack_company_sectors (company_id, sector) VALUES (@id, @sector) ON CONFLICT DO NOTHING", { id: row.id, sector });
    await execute(`INSERT INTO stack_company_profiles (company_id, classified_version, classified_at) VALUES (@id, @version, NOW())
      ON CONFLICT (company_id) DO UPDATE SET classified_version = @version, classified_at = NOW()`, { id: row.id, version: CLASSIFIER_VERSION });
  }
  // A company that is itself a tracked vendor belongs to that tool category's sector.
  const stale = await execute(`DELETE FROM stack_company_sectors s WHERE s.sector LIKE 'tool:%' AND NOT EXISTS (
    SELECT 1 FROM companies c JOIN stack_providers p ON p.domain = ${DOMAIN_SQL} WHERE c.id = s.company_id AND p.category IS NOT NULL AND s.sector = 'tool:' || p.category)`);
  const added = await execute(`INSERT INTO stack_company_sectors (company_id, sector)
    SELECT c.id, 'tool:' || p.category FROM companies c JOIN stack_providers p ON p.domain = ${DOMAIN_SQL} WHERE p.category IS NOT NULL AND c.website IS NOT NULL
    ON CONFLICT DO NOTHING`);
  return { classified: rows.length, toolSectors: added - stale };
}
