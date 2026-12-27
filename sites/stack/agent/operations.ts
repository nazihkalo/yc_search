import { z } from "zod";

import { alternativesTo, categoriesOf, inCategory } from "../../../lib/stack/also";
import { strongestPerKind } from "../../../lib/stack/company-rows";
import { EVIDENCE_LABEL, type EvidenceKind } from "../../../lib/stack/evidence-kinds";
import { groupParams } from "../../../lib/stack/finder";
import { STRENGTH_LABEL, strengthOf } from "../../../lib/stack/freshness";
import { peerParams } from "../../../lib/stack/peers";
import { headline, estimate } from "../../../lib/stack/pricing/estimate";
import { leadOf } from "../../../lib/stack/pricing/compare";
import { toDollars } from "../../../lib/stack/pricing/currency";
import { METRICS, metricById, type Metric } from "../../../lib/stack/pricing/metrics";
import type { VendorPricing } from "../../../lib/stack/pricing/queries";
import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { getCompany, getVendor, type SearchHit } from "../../../lib/stack/queries";
import { findCompanies, smartSearch, type Tool } from "../../../lib/stack/tool-queries";
import { SITE_URL } from "../brand";
import { getCatalog, getCategoryCounts, getPricing, getShortlist, getSwitches, getToolComparison } from "../cached";
import { companyHref, companyToken, findHref, hostOf, inOrder, pricingHref, vendorHref, vendorToken, versusHref } from "../links";
import { AskError, listGroups, resolveCategory, resolveCompanyId, resolveGroup, resolveTool, resolveTools } from "./resolve";

// What an agent can ask. The API (/api/v1/<name>) and the MCP server (/mcp) are both made
// from this list, so a question has the same name, inputs and answer in each. All of it is
// read-only. Answers are kept short, since an agent pays for every word it reads: one
// source for each kind of evidence, lists cut at a limit, and the page to read the rest on.

export const NOTE = "Counts are companies with public evidence, not market share. A tool that is not listed may still be used.";
const EVIDENCE_NOTE = "strong: the company itself lists or writes about the tool; good: its security page or a customer story names it; light: only the vendor's customer page names it.";
const url = (path: string) => SITE_URL + path;
const day = (date: string | Date) => new Date(date).toISOString().slice(0, 10);

const name = (what: string) => z.string().trim().min(1).max(120).describe(what);
const TOOL = "Name, id or web domain of a tool, such as \"Postgres\", \"auth0\" or \"stripe.com\"";
const GROUP = {
  group: name("Only companies in this group, such as ai, fintech, yc or young. list_options has them all.").optional(),
  founded_from: z.number().int().min(1900).max(2100).describe("Only companies founded in this year or later").optional(),
  founded_to: z.number().int().min(1900).max(2100).describe("Only companies founded in this year or earlier").optional(),
};
const limit = (usual: number, most: number) => z.number().int().min(1).max(most).default(usual).describe(`How many to return, at most ${most}`);
const offset = z.number().int().min(0).max(5000).default(0).describe("How many to skip, for the next page");
const USAGE = z.array(z.object({ metric: name("What is counted, such as events, emails, input_tokens or seats. list_options has them all."), amount: z.number().positive().max(1e15).describe("Amount a month") })).min(1).max(6);

type Operation<Shape extends z.ZodRawShape = z.ZodRawShape> = { name: string; title: string; description: string; input: z.ZodObject<Shape>; run: (args: z.output<z.ZodObject<Shape>>) => Promise<Record<string, unknown>> };
const operation = <Shape extends z.ZodRawShape>(item: Operation<Shape>) => item as unknown as Operation;

const toolRef = (tool: Pick<Tool, "id" | "name" | "slug" | "domain">) => ({ id: vendorToken(tool), name: tool.name, domain: tool.domain, page: url(vendorHref(tool)) });
const companyRef = (company: { id: number; name: string; slug: string | null; website: string | null }) => ({ id: company.slug ?? companyToken(company), name: company.name, website: hostOf(company.website), page: url(companyHref(company)) });
const sources = (evidence: { kind: EvidenceKind; url: string | null; seenAt: string }[], most = 2) => ({
  strength: STRENGTH_LABEL[strengthOf(evidence)].toLowerCase(),
  sources: strongestPerKind(evidence).slice(0, most).map((item) => ({ type: EVIDENCE_LABEL[item.kind], url: item.url, last_seen: day(item.seenAt) })),
});

const perUnit = (metric: Metric) => (metric.id === "payment_percent" ? "% of each payment" : metric.unit);
/** The parts of a published price an agent needs, without empty fields. */
function priceOf(tool: Tool, price: VendorPricing | undefined, rates: number) {
  if (!price) return { ...toolRef(tool), status: "not_checked" as const };
  const { offer } = price, brief = headline(offer, leadOf(tool.category));
  const status = { public: "published", contact: "on_request", none: "not_published", blocked: "not_readable" }[price.status];
  const plans = offer.plans.map((plan) => ({
    name: plan.name, product: plan.product ?? undefined, type: plan.kind,
    monthly: plan.monthly ?? undefined, monthly_if_paid_yearly: plan.yearly ?? undefined, per: plan.kind === "paid" ? plan.perLabel ?? (plan.per === "account" ? "whole company" : metricById(plan.per)?.noun ?? plan.per) : undefined, starting_at: plan.startingAt || undefined,
    includes: plan.included.length ? plan.included.slice(0, 8).map((item) => `${item.quantity === null ? "unlimited" : item.quantity.toLocaleString("en-US")} ${metricById(item.metric)?.noun ?? item.metric}${item.item ? ` (${item.item})` : ""}`) : undefined,
  }));
  const comparable = offer.rates.filter((rate) => rate.price !== null && metricById(rate.metric)).sort((a, b) => Number(b.main) - Number(a.main));
  return {
    ...toolRef(tool), status, currency: offer.currency, free_plan: brief.free, source: price.url, checked: day(price.checked),
    ...(rates ? { plans: plans.slice(0, 20), usage_prices: comparable.slice(0, rates).map((rate) => ({ for: rate.item ?? rate.label, product: rate.product ?? undefined, price: rate.price, unit: perUnit(metricById(rate.metric)!), above: rate.over ?? undefined })), usage_prices_total: comparable.length }
      : { cheapest_paid_plan: brief.from ? { name: brief.from.plan, monthly: brief.from.amount, billed_yearly: brief.from.yearly || undefined, per: brief.from.perLabel ?? (brief.from.per === "account" ? "whole company" : metricById(brief.from.per)?.noun ?? brief.from.per) } : undefined, usage_price: brief.use ? { price: brief.use.price, unit: perUnit(metricById(brief.use.metric)!), lowest_of_several: brief.use.from || undefined } : undefined }),
  };
}
const pricesFor = async (tools: Tool[]) => new Map((await getPricing(tools.map((tool) => tool.id))).map((item) => [item.id, item]));

export const OPERATIONS: Operation[] = [
  operation({
    name: "search", title: "Search", description: "Find companies and tools by name or web domain. Use it to get the id of a company or tool, or to check whether one is on record.",
    input: z.object({ query: name("A name or web domain"), type: z.enum(["company", "tool"]).describe("Only companies or only tools").optional() }),
    async run({ query, type }) {
      const hits = await smartSearch(query, type === "tool" ? "vendor" : type ?? null, await getCatalog(), { versus: versusHref, find: findHref, companies: () => "/compare" });
      const found = hits.filter((hit): hit is SearchHit => hit.type !== "link");
      return {
        companies: found.filter((hit) => hit.type === "company").map((hit) => ({ ...companyRef({ ...hit, website: hit.domain }), tools_on_record: hit.count })),
        tools: found.filter((hit) => hit.type === "vendor").map((hit) => ({ ...toolRef(hit), category: hit.category, companies: hit.count })),
      };
    },
  }),
  operation({
    name: "get_company", title: "Company's tech stack", description: "What tools one company uses, by category, each with how strong the evidence is and a link to the public source.",
    input: z.object({ company: name("Name, id or web domain of a company, such as \"Lovable\" or \"ramp.com\""), category: name("Only tools of this category, including those mainly known for another").optional() }),
    async run({ company: asked, category }) {
      const only = category ? resolveCategory(category).id : null, company = await getCompany(await resolveCompanyId(asked));
      if (!company) throw new AskError(`No company called "${asked}" is on record.`, 404);
      const tools = company.stack.filter((tool) => tool.category && (!only || inCategory(tool, only))), other = company.stack.filter((tool) => !tool.category);
      // Some companies list hundreds of vendors; the strongest source is enough for each then.
      const most = tools.length > 40 ? 1 : 2;
      return {
        ...companyRef(company), description: company.about.description ?? undefined, sectors: company.sectors.map((sector) => sector.label), tools_on_record: company.stack.length,
        stack: STACK_CATEGORIES.map((item) => ({ category: item.id as string, tools: tools.filter((tool) => tool.category === item.id).map((tool) => ({ id: vendorToken(tool), name: tool.name, ...sources(tool.evidence, most) })) })).filter((item) => item.tools.length),
        other_vendors: only ? undefined : other.slice(0, 60).map((tool) => tool.name), strength_note: EVIDENCE_NOTE, note: NOTE,
      };
    },
  }),
  operation({
    name: "get_tool", title: "Who uses a tool", description: "How many companies use a tool, the best-known ones with sources, tools often used alongside it, its closest alternatives and its starting price. For a longer or filtered list of companies use find_companies.",
    input: z.object({ tool: name(TOOL), limit: limit(10, 50) }),
    async run({ tool: asked, limit: most }) {
      const tool = await resolveTool(asked), [vendor, catalog, prices] = await Promise.all([getVendor(tool.id), getCatalog(), pricesFor([tool])]);
      if (!vendor) throw new AskError(`No tool called "${asked}" is on record.`, 404);
      const rivals = catalog.filter((item) => item.category === tool.category), place = rivals.findIndex((item) => item.id === tool.id);
      return {
        ...toolRef(tool), category: tool.category, also_in: categoriesOf(tool).slice(1), description: vendor.about?.description ?? undefined, companies: vendor.companies.length, rank_in_category: place < 0 ? undefined : `${place + 1} of ${rivals.length}`,
        used_by: vendor.companies.slice(0, most).map((company) => ({ ...companyRef(company), ...sources(company.evidence, 1) })),
        often_used_with: vendor.paired.slice(0, 8).map((item) => ({ id: vendorToken(item), name: item.name, category: item.category, shared_companies: item.companies })),
        alternatives: alternativesTo(tool, catalog, 6).map((item) => ({ id: vendorToken(item), name: item.name, companies: item.companies })),
        pricing: (({ status, currency, free_plan, cheapest_paid_plan, usage_price, source }: Record<string, unknown>) => ({ status, currency, free_plan, cheapest_paid_plan, usage_price, source }))(priceOf(tool, prices.get(tool.id), 0)), strength_note: EVIDENCE_NOTE, note: NOTE,
      };
    },
  }),
  operation({
    name: "find_companies", title: "Find companies by tool", description: "Companies known to use every tool given, and none of the ones to leave out, with a source for each. Can be narrowed to a group or founding years. Best-known companies first.",
    input: z.object({ uses: z.array(name(TOOL)).min(1).max(6).describe("Tools the company must use, all of them"), not_using: z.array(name(TOOL)).max(6).describe("Leave out companies known to use any of these").optional(), ...GROUP, limit: limit(20, 50), offset }),
    async run({ uses: wanted, not_using, limit: most, offset: skip, ...rest }) {
      const [uses, lacks, group] = await Promise.all([resolveTools(wanted), resolveTools(not_using ?? []), resolveGroup(rest)]);
      const clash = lacks.find((tool) => uses.some((other) => other.id === tool.id));
      if (clash) throw new AskError(`${clash.name} is in both uses and not_using.`);
      const { total, companies } = await findCompanies(uses.map((tool) => tool.id), lacks.map((tool) => tool.id), group, skip, most);
      return {
        total, next_offset: skip + companies.length < total && companies.length ? skip + companies.length : null, page: url(findHref(uses, lacks, groupParams(group))), uses: uses.map((tool) => tool.name), not_using: lacks.map((tool) => tool.name),
        companies: companies.map((company) => ({ ...companyRef(company), description: company.one_liner ?? undefined, founded: company.year ?? undefined, evidence: uses.map((tool) => ({ tool: tool.name, ...sources(company.evidence.filter((item) => item.vendorId === tool.id), 1) })) })),
        note: lacks.length ? `${NOTE} "Not using" means no public evidence was found.` : NOTE,
      };
    },
  }),
  operation({
    name: "top_tools", title: "Most used tools in a category", description: "The tools companies use for one job, most used first, with the share of companies and examples. Can be narrowed to a group or founding years, to answer \"what database do AI startups use?\"",
    input: z.object({ category: name("Category id, such as app-db, payments or observability. list_options has them all."), ...GROUP, limit: limit(10, 40) }),
    async run({ category: asked, limit: most, ...rest }) {
      const category = resolveCategory(asked), group = await resolveGroup(rest), [{ companies, tools }, catalog] = await Promise.all([getShortlist(category.id, group), getCatalog()]);
      const also = catalog.filter((tool) => tool.category !== category.id && inCategory(tool, category.id)).slice(0, 10);
      return {
        category: { id: category.id, label: category.label }, companies_with_a_known_tool: companies, tools_on_record: tools.length, page: url(`/shortlist?${new URLSearchParams([["category", category.id], ...peerParams(group)])}`),
        tools: tools.slice(0, most).map((tool) => ({ ...toolRef(tool), companies: tool.companies, share_percent: companies ? Math.round((tool.companies / companies) * 1000) / 10 : 0, with_strong_evidence: tool.strong, examples: tool.examples.slice(0, 4).map((company) => company.name) })),
        // Kept out of the ranking: their companies are known to use the tool, not to use it for this.
        also_do_this: also.length ? also.map((tool) => ({ id: vendorToken(tool), name: tool.name, main_category: tool.category })) : undefined, note: NOTE,
      };
    },
  }),
  operation({
    name: "compare_tools", title: "Compare tools", description: "Two to four tools side by side: how many companies use each, in which sectors, how many are young or established companies, who uses more than one, and starting prices.",
    input: z.object({ tools: z.array(name(TOOL)).min(2).max(4).describe("The tools to compare") }),
    async run({ tools: asked }) {
      const tools = inOrder(await resolveTools(asked));
      if (tools.length < 2) throw new AskError("Those names all lead to the same tool. Give at least two different ones.");
      const [comparison, prices] = await Promise.all([getToolComparison(tools.map((tool) => tool.id)), pricesFor(tools)]), named = new Map(tools.map((tool) => [tool.id, tool.name]));
      return {
        page: url(versusHref(tools)),
        tools: tools.map((tool) => {
          const row = comparison.profiles.find((profile) => profile.id === tool.id)!;
          return { ...priceOf(tool, prices.get(tool.id), 0), category: tool.category, pricing_status: priceOf(tool, prices.get(tool.id), 0).status, status: undefined, companies: row.companies, evidence: row.strength, founding_year_known: row.dated,
            [`founded_${comparison.youngFrom}_or_later`]: row.young, [`founded_${comparison.oldUntil}_or_earlier`]: row.old, top_sectors: row.sectors.slice(0, 5).map((sector) => ({ sector: sector.label, companies: sector.companies })), used_only_by: row.examples.slice(0, 6).map((company) => company.name) };
        }),
        used_together: comparison.pairs.map((pair) => ({ tools: [named.get(pair.a), named.get(pair.b)], companies: pair.companies, examples: pair.examples.slice(0, 5).map((company) => company.name) })), note: NOTE,
      };
    },
  }),
  operation({
    name: "get_pricing", title: "Published prices", description: "Prices from the tools' own pricing pages: plans, what they include, and usage prices converted to the same units. Give up to 5 tools for their full price lists, or a category for the starting price of each tool in it.",
    input: z.object({ tools: z.array(name(TOOL)).min(1).max(5).describe("Tools to get full prices for").optional(), category: name("Category id, for a short price line on each of its tools").optional() }),
    async run({ tools: asked, category: wanted }) {
      if (Boolean(asked) === Boolean(wanted)) throw new AskError("Give either tools or category.");
      if (asked) { const tools = await resolveTools(asked), prices = await pricesFor(tools); return { tools: tools.map((tool) => priceOf(tool, prices.get(tool.id), 60)), note: "Prices are as printed on each tool's page, in its currency, on the date checked. Confirm at the source before buying." }; }
      const category = resolveCategory(wanted!), tools = (await getCatalog()).filter((tool) => inCategory(tool, category.id)), prices = await pricesFor(tools);
      const listed = tools.filter((tool) => ["public", "contact"].includes(prices.get(tool.id)?.status ?? ""));
      return { category: category.id, page: url(pricingHref(category.id)), tools: listed.slice(0, 40).map((tool) => priceOf(tool, prices.get(tool.id), 0)), note: "Most used first. Tools with no published or quoted prices are left out." };
    },
  }),
  operation({
    name: "estimate_cost", title: "Estimate monthly cost", description: "What a given amount of use would cost a month on each tool's cheapest published plan that covers it, cheapest first. Give tools or a category, and the amounts used a month.",
    input: z.object({ usage: USAGE.describe("How much is used a month"), tools: z.array(name(TOOL)).min(1).max(10).optional(), category: name("Category id, to price every tool in it").optional(), billing: z.enum(["monthly", "yearly"]).default("monthly"), include_free_plans: z.boolean().default(true), model: name("Only this model or machine, such as claude, claude/opus-5.6 or h100").optional() }),
    async run({ usage, tools: asked, category: wanted, billing, include_free_plans, model }) {
      if (Boolean(asked) === Boolean(wanted)) throw new AskError("Give either tools or category.");
      const unknown = usage.find((item) => !metricById(item.metric));
      if (unknown) throw new AskError(`No metric "${unknown.metric}". Use one of: ${METRICS.map((metric) => metric.id).join(", ")}.`);
      const category = wanted ? resolveCategory(wanted) : null, tools: Tool[] = category ? (await getCatalog()).filter((tool) => inCategory(tool, category.id)) : await resolveTools(asked!), prices = await pricesFor(tools);
      const need = Object.fromEntries(usage.map((item) => [item.metric, item.amount]));
      const priced = tools.map((tool) => { const offer = prices.get(tool.id)?.offer; return { tool, offer, result: offer ? estimate(offer, need, { billing, free: include_free_plans, item: model?.toLowerCase() }) : null }; });
      const found = priced.flatMap(({ tool, offer, result }) => (result?.best ? [{ tool, offer: offer!, best: result.best, dollars: result.best.cost * (toDollars(offer!.currency) ?? 1) }] : [])).sort((a, b) => a.dollars - b.dollars);
      const WHY = { quote: "price on request", need: "does not price all of this", unit: "charges for something else", use: "depends on use", none: "no published price" } as const;
      return {
        usage, billing,
        estimates: found.slice(0, 25).map(({ tool, offer, best, dollars }) => ({ ...toolRef(tool), monthly_cost: Math.round(best.cost * 100) / 100, currency: offer.currency, about_usd: offer.currency === "USD" ? undefined : Math.round(dollars * 100) / 100, plan: best.plan, breakdown: best.lines.map((line) => ({ item: line.label, amount: Math.round(line.amount * 100) / 100 })), notes: best.notes.length ? best.notes : undefined, may_not_cover_everything: best.loose || undefined, source: best.url })),
        not_priced: asked ? priced.filter((item) => !item.result?.best).map(({ tool, result }) => ({ name: tool.name, why: WHY[result?.gap ?? "none"] })) : undefined,
        note: "Worked out from published prices, before discounts and tax. Costs are in the currency each page prints; other currencies are turned into dollars only to rank them. Confirm at the source before buying.",
      };
    },
  }),
  operation({
    name: "list_switches", title: "Who switched tools", description: "Companies whose published vendor list dropped one tool and added another for the same job, newest first, with both versions of the list as sources.",
    input: z.object({ tool: name("Only changes that dropped or added this tool").optional(), category: name("Only this category").optional(), limit: limit(20, 50), offset }),
    async run({ tool: asked, category: wanted, limit: most, offset: skip }) {
      const tool = asked ? await resolveTool(asked) : null, category = wanted ? resolveCategory(wanted).id as string : null;
      const rows = (await getSwitches()).filter((row) => (!category || row.category === category) && (!tool || [...row.dropped, ...row.added].some((item) => item.id === tool.id)));
      return {
        total: rows.length, next_offset: skip + most < rows.length ? skip + most : null, page: url("/switches"),
        switches: rows.slice(skip, skip + most).map((row) => ({ company: companyRef(row.company), category: row.category, dropped: row.dropped.map((item) => item.name), added: row.added.map((item) => item.name), between: [day(row.from), day(row.to)], sources: [row.fromUrl, row.toUrl] })),
        note: "The dates are when the two copies of the list were saved; the change happened between them.",
      };
    },
  }),
  operation({
    name: "list_options", title: "Categories, groups and metrics", description: "The category ids, company groups and pricing metrics that the other questions accept.",
    input: z.object({}),
    async run() {
      const [counts, groups] = await Promise.all([getCategoryCounts(), listGroups()]);
      return { categories: STACK_CATEGORIES.map((category) => ({ id: category.id, label: category.label, area: category.group, tools: counts.get(category.id) ?? 0 })), groups: groups.map(({ id, label }) => ({ id, label })), metrics: METRICS.map((metric) => ({ id: metric.id, label: metric.label, priced: perUnit(metric) })) };
    },
  }),
];
export const operationNamed = (id: string) => OPERATIONS.find((item) => item.name === id) ?? null;
