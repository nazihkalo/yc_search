// Reads a search as a question: "clerk vs auth0", "alternatives to datadog", "companies using stripe and clerk but not auth0",
// "stripe.com". Also matches loosely typed tool names. Kept free of the database so it can be tested.

export type CatalogTool = { id: number; name: string; slug: string | null; domain: string | null; category: string; /** Categories it belongs to besides its main one. */ also?: string[]; companies: number };

export type Intent =
  | { kind: "versus"; names: string[] }
  | { kind: "alternatives"; name: string }
  | { kind: "users"; with: string[]; without: string[] }
  | { kind: "stack"; name: string }
  | { kind: "domain"; host: string }
  | { kind: "plain"; text: string };

const clean = (text: string) => text.trim().replace(/^["“”']+|["“”'?.!]+$/g, "").trim();
const names = (text: string, by: RegExp) => text.split(by).map(clean).filter(Boolean);
const AND = /\s*(?:,|\+|&|\band\b)\s*/i;

export function parseQuery(raw: string): Intent {
  const text = raw.trim().replace(/\s+/g, " ").replace(/[?!]+$/, "").trim();
  const host = text.match(/^(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/?#].*)?$/i);
  // "Node.js" and "Next.js" are names, not addresses.
  if (host && !/\.js$/i.test(host[1])) return { kind: "domain", host: host[1].toLowerCase() };

  const alternatives = text.match(/^(?:best )?(?:alternatives?|competitors?) (?:to|for|of) (.+)$/i) ?? text.match(/^(.+?) (?:alternatives?|competitors?)$/i);
  if (alternatives) return { kind: "alternatives", name: clean(alternatives[1]) };

  const users = text.match(/^(?:(?:who|which|what)(?: (?:companies|startups))?|companies|startups)(?: (?:that|who))?(?: are)? (?:uses?|using) (.+)$/i);
  if (users) {
    const [wanted, ...unwanted] = users[1].split(/\s*(?:\b(?:but not|and not|without|not)\b)\s*/i);
    const result = { kind: "users" as const, with: names(wanted, AND), without: unwanted.flatMap((part) => names(part, AND)) };
    if (result.with.length) return result;
  }

  const stack = text.match(/^what (?:does|do|is) (.+?) (?:use|using|run on|built with)(?: .*)?$/i) ?? text.match(/^(.+?)(?:'s|’s)? (?:tech )?stack$/i);
  if (stack) return { kind: "stack", name: clean(stack[1]) };

  const versus = names(text.replace(/^compare /i, ""), /\s+(?:vs\.?|versus|compared (?:to|with))\s+/i);
  if (versus.length > 1) return { kind: "versus", names: versus };
  const compared = text.match(/^compare (.+)$/i);
  if (compared) {
    const listed = names(compared[1], /\s*(?:,|\b(?:and|with|to|or)\b)\s*/i);
    if (listed.length > 1) return { kind: "versus", names: listed };
  }
  return { kind: "plain", text };
}

export const squash = (text: string) => text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Edits between two words, counting swapped neighbours as one; stops once past `max`. */
export function editDistance(a: string, b: string, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [], last = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    if (Math.min(...row) > max) return max + 1;
    before = last; last = row;
  }
  return last[b.length];
}
/** Typos allowed in a word: none in a short one, where a single letter makes another name. */
export const typosAllowed = (length: number) => (length < 4 ? 0 : length < 8 ? 1 : 2);

/** Names people type that no source prints. */
const NICKNAMES: Record<string, string> = {
  aws: "Amazon Web Services", gcp: "Google Cloud", azure: "Microsoft Azure", postgres: "PostgreSQL", mongo: "MongoDB", gsuite: "Google Workspace", ga: "Google Analytics", ga4: "Google Analytics",
  k8s: "Kubernetes", claude: "Anthropic", chatgpt: "OpenAI", gpt: "OpenAI", sfdc: "Salesforce", dbt: "dbt Labs", grafana: "Grafana Labs", langsmith: "LangChain", devin: "Cognition", jira: "Atlassian", confluence: "Atlassian", wandb: "Weights & Biases",
};

const hostName = (domain: string | null) => (domain ? squash(domain.replace(/^www\./, "").split(".")[0]) : "");

/** The tool a typed name means, or null. Exact names win, then nicknames and web addresses, then the start of a name, then small typos. */
export function matchTool(typed: string, catalog: CatalogTool[]): { tool: CatalogTool; exact: boolean } | null {
  const word = squash(typed);
  if (!word) return null;
  const best = (test: (tool: CatalogTool) => boolean) => catalog.filter(test).sort((a, b) => b.companies - a.companies)[0];
  const lower = typed.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
  const nickname = Object.hasOwn(NICKNAMES, word) ? squash(NICKNAMES[word]) : null;
  const exact = best((tool) => squash(tool.name) === word) ?? (nickname ? best((tool) => squash(tool.name) === nickname) : undefined)
    ?? best((tool) => tool.domain?.toLowerCase() === lower) ?? (word.length > 2 ? best((tool) => hostName(tool.domain) === word) : undefined);
  if (exact) return { tool: exact, exact: true };
  const start = word.length > 2 ? best((tool) => squash(tool.name).startsWith(word)) : undefined;
  if (start) return { tool: start, exact: false };
  const close = closest(word, catalog, 1)[0];
  return close ? { tool: close, exact: false } : null;
}

/** Phrases read from vendor lists that name no tool, or a branch of one listed under its own name. Checked by hand. */
const NOT_TOOLS = new Set(["aievaluationobservabilityandmonitoringplatform", "continuoussecurityandcompliancemonitoring", "databasehostingandprovider", "devopsenabler", "engineeringandservicedelivery", "eunetherlandseuropewest4",
  "hostingfirewallslogging", "monitoringanderrortracking", "networksecuritydnscontentdelivery", "paymentsandbilling", "stripepaymenteurope"]);
// A table cell that ran into the one before it: "OktaServices and support".
const RUN_ON = /[a-z](?:Services|Cloud infrastructure, services,) and support$/;
const LISTED = /\s*[,;/]\s*(?:(?:and|or)\s+)?|\s+(?:and|or|&|\+|-|–)\s+/i;
// One firm's name can hold a comma or brackets: "Mellis, Inc. d/b/a Pika", "Prospero, LLC (Docent)".
const ONE_FIRM = /[()]|\bd\.?\/?b\.?\/?a\b|\b(?:inc|llc|ltd|limited|corp|gmbh|company)\b/i;
/** Companies a tool needs before its name, joined by "and" to one we do not know, shows that a label lists two tools. */
const WELL_KNOWN = 100;

/**
 * Builds the test for names that search should not offer: labels that list several tools ("OpenAI or Google"), run-on
 * table cells and plain phrases. A tool with its own web address is always offered. The names stay on record, with their pages.
 */
export function junkNames(catalog: CatalogTool[]) {
  const known = new Map<string, number>();
  for (const tool of catalog) known.set(squash(tool.name), Math.max(tool.companies, known.get(squash(tool.name)) ?? 0));
  for (const [nickname, name] of Object.entries(NICKNAMES)) if (!known.has(nickname)) known.set(nickname, known.get(squash(name)) ?? 0);
  // "Cloudflare Workers AI" names Cloudflare.
  const names = (part: string) => part.split(/\s+/).some((_, index, words) => { const start = squash(words.slice(0, index + 1).join(" ")); return start.length > 2 && known.has(start); });
  return (tool: { name: string; domain: string | null }) => {
    if (tool.domain) return false;
    if (NOT_TOOLS.has(squash(tool.name)) || RUN_ON.test(tool.name)) return true;
    if (ONE_FIRM.test(tool.name)) return false;
    const parts = tool.name.split(LISTED).filter(Boolean);
    return parts.length > 1 && (parts.filter(names).length > (tool.name.includes(",") ? 0 : 1) || parts.some((part) => (known.get(squash(part)) ?? 0) >= WELL_KNOWN));
  };
}

/** Items whose name is a typo or two from the word, nearest first. */
export function closest<T extends { name: string; companies?: number }>(typed: string, items: T[], limit: number): T[] {
  const word = squash(typed), max = typosAllowed(word.length);
  if (!max) return [];
  return items.map((item) => ({ item, distance: editDistance(word, squash(item.name), max) })).filter((row) => row.distance <= max)
    .sort((a, b) => a.distance - b.distance || (b.item.companies ?? 0) - (a.item.companies ?? 0)).slice(0, limit).map((row) => row.item);
}

/** One tool per line, or separated by commas, semicolons or bullets. */
export function splitToolList(text: string, max = 40) {
  const seen = new Set<string>();
  return text.slice(0, 4000).split(/[\n\r,;|•·]+/).map((part) => part.replace(/^[\s\-*\d.)]*\s/, "").trim().slice(0, 60))
    .filter((part) => { const key = squash(part); return key && !seen.has(key) && seen.add(key); }).slice(0, max);
}

/** Everyday words for a category that its label does not contain. */
export const CATEGORY_WORDS: Record<string, string> = {
  "foundational-llms": "ai models llm gpt", "model-serving-inference": "gpu hosting llm inference", "ai-gateways": "llm router routing proxy model aggregator openrouter", "image-video-ai": "gen ai generative ai avatars image generator video generator text to video creative", neocloud: "gpu cloud compute", "vector-databases": "embeddings rag search", "data-labeling": "annotation labelling human data rlhf training data experts", llmops: "evals tracing prompts monitoring ai",
  "agent-tools": "ai agents scraping sandbox browser", "voice-ai-models-infrastructure": "speech models infrastructure transcription tts stt gen ai generative ai", "coding-agents": "ai code editor ide copilot", "ai-meeting-notetakers": "notes transcription calls",
  "data-warehouses": "warehouse olap analytics lakehouse", "app-db": "db sql postgres nosql database cache", pipelines: "etl elt kafka reverse etl ingestion", "data-orchestration": "airflow jobs scheduler", "business-intelligence": "bi dashboards reporting charts",
  cloud: "hosting infrastructure servers iaas", "web-hosting-and-site-builders": "cdn deploy frontend website cms", devops: "ci cd git repository docs internal tools", workflows: "background jobs queue durable execution", observability: "logging logs monitoring errors apm alerting on-call",
  "messaging-infrastructure": "email api sms notifications transactional push", "product-analytics-cdp-event-infrastructure": "analytics tracking events feature flags session replay", "identity-providers": "auth authentication login sso users", payments: "billing subscriptions checkout invoicing",
  "ai-support-bots": "helpdesk chat ticketing live chat", "software-design": "ui ux prototyping", "project-management": "tasks issues tickets wiki docs", communication: "chat video meetings", "application-security": "appsec sast code scanning vulnerabilities", "endpoint-security": "edr mdm antivirus devices",
  "password-managers": "secrets vault", compliance: "soc 2 iso gdpr audit cspm", crm: "customer relationship contacts pipeline", "sales-data-providers": "leads enrichment prospecting", "sales-execution-and-orchestration": "outbound sequences automation revenue", "email-marketing": "newsletter campaigns lifecycle",
  integrations: "ipaas zapier automation unified api connectors no-code sync", contracts: "esign docusign clm legal agreements proposals signing", training: "lms courses onboarding education elearning", ecommerce: "ecommerce online store shop shipping reviews loyalty returns",
  "marketing-measurement": "attribution", seo: "search engine rankings", aeo: "answer engine ai search visibility", "paid-ads": "advertising ppc", fpa: "budgeting forecasting finance planning", "back-office": "payroll hr hiring recruiting ats expenses cards accounting",
};
/** Whether typed text names a category, by its label or an everyday word for it. */
export function namesCategory(category: { id: string; label: string; group: string }, typed: string) {
  const term = typed.trim().toLowerCase();
  if (!term) return true;
  if (`${category.label} ${category.group}`.toLowerCase().includes(term)) return true;
  return term.length > 1 && ` ${CATEGORY_WORDS[category.id] ?? ""}`.includes(` ${term}`);
}
