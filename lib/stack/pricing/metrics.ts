// The things tools charge for, each with one standard quantity. A price is only
// comparable once both sides are per the same amount of the same thing, so every
// published rate is converted to its metric's quantity (see normalize.ts).

export type Metric = {
  id: string;
  /** What is counted, in the plural: "input tokens". */
  noun: string;
  label: string;
  /** Prices are stated per this many. */
  per: number;
  /** "per 1M input tokens" */
  unit: string;
  /** Charged for each month the thing exists, rather than each time it happens. */
  monthly?: boolean;
  /** How the model is told to recognise it, where the noun is not enough. */
  about?: string;
  /** A usual amount for a growing company, where a calculator starts. */
  usual?: number;
  /** Words the page must use near the price. Keeps a price for SMS from being filed under email. */
  words: RegExp;
};

const m = (id: string, label: string, noun: string, per: number, unit: string, words: RegExp, rest: Partial<Metric> = {}): Metric => ({ id, label, noun, per, unit, words, ...rest });

export const METRICS: Metric[] = [
  m("seats", "Users", "users", 1, "per user a month", /user|seat|member|agent|editor|people|person|licen[sc]e|developer|contributor|maker|collaborator|creator|admin|builder|\brep\b|teammate/i, { about: "users, members, editors, agents or developers who sign in to the tool", monthly: true, usual: 10 }),
  m("employees", "Employees", "employees", 1, "per employee a month", /employee|worker|person|people|contractor|\bEOR\b|payroll/i, { monthly: true, usual: 50 }),
  m("input_tokens", "Input tokens", "input tokens", 1e6, "per 1M input tokens", /token|input|prompt|mtok/i, { usual: 100e6 }),
  m("cached_input_tokens", "Cached input tokens", "cached input tokens", 1e6, "per 1M cached input tokens", /cach|read|hit/i, { about: "cache reads only", usual: 100e6 }),
  m("output_tokens", "Output tokens", "output tokens", 1e6, "per 1M output tokens", /token|output|completion|mtok/i, { usual: 20e6 }),
  m("embedding_tokens", "Embedding tokens", "embedding tokens", 1e6, "per 1M embedding tokens", /token|embed/i, { usual: 100e6 }),
  m("emails", "Emails", "emails", 1000, "per 1,000 emails", /e-?mail|send|message/i, { usual: 100_000 }),
  m("sms", "SMS", "text messages", 1, "per text message", /sms|text|message|segment/i, { usual: 5000 }),
  m("messages", "Messages", "messages", 1000, "per 1,000 messages", /message|notification|push/i, { usual: 100_000 }),
  m("call_minutes", "Call minutes", "call minutes", 1, "per call minute", /min|call|voice/i, { about: "phone or video call minutes, or voice agent minutes", usual: 5000 }),
  m("audio_minutes", "Audio minutes", "minutes of audio", 1, "per minute of audio", /min|hour|audio|speech|transcri/i, { about: "minutes of audio transcribed or generated", usual: 5000 }),
  m("characters", "Characters", "characters", 1000, "per 1,000 characters", /char/i, { usual: 1e6 }),
  m("video_minutes", "Video minutes", "minutes of video", 1, "per minute of video", /min|video|sec/i, { usual: 1000 }),
  m("images", "Images", "images", 1, "per image", /image|picture|photo|generation/i, { about: "images generated", usual: 1000 }),
  m("mau", "Monthly active users", "monthly active users", 1000, "per 1,000 monthly active users", /\bMAUs?\b|\bMRUs?\b|\bMTUs?\b|active|retained|tracked|\busers?\b/i, { about: "monthly active, retained or tracked users: MAU, MRU, MTU", monthly: true, usual: 10_000 }),
  m("contacts", "Contacts", "contacts", 1000, "per 1,000 contacts a month", /contact|subscriber|profile|lead|record/i, { about: "contacts, subscribers or profiles kept in the account", monthly: true, usual: 10_000 }),
  m("events", "Events", "events", 1e6, "per 1M events", /event|data point|span|trace|metric/i, { about: "analytics events, log events, data points or metrics", usual: 10e6 }),
  m("spans", "Spans", "spans", 1e6, "per 1M spans", /span/i, { usual: 10e6 }),
  m("errors", "Errors", "errors", 1000, "per 1,000 errors", /error|exception|event/i, { usual: 100_000 }),
  m("traces", "Traces", "traces", 1000, "per 1,000 traces", /trace|span|observation/i, { about: "LLM or application traces", usual: 100_000 }),
  m("sessions", "Session replays", "session replays", 1000, "per 1,000 session replays", /replay|session|recording/i, { usual: 10_000 }),
  m("feature_flag_requests", "Feature flag requests", "feature flag requests", 1e6, "per 1M feature flag requests", /flag|request|MFCR/i, { usual: 1e6 }),
  m("log_gb", "Data ingested", "GB ingested", 1, "per GB ingested", /\bG(i)?B|\bT(i)?B|gigabyte|terabyte/i, { about: "GB of logs or data sent in, processed or ingested", usual: 100 }),
  m("storage_gb", "Storage", "GB stored", 1, "per GB stored a month", /\bG(i)?B|\bT(i)?B|gigabyte|terabyte/i, { about: "GB kept for a month", monthly: true, usual: 100 }),
  m("transfer_gb", "Data transfer", "GB transferred", 1, "per GB transferred", /\bG(i)?B|\bT(i)?B|gigabyte|terabyte/i, { about: "GB of bandwidth, egress or data transfer", usual: 500 }),
  m("requests", "Requests", "requests", 1e6, "per 1M requests", /request|call|invocation|\bAPI\b|quer|operation|command/i, { about: "API requests, function invocations, queries or commands", usual: 10e6 }),
  m("searches", "Searches", "searches", 1000, "per 1,000 searches", /search|serp|quer|request|result|call/i, { about: "web or document searches", usual: 10_000 }),
  m("pages", "Pages", "pages", 1000, "per 1,000 pages", /page|scrape|crawl|url|document/i, { about: "pages scraped, crawled or parsed", usual: 10_000 }),
  m("reads", "Reads", "reads", 1e6, "per 1M reads", /read/i, { usual: 10e6 }),
  m("writes", "Writes", "writes", 1e6, "per 1M writes", /write/i, { usual: 5e6 }),
  m("runs", "Runs", "runs", 1000, "per 1,000 runs", /run|execution|task|action|step|workflow|job/i, { about: "workflow runs, task executions, actions or steps", usual: 100_000 }),
  m("rows", "Rows", "rows", 1e6, "per 1M rows", /row|record|\bMAR\b/i, { usual: 5e6 }),
  m("conversations", "Conversations", "conversations", 1, "per conversation", /conversation|resolution|resolved|ticket|outcome|chat/i, { about: "support conversations, tickets or AI resolutions", usual: 1000 }),
  m("build_minutes", "Build minutes", "build minutes", 1, "per build minute", /min/i, { usual: 5000 }),
  m("gpu_hours", "GPU hours", "GPU hours", 1, "per GPU hour", /gpu|hour|\bhr?\b|sec|[ABHLT]\d{2,3}/i, { usual: 100 }),
  m("cpu_hours", "CPU hours", "CPU hours", 1, "per CPU hour", /cpu|core|hour|\bhr?\b|sec/i, { usual: 730 }),
  m("memory_gb_hours", "Memory", "GB-hours of memory", 1, "per GB-hour of memory", /\bG(i)?B|memory|ram/i, { usual: 1460 }),
  m("compute_hours", "Compute hours", "compute hours", 1, "per compute hour", /hour|\bhr?\b|compute|\bCU\b|unit|minute|sec/i, { usual: 730 }),
  m("hosts", "Hosts", "hosts", 1, "per host a month", /host|server|instance|node|device|endpoint|machine/i, { monthly: true, usual: 10 }),
  m("connections", "Sign-in connections", "connections", 1, "per connection a month", /connection|sso|saml|directory|scim/i, { about: "enterprise SSO, SAML or directory sync connections", monthly: true, usual: 5 }),
  m("payment_percent", "Payments taken", "taken in payments", 1, "of each payment", /%/, { about: "a percentage fee on each payment", usual: 50_000 }),
  m("payment_fixed", "Fixed payment fee", "payments", 1, "per payment", /transaction|payment|charge|\+|¢|\$|€|£/i, { about: "a fixed fee on each payment" }),
  m("credits", "Credits", "credits", 1, "per credit", /credit|unit|token|\bDBU\b|\bACU\b/i, { about: "the vendor’s own credits or units" }),
];

export const METRIC_IDS = METRICS.map((metric) => metric.id);
const byId = new Map(METRICS.map((metric) => [metric.id, metric]));
export const metricById = (id: string | null | undefined) => (id ? byId.get(id) ?? null : null);

/** A price in the amount people quote it by. A call that costs cents is quoted by the thousand, a CDN request by the million. */
export function quoted(metric: Metric, price: number): { price: number; unit: string } {
  // "$3 per run", not "$3,000 per 1,000 runs".
  if (metric.per === 1000 && price >= 1000) return { price: price / 1000, unit: metric.unit.replace("1,000 ", "").replace(/(ch)es\b|s\b(?=$| a month)/, "$1") };
  return metric.id === "requests" && price >= 300 ? { price: price / 1000, unit: "per 1,000 requests" } : { price, unit: metric.unit };
}

/** Time and size units that a page may use in place of the metric's own. The factor turns one of them into the metric's unit. */
export const UNIT_FACTORS: Record<string, Record<string, number>> = {
  gb: { log_gb: 1, storage_gb: 1, transfer_gb: 1, memory_gb_hours: 1 }, mb: { log_gb: 1 / 1000, storage_gb: 1 / 1000, transfer_gb: 1 / 1000 }, tb: { log_gb: 1000, storage_gb: 1000, transfer_gb: 1000 },
  second: { gpu_hours: 1 / 3600, cpu_hours: 1 / 3600, compute_hours: 1 / 3600, memory_gb_hours: 1 / 3600, audio_minutes: 1 / 60, video_minutes: 1 / 60, call_minutes: 1 / 60, build_minutes: 1 / 60 },
  minute: { gpu_hours: 1 / 60, cpu_hours: 1 / 60, compute_hours: 1 / 60, memory_gb_hours: 1 / 60, audio_minutes: 1, video_minutes: 1, call_minutes: 1, build_minutes: 1 },
  hour: { gpu_hours: 1, cpu_hours: 1, compute_hours: 1, memory_gb_hours: 1, audio_minutes: 60, video_minutes: 60, call_minutes: 60, build_minutes: 60 },
};
