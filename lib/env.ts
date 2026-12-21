import "dotenv/config";

import { z } from "zod";

const baseEnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  SYNC_TOKEN: z.string().optional(),
  SQLITE_IMPORT_PATH: z.string().optional(),
  SYNC_SCRAPE_LIMIT: z.string().optional(),
  SYNC_EMBED_LIMIT: z.string().optional(),
  SYNC_RUN_TIMEOUT_MS: z.string().optional(),
  YC_PROFILE_FETCH_TIMEOUT_MS: z.string().optional(),
  YC_PROFILE_FETCH_RETRIES: z.string().optional(),
  SYNC_GITHUB_LIMIT: z.string().optional(),
  SYNC_FOUNDER_SITE_CRAWL_LIMIT: z.string().optional(),
  SYNC_EXA_LIMIT: z.string().optional(),
  GITHUB_TOKEN: z.string().optional(),
  EXA_API_KEY: z.string().optional(),
  NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: z.string().optional(),
  CLERK_SECRET_KEY: z.string().optional(),
  CLERK_WEBHOOK_SECRET: z.string().optional(),
});

function parseBaseEnv() {
  return baseEnvSchema.parse({
    DATABASE_URL: process.env.DATABASE_URL,
    SYNC_TOKEN: process.env.SYNC_TOKEN,
    SQLITE_IMPORT_PATH: process.env.SQLITE_IMPORT_PATH,
    SYNC_SCRAPE_LIMIT: process.env.SYNC_SCRAPE_LIMIT,
    SYNC_EMBED_LIMIT: process.env.SYNC_EMBED_LIMIT,
    SYNC_RUN_TIMEOUT_MS: process.env.SYNC_RUN_TIMEOUT_MS,
    YC_PROFILE_FETCH_TIMEOUT_MS: process.env.YC_PROFILE_FETCH_TIMEOUT_MS,
    YC_PROFILE_FETCH_RETRIES: process.env.YC_PROFILE_FETCH_RETRIES,
    SYNC_GITHUB_LIMIT: process.env.SYNC_GITHUB_LIMIT,
    SYNC_FOUNDER_SITE_CRAWL_LIMIT: process.env.SYNC_FOUNDER_SITE_CRAWL_LIMIT,
    SYNC_EXA_LIMIT: process.env.SYNC_EXA_LIMIT,
    GITHUB_TOKEN: process.env.GITHUB_TOKEN,
    EXA_API_KEY: process.env.EXA_API_KEY,
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY,
    CLERK_SECRET_KEY: process.env.CLERK_SECRET_KEY,
    CLERK_WEBHOOK_SECRET: process.env.CLERK_WEBHOOK_SECRET,
  });
}

export function getClerkWebhookSecret() {
  const value = process.env.CLERK_WEBHOOK_SECRET?.trim();
  if (!value) {
    throw new Error("CLERK_WEBHOOK_SECRET is required to receive Clerk webhooks");
  }
  return value;
}

export function getEnv() {
  return parseBaseEnv();
}

export function getCrawl4AiPythonBin() {
  const value = process.env.CRAWL4AI_PYTHON_BIN?.trim();
  return value && value.length > 0 ? value : "python3";
}

export function getCrawl4AiPageTimeoutMs() {
  const raw = process.env.CRAWL4AI_PAGE_TIMEOUT_MS;
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 35_000;
}

function parsePositiveInt(raw: string | undefined, fallback: number) {
  const parsed = raw ? Number(raw) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export function getSyncScrapeLimit() {
  return parsePositiveInt(process.env.SYNC_SCRAPE_LIMIT, 25);
}

export function getSyncEmbedLimit() {
  return parsePositiveInt(process.env.SYNC_EMBED_LIMIT, 50);
}

export function getSyncRunTimeoutMs() {
  return parsePositiveInt(process.env.SYNC_RUN_TIMEOUT_MS, 45 * 60 * 1000);
}

export function getYcProfileFetchTimeoutMs() {
  return parsePositiveInt(process.env.YC_PROFILE_FETCH_TIMEOUT_MS, 45_000);
}

export function getYcProfileFetchRetries() {
  return parsePositiveInt(process.env.YC_PROFILE_FETCH_RETRIES, 2);
}

export function getOpenAiApiKey() {
  const value = process.env.OPENAI_API_KEY;
  if (!value) {
    throw new Error("OPENAI_API_KEY is required");
  }
  return value;
}

export function shouldValidateVendorRelationships() {
  return process.env.VENDOR_LLM_VALIDATION !== "0";
}

export function getVendorValidationModel() {
  const value = process.env.VENDOR_VALIDATION_MODEL?.trim();
  return value && value.length > 0 ? value : "gpt-6-luna";
}

export function getScrapeWorkerConcurrency() {
  return parsePositiveInt(process.env.SCRAPE_WORKER_CONCURRENCY, 8);
}

export function getVendorEnrichmentConcurrency() {
  return parsePositiveInt(process.env.VENDOR_ENRICHMENT_CONCURRENCY, 3);
}

export function getVendorPreflightTimeoutMs() {
  return parsePositiveInt(process.env.VENDOR_PREFLIGHT_TIMEOUT_MS, 5_000);
}

export function getVendorDnsTimeoutMs() {
  return parsePositiveInt(process.env.VENDOR_DNS_TIMEOUT_MS, 2_500);
}

export function getVendorDiscoveryUrlLimit() {
  return parsePositiveInt(process.env.VENDOR_DISCOVERY_URL_LIMIT, 14);
}

export function getVendorBrowserFallbackLimit() {
  return parsePositiveInt(process.env.VENDOR_BROWSER_FALLBACK_LIMIT, 3);
}

export function getAppSalt() {
  const value = process.env.APP_SALT?.trim();
  if (value && value.length >= 8) return value;
  // Stable fallback so hashes are consistent within a deployment if APP_SALT
  // is unset; rotate by setting a real APP_SALT env var.
  return "yc-search-default-salt-rotate-me";
}

export function getSqliteImportPath() {
  const value = process.env.SQLITE_IMPORT_PATH?.trim();
  return value && value.length > 0 ? value : "./data/yc_search.sqlite";
}

export function getSyncGithubLimit() {
  return parsePositiveInt(process.env.SYNC_GITHUB_LIMIT, 50);
}

export function getSyncFounderSiteCrawlLimit() {
  return parsePositiveInt(process.env.SYNC_FOUNDER_SITE_CRAWL_LIMIT, 50);
}

/** Founders per nightly run for LLM background extraction; 0 (default) disables the step. */
export function getSyncFounderBackgroundLimit() {
  const parsed = Number(process.env.SYNC_FOUNDER_BACKGROUND_LIMIT ?? 0);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

/** Spend cap in USD for one nightly founder background extraction run. */
export function getSyncFounderBackgroundMaxDollars() {
  const parsed = Number(process.env.SYNC_FOUNDER_BACKGROUND_MAX_DOLLARS ?? 0.5);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0.5;
}

export function getSyncExaLimit() {
  return parsePositiveInt(process.env.SYNC_EXA_LIMIT, 20);
}

export function getGithubToken() {
  const value = process.env.GITHUB_TOKEN?.trim();
  return value && value.length > 0 ? value : null;
}

export function getExaApiKey() {
  const value = process.env.EXA_API_KEY?.trim();
  return value && value.length > 0 ? value : null;
}

export type AppEnv = ReturnType<typeof getEnv>;
