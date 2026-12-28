import { z } from "zod";

import type { CompanyCard } from "./types";

// What the user had open next to the chat when they asked. It travels in the message's
// metadata, so it is saved with the thread and "this company" keeps its meaning later.
// Shared by the chat UI and the agent route: keep it free of server-only imports.

export const CONTEXT_MAX_IDS = 40;

const name = z.string().trim().min(1).max(200);
const values = z.array(z.string().max(120)).max(30).optional();
const ids = z.array(z.number().int().positive()).max(CONTEXT_MAX_IDS);

export const chatContextSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("company"), id: z.number().int().positive(), label: name.optional() }),
  z.object({ kind: z.literal("companies"), label: name, total: z.number().int().nonnegative(), ids }),
  z.object({ kind: z.literal("founders"), label: name, total: z.number().int().nonnegative(), ids }),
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
    case "filters":
      return `${open}the company browser with these filters applied: ${JSON.stringify(context.filters)}${
        context.total === undefined ? "" : `, matching ${context.total} companies`
      }. Start from the same filters when you search.${close}`;
  }
}
