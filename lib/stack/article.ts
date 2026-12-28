import type { Evidence, EvidenceKind } from "./queries";
import type { Topic } from "./topics";

// The sentences on company and topic pages, written from the evidence alone.
// No model: every claim here is one the linked sources support, and the same
// data always gives the same text.

export type ArticleTool = { id: number; name: string; category: string | null; evidence: Evidence[] };
/** How widely a vendor is used across the index, and where it ranks in its category. */
export type Reach = { companies: number; rank: number; of: number };

const n = (value: number) => value.toLocaleString("en-US");

export function joinNames(names: string[]) {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function ordinal(value: number) {
  const tens = value % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[value % 10] ?? "th";
  return `${n(value)}${suffix}`;
}

const STRENGTH: EvidenceKind[] = ["subprocessor", "disclosed_vendor", "company_post", "case_study", "logo"];
const CLAIM: Record<EvidenceKind, (company: string, tool: string) => string> = {
  subprocessor: (company, tool) => `${company} lists ${tool} as a subprocessor`,
  disclosed_vendor: (company, tool) => `${company} names ${tool} on its privacy or security pages`,
  company_post: (company, tool) => `${company} has written about running ${tool}`,
  case_study: (company, tool) => `${tool} has published a customer story about ${company}`,
  logo: (company, tool) => `${tool} shows ${company} on its customer page`,
};

/** "Acme lists Stripe as a subprocessor, and Stripe has published a customer story about Acme." */
export function evidenceSentence(company: string, tool: ArticleTool) {
  const kinds = STRENGTH.filter((kind) => tool.evidence.some((item) => item.kind === kind)).slice(0, 2);
  if (!kinds.length) return "";
  return `${kinds.map((kind, index) => {
    const text = CLAIM[kind](company, tool.name);
    return index ? text.replace(new RegExp(`^${escape(company)}`), "it") : text;
  }).join(", and ")}.`;
}
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The latest date any source for this tool was seen. */
export function lastSeen(tool: ArticleTool) {
  const latest = tool.evidence.map((item) => item.seenAt).sort().at(-1);
  return latest ? new Date(latest).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }) : null;
}

/** "Stripe is used by 412 of the 1,864 companies tracked here, the most of any payments and billing tool." */
export function reachSentence(tool: string, reach: Reach | undefined, total: number, categoryLabel: string | null) {
  if (!reach) return "";
  const base = `${tool} is used by ${n(reach.companies)} of the ${n(total)} companies tracked here`;
  if (!categoryLabel || reach.of < 2) return `${base}.`;
  return reach.rank === 1
    ? `${base}, more than any other tool in ${categoryLabel}.`
    : `${base}, ${ordinal(reach.rank)} of ${n(reach.of)} tools in ${categoryLabel}.`;
}

export const topicQuestion = (topic: Pick<Topic, "noun">, company: string) => `What ${topic.noun} does ${company} use?`;

/** The one-paragraph answer at the top of a topic page. */
export function topicAnswer(company: string, topic: Pick<Topic, "noun">, tools: ArticleTool[]) {
  const sources = new Set(tools.flatMap((tool) => tool.evidence.map((item) => item.url ?? `${tool.id}:${item.kind}`))).size;
  const names = tools.map((tool) => tool.name);
  const lead = names.length > 6 ? `${names.slice(0, 5).join(", ")} and ${n(names.length - 5)} more` : joinNames(names);
  return `${company} uses ${lead} for its ${topic.noun}, according to ${sources === 1 ? "one public source" : `${n(sources)} public sources`}.`;
}

export type Area = { label: string; tools: string[] };

const listed = (names: string[], limit: number) => (names.length > limit ? `${names.slice(0, limit).join(", ")} and ${n(names.length - limit)} more` : joinNames(names));

/** The opening paragraph of a company page. Tools without a category belong to no area, so a company with only those has them named instead. */
export function stackSummary(company: string, tools: string[], areas: Area[]) {
  if (!tools.length) return `No public source names a tool ${company} uses yet.`;
  const lead = `${company} uses ${n(tools.length)} ${tools.length === 1 ? "tool" : "tools"} with public evidence`;
  const parts = areas.filter((area) => area.tools.length).sort((a, b) => b.tools.length - a.tools.length).slice(0, 3).map((area) => `${area.label} (${listed(area.tools, 3)})`);
  if (!parts.length) return `${lead}: ${listed(tools, 5)}.`;
  return `${lead}. ${parts.length > 1 ? "The most documented areas are" : "The most documented area is"} ${joinNames(parts)}.`;
}

export const ABSENCE_NOTE = (company: string) => `A tool missing here means no public source was found, not that ${company} does not use it.`;

export type Faq = { question: string; answer: string };

/** Questions answered on a company page, also given to search engines as FAQ data. */
export function companyFaq(company: string, toolCount: number, topics: { topic: Pick<Topic, "noun">; tools: ArticleTool[] }[]) {
  const faq: Faq[] = [];
  if (toolCount) faq.push({ question: `What tech stack does ${company} use?`, answer: `${company} uses ${n(toolCount)} ${toolCount === 1 ? "tool" : "tools"} with public evidence, ${toolCount === 1 ? "" : "each "}linked to the page that names it. ${ABSENCE_NOTE(company)}` });
  for (const { topic, tools } of topics.slice(0, 8)) faq.push({ question: topicQuestion(topic, company), answer: topicAnswer(company, topic, tools) });
  return faq;
}
