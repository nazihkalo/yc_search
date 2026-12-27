import type { StackCategory } from "./providers";

// Some tools do more than one job. Each has one main category, the job most of
// its customers buy it for, set in providers.ts or found-tools.ts. This list adds
// the other categories it belongs to.
//
// The evidence says that a company uses a tool, not what for. So rankings, shares,
// totals and the tool map count a tool once, under its main category, and its
// other categories show it apart from the ranking: otherwise every MongoDB
// customer would count as a user of a vector database.
//
// List a job only if the tool sells it as a product of its own. A checkbox feature does not count.
export const ALSO: Record<string, StackCategory[]> = {
  // Databases, warehouses and pipelines
  "mongodb.com": ["vector-databases"],
  "postgresql.org": ["vector-databases"],
  "supabase.com": ["identity-providers", "vector-databases"],
  "redis.io": ["vector-databases"],
  "upstash.com": ["vector-databases", "workflows"],
  "elastic.co": ["observability", "vector-databases"],
  "singlestore.com": ["app-db", "vector-databases"],
  "clickhouse.com": ["observability"],
  "victoriametrics.com": ["app-db"],
  "hazelcast.com": ["pipelines"],
  "aiven.io": ["pipelines"],
  "instaclustr.com": ["pipelines"],
  "firebase.com": ["identity-providers", "web-hosting-and-site-builders"],
  "oracle.com": ["app-db", "data-warehouses"],
  "ubicloud.com": ["app-db"],
  "databricks.com": ["pipelines", "data-orchestration"],
  "mozartdata.com": ["pipelines"],
  "materialize.com": ["data-warehouses"],
  "risingwave.com": ["data-warehouses"],
  "timeplus.com": ["data-warehouses"],
  "keboola.com": ["data-orchestration"],
  "segment.com": ["pipelines"],
  "rudderstack.com": ["pipelines"],
  "snowplow.io": ["pipelines"],
  "hightouch.com": ["product-analytics-cdp-event-infrastructure"],
  "qlik.com": ["pipelines"],
  "snaplogic.com": ["pipelines"],
  "cribl.io": ["pipelines"],
  "supermetrics.com": ["pipelines"],
  "funnel.io": ["pipelines"],
  "adverity.com": ["pipelines"],
  "improvado.io": ["pipelines"],
  "temporal.io": ["data-orchestration"],
  "orkes.io": ["data-orchestration"],
  "windmill.dev": ["data-orchestration"],
  // Large clouds: their databases, warehouses and pipelines are sold under names of their own.
  "aws.amazon.com": ["app-db", "data-warehouses", "pipelines", "data-orchestration", "model-serving-inference"],
  "cloud.google.com": ["app-db", "data-warehouses", "pipelines", "data-orchestration", "model-serving-inference"],
  "azure.microsoft.com": ["app-db", "data-warehouses", "pipelines", "data-orchestration", "model-serving-inference"],
  // Everything else
  "anthropic.com": ["coding-agents"],
  "openai.com": ["coding-agents", "image-video-ai", "voice-ai-models-infrastructure"],
  "mistral.ai": ["coding-agents"],
  "github.com": ["coding-agents", "application-security"],
  "gitlab.com": ["application-security"],
  "datadoghq.com": ["compliance", "llmops"],
  "cloudflare.com": ["application-security", "ai-gateways"],
  "konghq.com": ["ai-gateways"],
  "helicone.ai": ["ai-gateways"],
  "fal.ai": ["image-video-ai"],
  "replicate.com": ["image-video-ai"],
  "runware.ai": ["image-video-ai"],
  "minimax.io": ["foundational-llms", "voice-ai-models-infrastructure"],
  "inworld.ai": ["model-serving-inference"],
  "krisp.ai": ["ai-meeting-notetakers"],
  "canva.com": ["image-video-ai"],
  "veed.io": ["image-video-ai"],
  "descript.com": ["content-creation"],
  "atlassian.com": ["devops", "ai-support-bots"],
  "hubspot.com": ["email-marketing", "ai-support-bots"],
  "salesforce.com": ["ai-support-bots", "email-marketing"],
  "zoho.com": ["ai-support-bots", "email-marketing"],
  "freshworks.com": ["crm"],
  "sendgrid.com": ["email-marketing"],
  "zoom.com": ["ai-meeting-notetakers"],
  "notion.com": ["ai-meeting-notetakers"],
  "rippling.com": ["endpoint-security", "identity-providers"],
  "jumpcloud.com": ["endpoint-security", "password-managers"],
  "shopify.com": ["ecommerce"],
  "wandb.ai": ["model-serving-inference"],
  "nebius.com": ["model-serving-inference"],
  "modal.com": ["model-serving-inference"],
  "crowdstrike.com": ["compliance"],
};

/** A tool with its main category and the others it belongs to. */
export type Placed = { category: string | null; also?: string[] | null };

/** Every category a tool belongs to, main one first. */
export const categoriesOf = (tool: Placed) => (tool.category ? [...new Set([tool.category, ...(tool.also ?? [])])] : []) as StackCategory[];
export const inCategory = (tool: Placed, category: string) => (categoriesOf(tool) as string[]).includes(category);

/** The one job all of these tools do, or null: the first tool's main category if they share it, else another of its categories. */
export const sharedCategory = (tools: Placed[]) => (tools.length ? categoriesOf(tools[0]).find((category) => tools.every((tool) => inCategory(tool, category))) ?? null : null);

/**
 * What a reader could pick in place of a tool, most used first. Tools with the same main category lead;
 * up to a third of the places go to those that share only another category, so neither kind crowds the other out.
 */
export function alternativesTo<T extends Placed & { id: number; companies: number }>(tool: Placed & { id: number }, catalog: T[], limit: number): T[] {
  const others = catalog.filter((other) => other.id !== tool.id).sort((a, b) => b.companies - a.companies);
  const near = others.filter((other) => other.category !== null && other.category === tool.category);
  const far = others.filter((other) => other.category !== tool.category && sharedCategory([tool, other]) !== null);
  const kept = near.slice(0, limit - Math.min(far.length, Math.floor(limit / 3)));
  return [...kept, ...far.slice(0, limit - kept.length)];
}
