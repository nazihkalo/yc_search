import { z } from "zod";

import type { CompanyCard, CompanyFilterInput } from "./types";

// What the user had open next to the chat when they asked. It travels in the message's
// metadata, so it is saved with the thread and "this company" keeps its meaning later.
// Shared by the chat UI and the agent route: keep it free of server-only imports.

export const CONTEXT_MAX_IDS = 40;

const name = z.string().trim().min(1).max(200);
const values = z.array(z.string().max(120)).max(30).optional();
const ids = z.array(z.number().int().positive()).max(CONTEXT_MAX_IDS);

/** The Explore page's filters, by the names it shows. Choices of one kind widen, except tools and tags: those must all match. */
const exploreFiltersSchema = z.object({
  text: z.string().max(300).optional(),
  years: z.array(z.number().int().min(2000).max(2100)).max(40).optional(),
  batches: values,
  industries: values,
  subIndustries: values,
  cities: values,
  regions: values,
  /** Zero means no upper end. */
  teamSizes: z.array(z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])).max(10).optional(),
  statuses: z.array(z.enum(["Active", "Acquired", "Public", "Inactive"])).max(4).optional(),
  tools: values,
  tags: values,
  hiring: z.literal(true).optional(),
  remote: z.literal(true).optional(),
});
export type ExploreContextFilters = z.infer<typeof exploreFiltersSchema>;

const share = z.number().min(0).max(1);
const exploreSubjectSchema = z.union([
  z.object({ label: name, company: z.number().int().positive() }),
  z.object({
    label: name,
    filters: exploreFiltersSchema,
    total: z.number().int().nonnegative(),
    figures: z.object({ active: share, exited: share, hiring: share, team: z.number().int().positive().nullable() }).optional(),
    /** Only when the whole set is small enough to send. */
    ids: ids.optional(),
  }),
]);

export const chatContextSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("company"), id: z.number().int().positive(), label: name.optional() }),
  z.object({ kind: z.literal("companies"), label: name, total: z.number().int().nonnegative(), ids }),
  z.object({ kind: z.literal("founders"), label: name, total: z.number().int().nonnegative(), ids }),
  z.object({
    kind: z.literal("explore"),
    label: name,
    /** What was picked on the Explore page. Two when they are being compared. */
    subjects: z.array(exploreSubjectSchema).min(1).max(2),
    /** The answer the page gave just before, which a follow-up may refer to. */
    answered: z.object({ question: z.string().max(200), answer: z.string().max(1500) }).optional(),
  }),
  z.object({
    kind: z.literal("filters"),
    label: name,
    total: z.number().int().nonnegative().optional(),
    filters: z.object({
      query: z.string().max(300).optional(),
      tags: values,
      industries: values,
      batches: values,
      regions: values,
      stages: values,
      launchYears: values,
      isHiring: z.literal(true).optional(),
      topCompany: z.literal(true).optional(),
      nonprofit: z.literal(true).optional(),
    }),
  }),
]);

export type ChatContext = z.infer<typeof chatContextSchema>;

export function parseChatContext(metadata: unknown): ChatContext | null {
  const raw = (metadata as { context?: unknown } | null | undefined)?.context;
  if (!raw) return null;
  const parsed = chatContextSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function contextCompanyIds(context: ChatContext): number[] {
  switch (context.kind) {
    case "company": return [context.id];
    case "companies": return context.ids;
    case "explore": return context.subjects.flatMap((subject) => ("company" in subject ? [subject.company] : subject.ids ?? [])).slice(0, CONTEXT_MAX_IDS);
    default: return [];
  }
}

const SEASONS = ["Winter", "Spring", "Summer", "Fall"];

/** The same filters as the search tools take them, and in words what those tools cannot express. */
export function searchFilters(filters: ExploreContextFilters): { input: CompanyFilterInput; rest: string[] } {
  // The Explore page lists only YC companies; the index has others too.
  const input: CompanyFilterInput = { ycOnly: true };
  const rest: string[] = [];
  if (filters.text) input.query = filters.text;
  const years = [...(filters.years ?? [])].sort((a, b) => a - b);
  if (years.length > 0 && !filters.batches?.length && years.at(-1)! - years[0] === years.length - 1) {
    input.batchFrom = String(years[0]);
    input.batchTo = String(years.at(-1));
  } else if (years.length > 0 || filters.batches?.length) {
    input.batches = [...(filters.batches ?? []), ...years.flatMap((year) => SEASONS.map((season) => `${season} ${year}`))];
  }
  const industries = [...(filters.industries ?? []), ...(filters.subIndustries ?? [])];
  if (industries.length > 0) input.industries = industries;
  if (filters.cities?.length && filters.regions?.length) rest.push(`based in any of ${[...filters.cities, ...filters.regions].join(", ")}`);
  else if (filters.cities?.length) input.locations = filters.cities;
  else if (filters.regions?.length) input.regions = filters.regions;
  if (filters.remote) {
    if (input.regions) rest.push("remote friendly");
    else input.regions = ["Remote", "Partly Remote", "Fully Remote"];
  }
  const sizes = [...(filters.teamSizes ?? [])].sort((a, b) => a[0] - b[0]);
  if (sizes.length > 0) {
    input.teamSizeMin = sizes[0][0];
    const most = sizes.at(-1)![1];
    if (most > 0) input.teamSizeMax = most;
    if (sizes.some((size, index) => index > 0 && size[0] !== sizes[index - 1][1] + 1)) {
      rest.push(`team size in ${sizes.map(([least, top]) => (top > 0 ? `${least}-${top}` : `${least} or more`)).join(" or ")}`);
    }
  }
  if (filters.statuses?.length) input.statuses = filters.statuses;
  if (filters.tools?.length) input.tools = filters.tools;
  // The search takes a company with any of the tags; the page asks for all of them.
  if (filters.tags?.length) input.tags = filters.tags.slice(0, 1);
  if (filters.tags && filters.tags.length > 1) rest.push(`also tagged ${filters.tags.slice(1).join(" and ")}`);
  if (filters.hiring) input.isHiring = true;
  return { input, rest };
}

/** A company's facts in one line, enough to answer "which of these are hiring?" without a search. */
function factLine(company: CompanyCard) {
  return JSON.stringify({
    id: company.id,
    name: company.name,
    oneLiner: company.oneLiner,
    batch: company.batch,
    location: company.location,
    teamSize: company.teamSize,
    status: company.status,
    hiring: company.isHiring,
  });
}

/**
 * The note the model reads before the user's words. `companies` are the current database
 * rows for the ids in the context; without them only the ids are given.
 */
export function contextNote(context: ChatContext, companies: readonly CompanyCard[] = []): string {
  const open = "[On the user's screen, from the app, not typed by them: ";
  const close =
    ' Read "this", "these", "they" and "only the ones that..." as referring to it. If the question is plainly about something else, ignore this note.]';

  switch (context.kind) {
    case "company": {
      const known = companies.find((company) => company.id === context.id);
      return `${open}the profile of ${known?.name ?? context.label ?? "a company"} (company id ${context.id}).${known ? ` ${factLine(known)}` : ""}${close}`;
    }
    case "companies": {
      const partial = context.total > context.ids.length ? `, first ${context.ids.length} given` : "";
      const rows = companies.length > 0 ? companies.map(factLine).join("\n") : `ids ${context.ids.join(", ")}`;
      return `${open}a list titled ${JSON.stringify(context.label)} with ${context.total} companies${partial}:\n${rows}\n${close.trim()}`;
    }
    case "founders":
      return `${open}a list titled ${JSON.stringify(context.label)} with ${context.total} founders, founder ids ${context.ids.join(", ")}.${close}`;
    case "explore": {
      const percent = (part: number) => `${Math.round(part * 100)}%`;
      const lines = context.subjects.map((subject) => {
        if ("company" in subject) {
          const known = companies.find((company) => company.id === subject.company);
          return `- The company ${known?.name ?? subject.label} (company id ${subject.company}).${known ? ` ${factLine(known)}` : ""}`;
        }
        const { input, rest } = searchFilters(subject.filters);
        const { figures } = subject;
        const facts = figures
          ? ` (${percent(figures.active)} still active, ${percent(figures.exited)} acquired or public, ${percent(figures.hiring)} hiring${figures.team === null ? "" : `, median team ${figures.team}`})`
          : "";
        const rows = subject.ids?.flatMap((id) => companies.find((company) => company.id === id) ?? []) ?? [];
        return [
          `- ${JSON.stringify(subject.label)}: ${subject.total} YC companies${facts}. Filters for your tools: ${JSON.stringify(input)}.`,
          rest.length > 0 ? ` Those filters leave out: ${rest.join("; ")}. Check the rows for it.` : "",
          rows.length > 0 ? `\n${rows.map(factLine).join("\n")}` : subject.ids?.length ? ` Company ids ${subject.ids.join(", ")}.` : "",
        ].join("");
      });
      const answered = context.answered
        ? `\nThe page had just answered ${JSON.stringify(context.answered.question)} with: ${JSON.stringify(context.answered.answer)}`
        : "";
      return `${open}the Explore page, where they picked ${context.subjects.length > 1 ? "two things to compare" : "one thing"}:\n${lines.join("\n")}${answered}\nThe counts and shares are the page's own, so agree with them.${close}`;
    }
    case "filters":
      return `${open}the company browser with these filters applied: ${JSON.stringify(context.filters)}${
        context.total === undefined ? "" : `, matching ${context.total} companies`
      }. Start from the same filters when you search.${close}`;
  }
}
