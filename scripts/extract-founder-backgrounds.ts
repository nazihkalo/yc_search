import { pathToFileURL } from "node:url";

import pLimit from "p-limit";

import { closeDb, execute, initializeDatabase, query, withTransaction } from "../lib/db";
import {
  FOUNDER_EXTRACTION_JSON_SCHEMA,
  buildExtractionMessages,
  estimateCostDollars,
  extractionInputHash,
  getFounderExtractionModel,
  hasExtractableText,
  sanitizeExtraction,
  toBackgroundJson,
  type FounderExtractionInput,
} from "../lib/founder-background";
import { getOpenAiClient } from "../lib/openai";

/**
 * Extract structured work history, education and a short summary for founders from YC's
 * own text (founder bio + company launch posts) with an OpenAI model (default gpt-6-luna).
 *
 *   tsx scripts/extract-founder-backgrounds.ts --limit=20 [--company-id=123] [--founder-id=9]
 *                                             [--max-dollars=1] [--concurrency=4] [--dry-run]
 *
 * Incremental: a founder is skipped when the exact prompt input was already extracted with
 * the same model (founders.background_input_hash). Every call is logged with token usage and
 * cost in founder_extraction_runs. Stops starting new calls once --max-dollars is reached.
 */

function arg(name: string) {
  return process.argv.find((value) => value.startsWith(`--${name}=`))?.split("=")[1] ?? null;
}

function numberArg(name: string, fallback: number) {
  const parsed = Number(arg(name));
  return arg(name) !== null && Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

type FounderRow = {
  id: number;
  company_id: number;
  full_name: string;
  title: string | null;
  bio: string | null;
  company_name: string;
  background_input_hash: string | null;
};

type LaunchRow = { id: number; company_id: number; title: string; tagline: string | null; body: string | null };

export type FounderExtractionSummary = {
  model: string;
  candidates: number;
  skippedUnchanged: number;
  skippedNoText: number;
  extracted: number;
  failed: number;
  experiencesWritten: number;
  inputTokens: number;
  outputTokens: number;
  costDollars: number;
  stoppedAtBudget: boolean;
  dryRun: boolean;
};

export async function extractFounderBackgrounds(options: {
  limit: number;
  companyId?: number | null;
  founderId?: number | null;
  maxDollars?: number;
  concurrency?: number;
  dryRun?: boolean;
}): Promise<FounderExtractionSummary> {
  await initializeDatabase();
  const model = getFounderExtractionModel();
  const where: string[] = ["(COALESCE(f.bio, '') <> '' OR EXISTS (SELECT 1 FROM company_launches l WHERE l.company_id = f.company_id))"];
  const params: Record<string, string | number> = { limit: options.limit };
  if (options.founderId) {
    where.push("f.id = @founder_id");
    params.founder_id = options.founderId;
  }
  if (options.companyId) {
    where.push("f.company_id = @company_id");
    params.company_id = options.companyId;
  }
  // Least-recently extracted first; founders never extracted lead.
  const founders = await query<FounderRow>(
    `
      SELECT f.id, f.company_id, f.full_name, f.title, f.bio, c.name AS company_name, f.background_input_hash
      FROM founders f JOIN companies c ON c.id = f.company_id
      WHERE ${where.join(" AND ")}
      ORDER BY (f.background_source = 'yc_profile') NULLS FIRST, f.background_fetched_at ASC NULLS FIRST, c.top_company DESC, f.id DESC
      LIMIT @limit
    `,
    params,
  );

  const companyIds = [...new Set(founders.map((row) => Number(row.company_id)))];
  const launches = companyIds.length
    ? await query<LaunchRow>(
        `SELECT id, company_id, title, tagline, body FROM company_launches
         WHERE company_id = ANY(@ids::int[]) ORDER BY vote_count DESC NULLS LAST, published_at DESC NULLS LAST`,
        { ids: `{${companyIds.join(",")}}` },
      )
    : [];
  const launchesByCompany = new Map<number, LaunchRow[]>();
  for (const launch of launches) {
    const list = launchesByCompany.get(Number(launch.company_id)) ?? [];
    list.push(launch);
    launchesByCompany.set(Number(launch.company_id), list);
  }

  const summary: FounderExtractionSummary = {
    model,
    candidates: founders.length,
    skippedUnchanged: 0,
    skippedNoText: 0,
    extracted: 0,
    failed: 0,
    experiencesWritten: 0,
    inputTokens: 0,
    outputTokens: 0,
    costDollars: 0,
    stoppedAtBudget: false,
    dryRun: Boolean(options.dryRun),
  };
  const maxDollars = options.maxDollars ?? 1;
  const openai = options.dryRun ? null : getOpenAiClient();
  const limit = pLimit(Math.max(1, options.concurrency ?? 4));

  await Promise.all(
    founders.map((founder) =>
      limit(async () => {
        const input: FounderExtractionInput = {
          fullName: founder.full_name,
          title: founder.title,
          companyName: founder.company_name,
          bio: founder.bio,
          launches: (launchesByCompany.get(Number(founder.company_id)) ?? []).map((launch) => ({
            id: Number(launch.id),
            title: launch.title,
            tagline: launch.tagline,
            body: launch.body,
          })),
        };
        if (!hasExtractableText(input)) {
          summary.skippedNoText += 1;
          return;
        }
        const inputHash = extractionInputHash(model, input);
        if (inputHash === founder.background_input_hash) {
          summary.skippedUnchanged += 1;
          return;
        }
        if (summary.costDollars >= maxDollars) {
          summary.stoppedAtBudget = true;
          return;
        }
        if (!openai) {
          summary.extracted += 1;
          return;
        }

        const { system, user } = buildExtractionMessages(input);
        try {
          const completion = await openai.chat.completions.create({
            model,
            response_format: {
              type: "json_schema",
              json_schema: { name: "founder_background", strict: true, schema: FOUNDER_EXTRACTION_JSON_SCHEMA as unknown as Record<string, unknown> },
            },
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
          });
          const usage = {
            input: completion.usage?.prompt_tokens ?? 0,
            cachedInput: completion.usage?.prompt_tokens_details?.cached_tokens ?? 0,
            output: completion.usage?.completion_tokens ?? 0,
          };
          const cost = estimateCostDollars(model, usage) ?? 0;
          summary.inputTokens += usage.input;
          summary.outputTokens += usage.output;
          summary.costDollars += cost;

          const content = completion.choices[0]?.message?.content ?? "";
          const extraction = sanitizeExtraction(JSON.parse(content), input);

          await withTransaction(async (client) => {
            await execute(
              `INSERT INTO founder_extraction_runs (founder_id, model, input_hash, input_tokens, cached_input_tokens, output_tokens, cost_dollars, response)
               VALUES (@founder_id, @model, @input_hash, @input_tokens, @cached, @output_tokens, @cost, @response::jsonb)`,
              {
                founder_id: founder.id,
                model,
                input_hash: inputHash,
                input_tokens: usage.input,
                cached: usage.cachedInput,
                output_tokens: usage.output,
                cost,
                response: content,
              },
              client,
            );
            await execute("DELETE FROM founder_experiences WHERE founder_id = @id", { id: founder.id }, client);
            for (const [position, entry] of extraction.experiences.entries()) {
              await execute(
                `INSERT INTO founder_experiences (founder_id, kind, organization, role, field, start_year, end_year, is_current,
                   evidence_source, evidence_quote, model, position)
                 VALUES (@founder_id, @kind, @organization, @role, @field, @start_year, @end_year, @is_current,
                   @evidence_source, @evidence_quote, @model, @position)`,
                { founder_id: founder.id, ...entry, model, position },
                client,
              );
            }
            await execute(
              `UPDATE founders SET
                 background = @background::jsonb,
                 background_fetched_at = NOW(),
                 background_source = 'yc_profile',
                 background_model = @model,
                 background_input_hash = @input_hash,
                 current_position = @current_position
               WHERE id = @id`,
              {
                id: founder.id,
                background: JSON.stringify(toBackgroundJson(extraction, founder.company_name)),
                model,
                input_hash: inputHash,
                current_position: extraction.current_position,
              },
              client,
            );
            await execute("UPDATE companies SET needs_embed = 1 WHERE id = @id", { id: founder.company_id }, client);
          });
          summary.extracted += 1;
          summary.experiencesWritten += extraction.experiences.length;
        } catch (error) {
          summary.failed += 1;
          const message = error instanceof Error ? error.message : String(error);
          console.warn(`Extraction failed for founder ${founder.id} (${founder.full_name}): ${message}`);
          await execute(
            `INSERT INTO founder_extraction_runs (founder_id, model, input_hash, error) VALUES (@founder_id, @model, @input_hash, @error)`,
            { founder_id: founder.id, model, input_hash: inputHash, error: message.slice(0, 1000) },
          );
        }
      }),
    ),
  );

  summary.costDollars = Number(summary.costDollars.toFixed(6));
  return summary;
}

async function main() {
  const summary = await extractFounderBackgrounds({
    limit: numberArg("limit", 50),
    companyId: numberArg("company-id", 0) || null,
    founderId: numberArg("founder-id", 0) || null,
    maxDollars: numberArg("max-dollars", 1),
    concurrency: numberArg("concurrency", 4),
    dryRun: process.argv.includes("--dry-run"),
  });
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
