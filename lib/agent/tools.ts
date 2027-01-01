import { tool, type InferUITools, type UIMessage } from "ai";
import { z } from "zod";

import { getFounderProfile } from "../founder-profile";
import { getVendorAnalytics } from "../vendor-analytics";
import type { ChatContext } from "./context";
import {
  breakdownCompanies,
  getCompanyProfile,
  hydrateCompanies,
  hydrateFounders,
  matchingCompanyIds,
  searchCompanies,
  searchFounders,
} from "./retrieval";
import type {
  CompanyCard,
  CompanySetOutput,
  FollowUpsOutput,
  FounderCard,
  FounderSetOutput,
  GraphSetOutput,
  VendorBreakdownOutput,
} from "./types";

const companyFilterShape = {
  query: z
    .string()
    .optional()
    .describe("Topic in plain words, ranked by meaning and keywords, e.g. 'warehouse robotics'. Leave out when filters alone express the request."),
  industries: z.array(z.string()).optional().describe("Exact industry names from the facet list."),
  tags: z.array(z.string()).optional().describe("Exact tag names from the facet list, e.g. 'Robotics'. Any of them may match."),
  batches: z.array(z.string()).optional().describe("Exact batches, e.g. ['Summer 2024']. Only when the user names specific batches."),
  batchFrom: z
    .string()
    .optional()
    .describe("Earliest batch to include, e.g. 'Winter 2024' or '2024'. Use this for 'new', 'recent', 'since 2023'."),
  batchTo: z.string().optional().describe("Latest batch to include, e.g. 'Fall 2022' or '2022'."),
  locations: z
    .array(z.string())
    .optional()
    .describe("Cities, states or countries where the company is based, e.g. ['New York'], ['London'], ['Bay Area']. Any may match."),
  regions: z.array(z.string()).optional().describe("Exact region names from the facet list, e.g. 'Europe', 'Remote'."),
  stages: z.array(z.enum(["Early", "Growth"])).optional(),
  statuses: z.array(z.enum(["Active", "Acquired", "Public", "Inactive"])).optional(),
  isHiring: z.boolean().optional().describe("Only companies with open roles."),
  ycOnly: z.boolean().optional().describe("Leave out the companies in the index that did not go through YC. Use it when the note about the Explore page does."),
  topCompany: z.boolean().optional().describe("Only YC top companies."),
  tools: z
    .array(z.string())
    .optional()
    .describe("Tools the company itself uses, by name, e.g. ['Stripe']. A company must use all of them. Known only for companies that publish a tool or subprocessor list."),
  teamSizeMin: z.number().int().optional(),
  teamSizeMax: z.number().int().optional(),
};

const companyFilters = z.object(companyFilterShape);

function compactCompany(company: CompanyCard) {
  return {
    id: company.id,
    name: company.name,
    batch: company.batch,
    location: company.location,
    oneLiner: company.oneLiner,
    tags: company.tags.slice(0, 4),
    teamSize: company.teamSize,
    status: company.status,
    hiring: company.isHiring,
    founders: company.founders.map((founder) => founder.name),
    ...(company.score !== undefined ? { score: company.score } : {}),
  };
}

function compactFounder(founder: FounderCard) {
  return {
    id: founder.id,
    name: founder.name,
    title: founder.title,
    currentPosition: founder.currentPosition,
    ...(founder.isActive ? {} : { formerFounder: true }),
    company: { id: founder.company.id, name: founder.company.name, batch: founder.company.batch, location: founder.company.location },
    companyOneLiner: founder.company.oneLiner,
    bio: founder.bio?.slice(0, 220) ?? null,
    previousCompanies: founder.previousCompanies,
    education: founder.education,
    githubFollowers: founder.githubFollowers,
    hasLinkedin: Boolean(founder.linkedinUrl),
  };
}

// Length limits on model-written text are advice in the description, not schema rules: a schema
// rule rejects the whole tool call when the model runs a few characters over, and the user loses
// the block. Over-long text is shortened here instead.
const TITLE_MAX = 90;
const NOTE_MAX = 160;
const SUGGESTION_MAX = 110;

export function clip(text: string, max: number): string {
  const clean = text.trim().replace(/\s+/g, " ");
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  let kept = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  // Drop a bracket the cut left open, so a title does not end in "(Fall…".
  const open = kept.lastIndexOf("(");
  if (open > max * 0.6 && open > kept.lastIndexOf(")")) kept = kept.slice(0, open);
  return `${kept.replace(/[\s,;:–—-]+$/, "")}…`;
}

const blockTitle = (example?: string) =>
  z.string().describe(`Short title for the block, under 70 characters${example ? `, e.g. '${example}'` : ""}.`);

const noted = z.object({
  id: z.number().int(),
  note: z
    .string()
    .optional()
    .describe(
      "Why this one answers the question, in a few words (under 120 characters). Say something the row does not already show.",
    ),
});

export const agentTools = {
  search_companies: tool({
    description:
      "Search the company index with structured filters and/or a topic. Returns matching companies with batch, location, " +
      "team size and founders. The result is NOT shown to the user as cards; use it to find and check candidates, then " +
      "call show_companies with the ones that actually answer the question.",
    inputSchema: companyFilters.extend({
      sort: z.enum(["relevance", "newest", "oldest", "team_size", "name"]).optional(),
      limit: z.number().int().min(1).max(40).optional().describe("Default 12."),
    }),
    execute: async ({ sort, limit, ...filters }) => searchCompanies(filters, { sort, limit }),
    toModelOutput: ({ output }) => ({
      type: "json",
      value: {
        total: output.total,
        returned: output.returned,
        ranking: output.ranking,
        filters: output.filters,
        companies: output.companies.map(compactCompany),
        ...(output.relaxations ? { matchesIfYouDropOneFilter: output.relaxations } : {}),
      },
    }),
  }),

  search_founders: tool({
    description:
      "Search founders. Company filters and topic pick the companies; founderQuery matches the person (name, title, bio, " +
      "previous employers, schools). Returns founders with their company, batch and location. Not shown to the user; " +
      "follow with show_founders. companiesWithoutFounders tells you how many matched companies have no founder profiles " +
      "indexed, so say when coverage is partial.",
    inputSchema: companyFilters.extend({
      founderQuery: z.string().optional().describe("Words about the person, e.g. 'PhD', 'CTO', 'robotics'. Matches name, title, bio and background text."),
      formerEmployer: z
        .string()
        .optional()
        .describe("A previous employer, e.g. 'Google', 'Stripe', 'McKinsey'. Matches extracted work history (not the current company)."),
      school: z.string().optional().describe("A school or university, e.g. 'Stanford', 'MIT', 'IIT'. Matches extracted education."),
      includeFormerFounders: z.boolean().optional().describe("Also return people YC lists as former founders. Default false."),
      hasGithub: z.boolean().optional(),
      limit: z.number().int().min(1).max(40).optional().describe("Default 12."),
    }),
    execute: async ({ founderQuery, formerEmployer, school, includeFormerFounders, hasGithub, limit, ...filters }) =>
      searchFounders(filters, { founderQuery, formerEmployer, school, includeFormerFounders, hasGithub, limit }),
    toModelOutput: ({ output }) => ({
      type: "json",
      value: {
        totalFounders: output.totalFounders,
        returned: output.returned,
        companiesMatched: output.companiesMatched,
        companiesWithoutFounders: output.companiesWithoutFounders,
        filters: output.filters,
        founders: output.founders.map(compactFounder),
        ...(output.unprofiledCompanies
          ? {
              companiesMatchingButWithNoFounderProfiles: output.unprofiledCompanies.map(compactCompany),
              coverageNote:
                "These companies match the filters but have no founder profiles indexed. That is a gap in the data, " +
                "not evidence that such founders do not exist. Show them with show_companies and say founder " +
                "profiles are missing; never tell the user there are no such founders or companies.",
            }
          : {}),
        ...(output.relaxations ? { matchesIfYouDropOneFilter: output.relaxations } : {}),
      },
    }),
  }),

  get_founder: tool({
    description:
      "Full background for one founder by numeric founder id: YC bio, extracted work history and education (each with " +
      "the supporting quote), current role, co-founders, other YC companies and the company's YC partner. Use it to " +
      "answer questions about a specific person's background. Not shown to the user; follow with show_founders to show " +
      "their card, and link their page as [Name](/founders/ID).",
    inputSchema: z.object({ founderId: z.number().int().describe("Founder id from search_founders or get_company.") }),
    execute: async ({ founderId }) => ({ found: true as const, profile: await getFounderProfile(founderId) }),
    toModelOutput: ({ output }) => {
      const profile = output.profile;
      if (!profile) return { type: "json", value: { found: false } };
      return {
        type: "json",
        value: {
          found: true,
          id: profile.id,
          name: profile.fullName,
          title: profile.title,
          currentPosition: profile.currentPosition,
          formerFounder: !profile.isActive,
          company: { id: profile.company.id, name: profile.company.name, batch: profile.company.batch, ycPartner: profile.company.partner?.name ?? null },
          summary: profile.summary,
          bio: profile.bio?.slice(0, 1200) ?? null,
          experience: profile.experiences.map((entry) => ({
            kind: entry.kind,
            organization: entry.organization,
            role: entry.role,
            field: entry.field,
            years: [entry.startYear, entry.isCurrent ? "present" : entry.endYear].filter(Boolean).join("-") || null,
            current: entry.isCurrent,
            evidence: entry.evidenceQuote,
          })),
          notable: profile.notable,
          cofounders: profile.cofounders.map((cofounder) => ({ id: cofounder.id, name: cofounder.fullName, title: cofounder.title })),
          otherYcCompanies: profile.otherCompanies.map((other) => ({ companyId: other.companyId, name: other.name, batch: other.batch })),
          links: { linkedin: profile.linkedinUrl, x: profile.twitterUrl, github: profile.githubUrl, site: profile.personalSiteUrl },
        },
      };
    },
  }),

  get_company: tool({
    description:
      "Full profile for one company by numeric id, slug or exact name: description, founders, links, vendors and similar " +
      "companies. Shown to the user as a profile card, so do not repeat its fields in prose.",
    inputSchema: z.object({ company: z.string().describe("Numeric id, slug or exact name.") }),
    execute: async ({ company }) => getCompanyProfile(company),
    toModelOutput: ({ output }) => {
      if (!output.found) return { type: "json", value: { found: false, lookup: output.lookup } };
      return {
        type: "json",
        value: {
          found: true,
          company: {
            ...compactCompany(output.company),
            description: output.company.longDescription?.slice(0, 1500) ?? null,
            industries: output.company.industries,
            website: output.company.website,
          },
          founders: output.founders.map(compactFounder),
          vendors: output.vendors.map((vendor) => `${vendor.name} (${vendor.category})`),
          similar: output.similar.map((company) => ({ id: company.id, name: company.name, batch: company.batch, oneLiner: company.oneLiner })),
        },
      };
    },
  }),

  show_companies: tool({
    description:
      "Show the user a set of companies as the answer. Pass ids from search results, best first, each with a short note. " +
      "Rows already display logo, name, one-liner, batch, location, team size and founders. Use layout 'table' for more " +
      "than 8 companies or when the user wants to compare.",
    inputSchema: z.object({
      title: blockTitle("Robotics companies in New York since 2024"),
      layout: z.enum(["list", "table"]).optional(),
      companies: z.array(noted).min(1).describe("At most 40."),
    }),
    execute: async ({ title, layout, companies }): Promise<CompanySetOutput> => {
      const ids = companies.slice(0, 40).map((item) => item.id);
      const cards = await hydrateCompanies(ids);
      const notes = new Map(companies.map((item) => [item.id, item.note ? clip(item.note, NOTE_MAX) : undefined]));
      const found = new Set(cards.map((card) => card.id));
      return {
        title: clip(title, TITLE_MAX),
        layout: layout ?? (cards.length > 8 ? "table" : "list"),
        companies: cards.map((card) => ({ ...card, note: notes.get(card.id) })),
        missingIds: ids.filter((id) => !found.has(id)),
      };
    },
    toModelOutput: ({ output }) => ({
      type: "json",
      value: { shown: output.companies.length, missingIds: output.missingIds },
    }),
  }),

  show_founders: tool({
    description:
      "Show the user a set of founders as the answer. Pass founder ids from search_founders or get_company, best first, " +
      "each with a short note. Cards already display photo, name, title, company, batch, location and social links.",
    inputSchema: z.object({
      title: blockTitle(),
      founders: z.array(noted).min(1).describe("At most 30."),
    }),
    execute: async ({ title, founders }): Promise<FounderSetOutput> => {
      const ids = founders.slice(0, 30).map((item) => item.id);
      const cards = await hydrateFounders(ids);
      const notes = new Map(founders.map((item) => [item.id, item.note ? clip(item.note, NOTE_MAX) : undefined]));
      const found = new Set(cards.map((card) => card.id));
      return {
        title: clip(title, TITLE_MAX),
        founders: cards.map((card) => ({ ...card, note: notes.get(card.id) })),
        missingIds: ids.filter((id) => !found.has(id)),
      };
    },
    toModelOutput: ({ output }) => ({
      type: "json",
      value: { shown: output.founders.length, missingIds: output.missingIds },
    }),
  }),

  chart_breakdown: tool({
    description:
      "Count the companies matching the filters, grouped by one dimension, and show the user a chart. Use for 'how many', " +
      "'trend over time', 'which batches', 'where are they based', 'top tags'. batch and year give a time series.",
    inputSchema: companyFilters.extend({
      dimension: z.enum(["batch", "year", "industry", "tag", "location", "stage", "status"]),
      title: blockTitle("Robotics companies per year"),
      limit: z.number().int().min(3).max(40).optional(),
    }),
    execute: async ({ dimension, title, limit, ...filters }) => breakdownCompanies(filters, dimension, { title: clip(title, TITLE_MAX), limit }),
  }),

  vendor_breakdown: tool({
    description:
      "Which vendors and tools (auth, payments, infrastructure, analytics...) the matching companies use, from their " +
      "subprocessor and trust pages. Shown to the user as a ranked list.",
    inputSchema: companyFilters.extend({
      category: z.string().optional().describe("Vendor category, e.g. 'auth', 'payments', 'infrastructure', 'analytics'."),
      limit: z.number().int().min(3).max(30).optional(),
    }),
    execute: async ({ category, limit, ...filters }): Promise<VendorBreakdownOutput> => {
      const analytics = await getVendorAnalytics(
        {
          query: filters.query ?? "",
          page: 1,
          pageSize: 25,
          sort: "relevance",
          filters: {
            tags: filters.tags ?? [],
            industries: filters.industries ?? [],
            batches: filters.batches ?? [],
            years: [],
            stages: filters.stages ?? [],
            regions: filters.regions ?? [],
            sources: [],
            isHiring: filters.isHiring,
            topCompany: filters.topCompany,
          },
        },
        { topN: limit ?? 12, category: category ?? null },
      );
      return {
        title: category ? `Most used ${category} vendors` : "Most used vendors",
        category: category ?? null,
        totalCompanies: analytics.totalCompanies,
        vendors: analytics.topVendors.map((vendor) => ({
          id: vendor.id,
          name: vendor.name,
          category: vendor.category,
          domain: vendor.domain,
          companyCount: vendor.companyCount,
        })),
        categories: analytics.categories.slice(0, 10).map((entry) => ({ category: entry.category, companyCount: entry.companyCount })),
      };
    },
  }),

  show_graph: tool({
    description:
      "Open a similarity map of companies: each dot is a company, close dots do similar things. Pass explicit ids, or " +
      "filters to map everything that matches (up to 150). Use when the user asks to visualize, map or cluster a space.",
    inputSchema: companyFilters.extend({
      title: blockTitle(),
      companyIds: z.array(z.number().int()).optional().describe("At most 150."),
    }),
    execute: async ({ title, companyIds, ...filters }): Promise<GraphSetOutput> => {
      const ids = companyIds?.length ? companyIds.slice(0, 150) : (await matchingCompanyIds(filters, 150)).ids;
      const companies = await hydrateCompanies(ids);
      return { title: clip(title, TITLE_MAX), companyIds: companies.map((company) => company.id), companies };
    },
    toModelOutput: ({ output }) => ({ type: "json", value: { mapped: output.companyIds.length } }),
  }),

  suggest_followups: tool({
    description:
      "Offer the user 2-3 natural next questions as buttons. Call this once per turn, in the same step as your display tool, before you write the final text.",
    inputSchema: z.object({
      suggestions: z
        .array(z.string())
        .min(1)
        .describe("Two or three questions, each under 90 characters, written as the user would ask them."),
    }),
    execute: async ({ suggestions }): Promise<FollowUpsOutput> => ({
      suggestions: suggestions.slice(0, 3).map((item) => clip(item, SUGGESTION_MAX)),
    }),
    toModelOutput: () => ({ type: "text", value: "ok" }),
  }),
};

export type AgentTools = InferUITools<typeof agentTools>;

/** `context` is set on user messages, the rest on answers. */
export type AgentMetadata = { context?: ChatContext; createdAt?: number; model?: string; durationMs?: number };

export type AgentUIMessage = UIMessage<AgentMetadata, never, AgentTools>;
