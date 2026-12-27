import { unstable_cache } from "next/cache";

import type { Group } from "../../lib/stack/finder";
import * as q from "../../lib/stack/queries";
import { ANYONE } from "../../lib/stack/peers";
import { STACK_CATEGORIES } from "../../lib/stack/providers";
import { PICK_SLOTS } from "../../lib/stack/slots";
import * as p from "../../lib/stack/pricing/queries";
import * as t from "../../lib/stack/tool-queries";

// Pages that aggregate the whole graph read through here. Each result is kept for
// CACHE_SECONDS and refreshed in the background after that, so a busy database
// delays one refresh instead of every visitor and crawler. The data cache stores
// JSON, so Maps and Dates are rebuilt on the way out.
// Kept in the site, not lib/stack: the worker imports lib/stack outside Next.
const CACHE_SECONDS = 600;
const cached = <A extends unknown[], R>(key: string, load: (...args: A) => Promise<R>) =>
  unstable_cache(load, [`stack-${key}-v1`], { revalidate: CACHE_SECONDS });

export const getCohorts = cached("cohorts", q.getCohorts);
// Renamed when the rows gained their other categories, so no entry without them is read back.
export const getVendors = cached("vendors-2", (cohort: string, category: string | null = null) => q.getVendors(cohort, category));
export const getMostDocumented = cached("deepest-stacks", q.getMostDocumented);
// Dates are taken inside the loaders: an argument would become part of the cache key.
export const getGenerations = cached("generations", () => q.getGenerations());
export const getYoungDocumented = cached("young-documented", (limit: number) => q.getYoungDocumented(limit));
export const getRecentlyAdded = cached("recently-added", (limit: number) => q.getRecentlyAdded(limit));
export const countStackCompanies = cached("company-count", q.countStackCompanies);
export const getFoundingYears = cached("founding-years", q.getFoundingYears);

export const getShortlist = cached("shortlist", (category: string, group: Group) => t.getShortlist(category, group));
export const getUsualStack = cached("usual-stack-all", (group: Group) => t.getUsualStack(STACK_CATEGORIES.map((category) => category.id), group));
export const getGroupTotals = cached("group-totals", (group: Group) => t.getGroupTotals(group));
/** The best-known tools for each job, for picking by logo. */
export const boardJobs = async (perJob = 6) => {
  const stack = await getUsualStack(ANYONE);
  return PICK_SLOTS.flatMap(({ category, label }) => { const found = stack.find((slot) => slot.category === category); return found ? [{ category: category as string, label, tools: found.tools.slice(0, perJob).map(({ id, name, slug, domain }) => ({ id, name, slug, domain })) }] : []; });
};
export const getToolComparison = cached("tool-comparison", (ids: number[]) => t.getToolComparison(ids));
export const getSwitches = cached("switches", t.getSwitches);
export const getKeptRates = cached("kept-rates", () => t.getKeptRates());
export const getToolMap = cached("tool-map", () => t.getToolMap());
export const getPricing = cached("pricing", p.getPricing);
export const getPricingCounts = cached("pricing-counts", p.getPricingCounts);
/** Every categorised tool with its count: what typed names are matched against. */
export const getCatalog = () => getVendors("all");

const categoryCounts = cached("category-counts", async () => [...(await q.getCategoryCounts())]);
export const getCategoryCounts = async () => new Map(await categoryCounts());

const vendorExamples = cached("vendor-examples", async (cohort: string, category: string, perVendor: number) => [...(await q.getVendorExamples(cohort, category, perVendor))]);
export const getVendorExamples = async (cohort: string, category: string, perVendor: number) => new Map(await vendorExamples(cohort, category, perVendor));

const pairingBase = cached("pairing-base", q.getPairingBase);
export const getPairingBase = async () => { const base = await pairingBase(); return { companies: base.companies, totals: new Map(base.totals) }; };

const allReach = cached("reach", q.getAllReach);
export async function getReach(vendorIds: number[]) {
  const wanted = new Set(vendorIds);
  return new Map((await allReach()).filter((row) => wanted.has(row.id)).map(({ id, ...reach }) => [id, reach]));
}

// Renamed when the totals split categorised tools from other names, so no older entry is read back.
const coverage = cached("coverage-2", q.getCoverage);
export async function getCoverage() {
  const result = await coverage();
  return { ...result, totals: { ...result.totals, latest: result.totals.latest ? new Date(result.totals.latest) : null } };
}

// Renamed when the rows gained vendor categories, so no entry without them is read back.
const sitemapRows = cached("sitemap-rows-2", q.getSitemapRows);
export async function getSitemapRows() {
  const { companies, vendors, categories } = await sitemapRows();
  const dated = <T extends { updated: Date | string }>(rows: T[]) => rows.map((row) => ({ ...row, updated: new Date(row.updated) }));
  return { companies: dated(companies), vendors: dated(vendors), categories: dated(categories) };
}
