import { pathToFileURL } from "node:url";

import { BadRequestError } from "openai";
import pLimit from "p-limit";

import { closeDb, execute, initializeDatabase, query, queryOne } from "../lib/db";
import { sha256 } from "../lib/hash";
import { EMBEDDING_MODEL, getOpenAiClient } from "../lib/openai";
import { WEBSITE_SNAPSHOT_SOURCE, YC_PROFILE_SNAPSHOT_SOURCE } from "../lib/snapshot-source";
import { toVectorLiteral } from "../lib/vector-utils";

type EmbedCandidate = {
  id: number;
  name: string;
  one_liner: string | null;
  long_description: string | null;
  search_text: string;
  list_context: string | null;
  tags: string;
  industries: string;
  regions: string;
  stage: string | null;
  batch: string | null;
  status: string | null;
  all_locations: string | null;
  source_kind: string;
  source_list_name: string | null;
  source_year: number | null;
  founded_year: number | null;
  funding: string | null;
  website_content_markdown: string | null;
  yc_profile_content_markdown: string | null;
};

type FounderContextRow = {
  company_id: number;
  full_name: string;
  title: string | null;
  bio: string | null;
  background: unknown;
  github_username: string | null;
  github_bio: string | null;
  top_languages: unknown;
  mention_titles: string[] | null;
};

type VendorContextRow = {
  company_id: number;
  canonical_name: string;
  category: string;
  relationship_type: string;
  evidence_snippet: string | null;
};

function formatFounderContext(rows: FounderContextRow[]): string {
  if (rows.length === 0) return "";
  const blocks = rows.map((row) => {
    const lines: string[] = [];
    lines.push(`Founder: ${row.full_name}${row.title ? ` — ${row.title}` : ""}`);
    if (row.bio) lines.push(`Bio: ${row.bio.slice(0, 800)}`);
    if (row.background && typeof row.background === "object") {
      const bg = row.background as Record<string, unknown>;
      if (typeof bg.summary === "string" && bg.summary) {
        lines.push(`Background: ${bg.summary.slice(0, 600)}`);
      }
      if (Array.isArray(bg.previous_companies)) {
        const prev = bg.previous_companies
          .map((entry) => {
            if (!entry || typeof entry !== "object") return null;
            const e = entry as Record<string, unknown>;
            const name = typeof e.name === "string" ? e.name : null;
            const role = typeof e.role === "string" ? e.role : null;
            return name ? (role ? `${name} (${role})` : name) : null;
          })
          .filter((value): value is string => Boolean(value));
        if (prev.length) lines.push(`Previous: ${prev.slice(0, 8).join(", ")}`);
      }
      if (Array.isArray(bg.education)) {
        const edu = bg.education
          .map((entry) => {
            if (!entry || typeof entry !== "object") return null;
            const e = entry as Record<string, unknown>;
            return typeof e.school === "string" ? e.school : null;
          })
          .filter((value): value is string => Boolean(value));
        if (edu.length) lines.push(`Education: ${edu.slice(0, 4).join(", ")}`);
      }
    }
    if (row.github_username) lines.push(`GitHub: @${row.github_username}`);
    if (row.github_bio) lines.push(`GitHub bio: ${row.github_bio.slice(0, 400)}`);
    const languages = Array.isArray(row.top_languages)
      ? (row.top_languages as Array<{ language?: string }>)
          .map((entry) => entry?.language)
          .filter((value): value is string => Boolean(value))
      : [];
    if (languages.length) lines.push(`Top languages: ${languages.join(", ")}`);
    if (row.mention_titles?.length) {
      lines.push(`Mentions: ${row.mention_titles.filter(Boolean).slice(0, 6).join(" | ")}`);
    }
    return lines.join("\n");
  });
  return blocks.join("\n\n");
}

function formatVendorContext(rows: VendorContextRow[]): string {
  if (rows.length === 0) return "";
  return rows
    .slice(0, 40)
    .map((row) => {
      const parts = [
        row.canonical_name,
        row.category,
        row.relationship_type.replace(/_/g, " "),
        row.evidence_snippet ? row.evidence_snippet.slice(0, 240) : "",
      ].filter(Boolean);
      return parts.join(" | ");
    })
    .join("\n");
}

function parseLimitArg(defaultLimit = 500): number {
  const argument = process.argv.find((value) => value.startsWith("--limit="));
  if (!argument) {
    return defaultLimit;
  }
  const parsed = Number(argument.split("=")[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultLimit;
}

function parseJsonArray(value: string): string[] {
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function buildEmbeddingText(candidate: EmbedCandidate, founderContext: string, vendorContext: string): string {
  const tags = parseJsonArray(candidate.tags).join(", ");
  const industries = parseJsonArray(candidate.industries).join(", ");
  const regions = parseJsonArray(candidate.regions).join(", ");
  const websiteContent = (candidate.website_content_markdown ?? "").slice(0, 8_000);
  const ycProfileContent = (candidate.yc_profile_content_markdown ?? "").slice(0, 8_000);

  const joined = [
    `Company: ${candidate.name}`,
    `One liner: ${candidate.one_liner ?? ""}`,
    `Description: ${(candidate.long_description ?? "").slice(0, 4_000)}`,
    `Search text: ${candidate.search_text.slice(0, 2_000)}`,
    `Tags: ${tags}`,
    `Industries: ${industries}`,
    `Regions: ${regions}`,
    `Source: ${candidate.source_list_name ?? candidate.source_kind} ${candidate.source_year ?? ""}`,
    `Selected company lists: ${(candidate.list_context ?? "").slice(0, 4000)}`,
    `Batch: ${candidate.batch ?? ""}`,
    `Stage: ${candidate.stage ?? ""}`,
    `Status: ${candidate.status ?? ""}`,
    `Founded year: ${candidate.founded_year ?? ""}`,
    `Funding: ${candidate.funding ?? ""}`,
    `Location: ${candidate.all_locations ?? ""}`,
    `Website content: ${websiteContent}`,
    `YC profile content: ${ycProfileContent}`,
    `Vendors and subprocessors:\n${vendorContext.slice(0, 6_000)}`,
    `Founders:\n${founderContext.slice(0, 6_000)}`,
  ].join("\n");

  // Fits text-embedding-3-small's 8192-token window for English (~4 chars/token). Denser
  // text, such as non-Latin scripts, can still be over it: embedWithinTokenLimit handles that.
  return joined.length > 28_000 ? joined.slice(0, 28_000) : joined;
}

function isTooLongError(error: unknown): boolean {
  return error instanceof BadRequestError && /maximum context length/i.test(error.message);
}

/** Embeds the text, cutting a quarter off the end each time the API says it has too many tokens. */
export async function embedWithinTokenLimit(input: string, embed: (input: string) => Promise<number[]>): Promise<number[]> {
  let text = input;
  for (;;) {
    try {
      return await embed(text);
    } catch (error) {
      // A token is at least one UTF-8 byte, so text this short cannot really be over the limit.
      if (!isTooLongError(error) || text.length <= 1_000) throw error;
      // Do not leave half of a surrogate pair at the cut.
      text = text.slice(0, Math.floor(text.length * 0.75)).replace(/[\uD800-\uDBFF]$/, "");
    }
  }
}

export type EmbedSummary = {
  requested: number;
  embeddedCount: number;
  skippedCount: number;
  failedCount: number;
};

export type EmbedOptions = {
  limit?: number;
  /**
   * Leave out companies whose website has never been scraped but is queued for it, so a
   * company is embedded once with its site content instead of once before and once after.
   */
  awaitScrape?: boolean;
  shouldStop?: () => boolean;
  embed?: (input: string) => Promise<number[]>;
};

export async function embedCompanies(options?: EmbedOptions): Promise<EmbedSummary> {
  await initializeDatabase();
  const embed = options?.embed ?? (async (input: string) => {
    const response = await getOpenAiClient().embeddings.create({ model: EMBEDDING_MODEL, input }, { maxRetries: 6 });
    return response.data[0]?.embedding ?? [];
  });

  const batchLimit = options?.limit ?? parseLimitArg();
  const candidates = await query<EmbedCandidate>(`
      SELECT
        c.id,
        c.name,
        c.one_liner,
        c.long_description,
        c.search_text,
        (SELECT STRING_AGG(CONCAT_WS(' ',ls.title,ls.list_year::text,ls.region,'rank',lm.rank::text),' | ' ORDER BY ls.url)
         FROM company_list_memberships lm JOIN company_list_sources ls ON ls.url=lm.source_url
         WHERE lm.company_id=c.id) AS list_context,
        c.tags,
        c.industries,
        c.regions,
        c.stage,
        c.batch,
        c.status,
        c.all_locations,
        c.source_kind,
        c.source_list_name,
        c.source_year,
        c.founded_year,
        c.funding,
        s_website.content_markdown AS website_content_markdown,
        s_yc_profile.content_markdown AS yc_profile_content_markdown
      FROM companies c
      LEFT JOIN website_snapshots s_website
        ON s_website.company_id = c.id AND s_website.source = @website_source
      LEFT JOIN website_snapshots s_yc_profile
        ON s_yc_profile.company_id = c.id AND s_yc_profile.source = @yc_profile_source
      WHERE c.needs_embed = 1
        AND (NOT @await_scrape OR NOT (
          c.needs_website_scrape = 1 AND COALESCE(TRIM(c.website), '') != '' AND s_website.company_id IS NULL
        ))
      ORDER BY c.id ASC
      LIMIT @limit
    `, {
    limit: batchLimit,
    await_scrape: options?.awaitScrape ?? false,
    website_source: WEBSITE_SNAPSHOT_SOURCE,
    yc_profile_source: YC_PROFILE_SNAPSHOT_SOURCE,
  });

  if (candidates.length === 0) {
    console.log("No companies need embeddings.");
    return {
      requested: 0,
      embeddedCount: 0,
      skippedCount: 0,
      failedCount: 0,
    };
  }

  const companyIds = candidates.map((candidate) => candidate.id);
  let founderRows: FounderContextRow[] = [];
  let vendorRows: VendorContextRow[] = [];
  if (companyIds.length > 0) {
    [founderRows, vendorRows] = await Promise.all([
      query<FounderContextRow>(`
      SELECT
        f.company_id,
        f.full_name,
        f.title,
        f.bio,
        f.background,
        fg.github_username,
        fg.bio AS github_bio,
        fg.top_languages,
        ARRAY(
          SELECT fm.title
          FROM founder_mentions fm
          WHERE fm.founder_id = f.id AND fm.title IS NOT NULL
          ORDER BY fm.discovered_at DESC
          LIMIT 6
        ) AS mention_titles
      FROM founders f
      LEFT JOIN founder_github fg ON fg.founder_id = f.id
      WHERE f.company_id = ANY(@company_ids::int[])
      ORDER BY f.company_id ASC, f.id ASC
      `, { company_ids: `{${companyIds.join(",")}}` }),
      query<VendorContextRow>(`
      SELECT
        cv.company_id,
        v.canonical_name,
        cv.category,
        cv.relationship_type,
        cv.evidence_snippet
      FROM company_vendors cv
      INNER JOIN vendors v ON v.id = cv.vendor_id
      WHERE cv.company_id = ANY(@company_ids::int[])
      ORDER BY cv.company_id ASC, cv.confidence DESC, v.canonical_name ASC
      `, { company_ids: `{${companyIds.join(",")}}` }),
    ]);
  }

  const foundersByCompany = new Map<number, FounderContextRow[]>();
  for (const row of founderRows) {
    const existing = foundersByCompany.get(row.company_id);
    if (existing) {
      existing.push(row);
    } else {
      foundersByCompany.set(row.company_id, [row]);
    }
  }

  const vendorsByCompany = new Map<number, VendorContextRow[]>();
  for (const row of vendorRows) {
    const existing = vendorsByCompany.get(row.company_id);
    if (existing) {
      existing.push(row);
    } else {
      vendorsByCompany.set(row.company_id, [row]);
    }
  }

  const limit = pLimit(10);
  let embeddedCount = 0;
  let skippedCount = 0;
  const failures: { id: number; error: unknown }[] = [];

  await Promise.all(
    candidates.map((candidate: EmbedCandidate) =>
      limit(async () => {
        if (options?.shouldStop?.()) return;
        const founderContext = formatFounderContext(foundersByCompany.get(candidate.id) ?? []);
        const vendorContext = formatVendorContext(vendorsByCompany.get(candidate.id) ?? []);
        const embeddingText = buildEmbeddingText(candidate, founderContext, vendorContext);
        const sourceHash = sha256(embeddingText);
        const existing = await queryOne<{ source_hash: string }>(
          "SELECT source_hash FROM company_embeddings WHERE company_id = @id",
          { id: candidate.id },
        );

        if (existing && existing.source_hash === sourceHash) {
          await execute(`
            UPDATE companies
            SET needs_embed = 0, updated_at = NOW()
            WHERE id = @id
          `, { id: candidate.id });
          skippedCount += 1;
          return;
        }

        let vector: number[];
        try {
          vector = await embedWithinTokenLimit(embeddingText, embed);
        } catch (error) {
          // One company's failure must not end the batch.
          failures.push({ id: candidate.id, error });
          console.error(JSON.stringify({
            event: "embed_failed",
            companyId: candidate.id,
            error: error instanceof Error ? error.message : String(error),
          }));
          return;
        }

        await execute(`
          INSERT INTO company_embeddings (
            company_id,
            model,
            dimensions,
            vector,
            source_hash,
            embedded_at,
            updated_at
          ) VALUES (
            @company_id,
            @model,
            @dimensions,
            @vector,
            @source_hash,
            NOW(),
            NOW()
          )
          ON CONFLICT(company_id) DO UPDATE SET
            model = EXCLUDED.model,
            dimensions = EXCLUDED.dimensions,
            vector = EXCLUDED.vector,
            source_hash = EXCLUDED.source_hash,
            embedded_at = NOW(),
            updated_at = NOW()
        `, {
          company_id: candidate.id,
          model: EMBEDDING_MODEL,
          dimensions: vector.length,
          vector: toVectorLiteral(vector),
          source_hash: sourceHash,
        });
        await execute(`
          UPDATE companies
          SET needs_embed = 0, updated_at = NOW()
          WHERE id = @id
        `, { id: candidate.id });
        embeddedCount += 1;
      }),
    ),
  );

  if (failures.length > 0) {
    // Nothing embedded: the API is more likely down or misconfigured than every text bad.
    if (embeddedCount === 0) throw failures[0].error;
    // The API works but refuses this text, so retrying it unchanged would only hold up the
    // queue. The company is queued again when its content changes. Other errors stay queued.
    const refused = failures.filter(({ error }) => error instanceof BadRequestError).map(({ id }) => id);
    if (refused.length > 0) {
      await execute(
        "UPDATE companies SET needs_embed = 0, updated_at = NOW() WHERE id = ANY(@ids::int[])",
        { ids: `{${refused.join(",")}}` },
      );
      console.error(JSON.stringify({ event: "embed_refused", companyIds: refused }));
    }
  }

  await execute(`
    INSERT INTO sync_state (key, value, updated_at)
    VALUES ('embed_last_sync_at', @value, NOW())
    ON CONFLICT(key) DO UPDATE SET
      value = EXCLUDED.value,
      updated_at = NOW()
  `, { value: new Date().toISOString() });

  if (embeddedCount > 0) {
    try {
      const { revalidateTag } = await import("next/cache");
      revalidateTag("similar-companies", { expire: 0 });
    } catch {
      // Running outside the Next runtime (e.g. cron worker). Tag invalidation is best-effort.
    }
  }

  return {
    requested: candidates.length,
    embeddedCount,
    skippedCount,
    failedCount: failures.length,
  };
}

async function main() {
  const summary = await embedCompanies();
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDb();
    });
}
