import type { Group } from "../../../lib/stack/finder";
import { PEERS } from "../../../lib/stack/peers";
import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { getCompanies, resolveAddress, type SearchHit } from "../../../lib/stack/queries";
import { matchTool, namesCategory, squash } from "../../../lib/stack/search-intent";
import { getToolsByToken, smartSearch, type Tool } from "../../../lib/stack/tool-queries";
import { getCatalog, getCohorts } from "../cached";
import { companyToken, hostOf, idFromToken, vendorToken } from "../links";

// Agents name things in words ("postgres", "Lovable", "stripe.com"). These turn a name
// into one record, or fail with the names that come closest so the agent can ask again.

/** A mistake the caller can fix; its message is shown to them. Anything else is reported as a fault of ours. */
export class AskError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}
const noHrefs = { versus: () => "", companies: () => "", find: () => "" };
const near = (hits: SearchHit[], token: (hit: SearchHit) => string) => {
  const names = hits.slice(0, 5).map((hit) => `${hit.name} (${token(hit)})`);
  return names.length ? ` Did you mean: ${names.join(", ")}?` : " Try the search first.";
};

export async function resolveTool(text: string): Promise<Tool> {
  const typed = text.trim();
  const [bySlug] = await getToolsByToken([typed.toLowerCase()], () => null);
  if (bySlug) return bySlug;
  const known = matchTool(typed, await getCatalog());
  if (known?.exact) return { ...known.tool, category: known.tool.category as Tool["category"], also: known.tool.also as Tool["also"] };
  // An id-based address, for a tool with no slug yet. "gpt-4" also ends in a number, so the name has to agree.
  const [byId] = await getToolsByToken([typed], idFromToken);
  if (byId && vendorToken({ ...byId, slug: null }) === typed) return byId;
  const hits = (await smartSearch(typed, "vendor", await getCatalog(), noHrefs)).filter((hit): hit is SearchHit => hit.type === "vendor");
  const same = hits.filter((hit) => squash(hit.name) === squash(typed) || (hit.domain !== null && hostOf(hit.domain) === hostOf(typed)));
  const [found] = same.length ? await getToolsByToken([vendorToken(same[0])], idFromToken) : [];
  if (found) return found;
  throw new AskError(`No tool called "${typed}" is on record.${near(hits, vendorToken)}`, 404);
}
/** Several tools, each once. */
export async function resolveTools(names: string[]) {
  const tools = await Promise.all(names.map(resolveTool));
  return [...new Map(tools.map((tool) => [tool.id, tool])).values()];
}

export async function resolveCompanyId(text: string): Promise<number> {
  const typed = text.trim();
  const bySlug = await resolveAddress("company", typed.toLowerCase(), () => null);
  if (bySlug) return bySlug.id;
  const id = idFromToken(typed);
  if (id !== null) {
    const [company] = await getCompanies([id]);
    if (company && companyToken(company) === typed) return id;
  }
  const hits = (await smartSearch(typed, "company", await getCatalog(), noHrefs)).filter((hit): hit is SearchHit => hit.type === "company");
  const named = hits.filter((hit) => squash(hit.name) === squash(typed)), hosted = hits.filter((hit) => hit.domain !== null && typed.includes(".") && hostOf(hit.domain) === hostOf(typed));
  const same = hosted.length ? hosted : named;
  if (same.length === 1) return same[0].id;
  if (same.length > 1) throw new AskError(`${same.length} companies are called "${typed}". Ask for one by its id: ${same.slice(0, 5).map((hit) => `${hit.name}, ${hostOf(hit.domain) ?? "no website"} (${hit.slug ?? companyToken(hit)})`).join("; ")}.`);
  throw new AskError(`No company called "${typed}" is on record.${near(hits, (hit) => hit.slug ?? companyToken(hit))}`, 404);
}

export function resolveCategory(text: string) {
  const typed = squash(text);
  const found = STACK_CATEGORIES.find((category) => category.id === text.trim()) ?? STACK_CATEGORIES.find((category) => squash(category.id) === typed || squash(category.label) === typed);
  if (found) return found;
  const close = STACK_CATEGORIES.filter((category) => namesCategory(category, text));
  if (close.length === 1) return close[0];
  throw new AskError(close.length && close.length < 8 ? `"${text}" could be: ${close.map((category) => `${category.id} (${category.label})`).join(", ")}. Ask for one of them.` : `No category "${text}". Use one of: ${STACK_CATEGORIES.map((category) => category.id).join(", ")}.`, close.length ? 400 : 404);
}

/** Every group an answer can be narrowed to: what a company does, and the lists it is on. */
export async function listGroups() {
  const peers = PEERS.filter((item) => item.id !== "everyone").map((item) => ({ id: item.id, label: item.label, group: item.group }));
  const others = (await getCohorts()).filter((cohort) => cohort.id !== "all" && cohort.kind !== "tool")
    .map((cohort) => ({ id: cohort.id.replace(/^sector:/, ""), label: cohort.label, group: { sector: cohort.kind === "sector" ? cohort.id : "", list: cohort.kind === "list" ? cohort.id : "", from: null, to: null } satisfies Group }));
  // "ai" and "yc" are in both; the shorter list comes first.
  const same = (a: Group, b: Group) => a.sector === b.sector && a.list === b.list && a.from === b.from && a.to === b.to;
  return [...peers, ...others.filter((other) => !peers.some((item) => item.id === other.id || same(item.group, other.group)))];
}

export type GroupArgs = { group?: string; founded_from?: number; founded_to?: number };
export async function resolveGroup({ group: id, founded_from, founded_to }: GroupArgs): Promise<Group> {
  let group: Group = { sector: "", list: "", from: null, to: null };
  if (id && id !== "everyone") {
    const groups = await listGroups(), found = groups.find((item) => item.id === id.trim().toLowerCase()) ?? groups.find((item) => squash(item.label) === squash(id));
    if (!found) throw new AskError(`No group "${id}". Use one of: ${groups.map((item) => item.id).join(", ")}.`, 404);
    group = found.group;
  }
  const from = founded_from ?? group.from, to = founded_to ?? group.to;
  if (from !== null && to !== null && from > to) throw new AskError("founded_from is after founded_to.");
  return { ...group, from, to };
}

