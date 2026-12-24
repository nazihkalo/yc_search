import { SCRAPE_BUDGET_SCHEMA } from "../lib/scrape-schema";
import { COMPANY_DISCOVERY_SCHEMA } from "../lib/company-discovery/schema";
import { STACK_SCHEMA } from "../lib/stack/schema";

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT,
  former_names TEXT NOT NULL DEFAULT '[]',
  small_logo_thumb_url TEXT,
  website TEXT,
  all_locations TEXT,
  long_description TEXT,
  one_liner TEXT,
  team_size INTEGER,
  highlight_black INTEGER NOT NULL DEFAULT 0,
  highlight_latinx INTEGER NOT NULL DEFAULT 0,
  highlight_women INTEGER NOT NULL DEFAULT 0,
  industry TEXT,
  subindustry TEXT,
  launched_at INTEGER,
  tags TEXT NOT NULL DEFAULT '[]',
  top_company INTEGER NOT NULL DEFAULT 0,
  is_hiring INTEGER NOT NULL DEFAULT 0,
  nonprofit INTEGER NOT NULL DEFAULT 0,
  batch TEXT,
  status TEXT,
  industries TEXT NOT NULL DEFAULT '[]',
  regions TEXT NOT NULL DEFAULT '[]',
  stage TEXT,
  app_video_public INTEGER NOT NULL DEFAULT 0,
  demo_day_video_public INTEGER NOT NULL DEFAULT 0,
  question_answers INTEGER NOT NULL DEFAULT 0,
  url TEXT,
  api TEXT,
  search_text TEXT NOT NULL DEFAULT '',
  company_hash TEXT NOT NULL DEFAULT '',
  source_kind TEXT NOT NULL DEFAULT 'yc',
  source_url TEXT,
  source_rank INTEGER,
  source_year INTEGER,
  source_list_name TEXT,
  founded_year INTEGER,
  funding TEXT,
  needs_scrape INTEGER NOT NULL DEFAULT 1,
  needs_website_scrape INTEGER NOT NULL DEFAULT 1,
  needs_yc_profile_scrape INTEGER NOT NULL DEFAULT 1,
  needs_vendor_enrichment INTEGER NOT NULL DEFAULT 1,
  needs_embed INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

${COMPANY_DISCOVERY_SCHEMA}
${SCRAPE_BUDGET_SCHEMA}

CREATE TABLE IF NOT EXISTS website_snapshots (
  company_id INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT 'crawl4ai',
  website_url TEXT,
  content_markdown TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL DEFAULT '',
  error TEXT,
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, source),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS company_embeddings (
  company_id INTEGER PRIMARY KEY,
  model TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  vector TEXT NOT NULL,
  source_hash TEXT NOT NULL,
  embedded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS query_embeddings (
  query_hash TEXT PRIMARY KEY,
  query_text TEXT NOT NULL,
  model TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  vector TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_state (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sync_runs (
  id BIGSERIAL PRIMARY KEY,
  trigger TEXT NOT NULL,
  status TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  yc_total INTEGER,
  yc_inserted INTEGER,
  yc_updated INTEGER,
  yc_unchanged INTEGER,
  scrape_requested INTEGER,
  scrape_success INTEGER,
  scrape_failed INTEGER,
  scrape_changed INTEGER,
  scrape_unchanged INTEGER,
  website_scrape_requested INTEGER,
  website_scrape_success INTEGER,
  website_scrape_failed INTEGER,
  website_scrape_changed INTEGER,
  website_scrape_unchanged INTEGER,
  yc_profile_scrape_requested INTEGER,
  yc_profile_scrape_success INTEGER,
  yc_profile_scrape_failed INTEGER,
  yc_profile_scrape_changed INTEGER,
  yc_profile_scrape_unchanged INTEGER,
  forbes_ai50_total INTEGER,
  forbes_ai50_inserted INTEGER,
  forbes_ai50_updated INTEGER,
  forbes_ai50_unchanged INTEGER,
  vendor_enrichment_requested INTEGER,
  vendor_enrichment_success INTEGER,
  vendor_enrichment_failed INTEGER,
  vendor_relationships_upserted INTEGER,
  embed_requested INTEGER,
  embed_success INTEGER,
  embed_skipped INTEGER,
  error TEXT
);

ALTER TABLE companies ADD COLUMN IF NOT EXISTS needs_website_scrape INTEGER NOT NULL DEFAULT 1;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS needs_yc_profile_scrape INTEGER NOT NULL DEFAULT 1;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS needs_vendor_enrichment INTEGER NOT NULL DEFAULT 1;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS source_kind TEXT NOT NULL DEFAULT 'yc';
ALTER TABLE companies ADD COLUMN IF NOT EXISTS source_url TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS source_rank INTEGER;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS source_year INTEGER;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS source_list_name TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS founded_year INTEGER;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS funding TEXT;
-- Free estimates from scripts/backfill-free-company-facts.ts; founded_year stays for sourced values.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS founded_year_estimate INTEGER;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS founded_year_estimate_source TEXT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS site_description_checked_at TIMESTAMPTZ;
-- From scripts/extract-site-facts.ts: facts quoted from the company's own site. funding stays for sourced values.
ALTER TABLE companies ADD COLUMN IF NOT EXISTS site_funding_total_usd BIGINT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS site_facts_checked_at TIMESTAMPTZ;
CREATE TABLE IF NOT EXISTS company_funding_rounds (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  stage TEXT NOT NULL,
  amount_usd BIGINT,
  announced TEXT,
  lead_investors JSONB NOT NULL DEFAULT '[]',
  quote TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'site',
  extracted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_company_funding_rounds_company ON company_funding_rounds(company_id);
-- From scripts/check-site-profiles.ts: what a company's homepage states in its own tags, links and structured data.
-- A failed check keeps the last facts and moves next_check_at. checked_at is the last successful read.
CREATE TABLE IF NOT EXISTS company_site_profiles (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  source_url TEXT,
  description TEXT,
  location TEXT,
  founded_year INTEGER,
  linkedin_url TEXT,
  x_url TEXT,
  github_url TEXT,
  youtube_url TEXT,
  careers_url TEXT,
  checked_at TIMESTAMPTZ,
  next_check_at TIMESTAMPTZ NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_company_site_profiles_due ON company_site_profiles(next_check_at);

ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS website_scrape_requested INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS website_scrape_success INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS website_scrape_failed INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS website_scrape_changed INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS website_scrape_unchanged INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS yc_profile_scrape_requested INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS yc_profile_scrape_success INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS yc_profile_scrape_failed INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS yc_profile_scrape_changed INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS yc_profile_scrape_unchanged INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS forbes_ai50_total INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS forbes_ai50_inserted INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS forbes_ai50_updated INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS forbes_ai50_unchanged INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS vendor_enrichment_requested INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS vendor_enrichment_success INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS vendor_enrichment_failed INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS vendor_relationships_upserted INTEGER;

CREATE TABLE IF NOT EXISTS vendor_trust_profiles (
  company_id INTEGER PRIMARY KEY,
  primary_url TEXT,
  trust_url TEXT,
  security_url TEXT,
  subprocessors_url TEXT,
  privacy_url TEXT,
  dpa_url TEXT,
  last_checked_at TIMESTAMPTZ,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vendor_snapshots (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  source_type TEXT NOT NULL,
  content_markdown TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL DEFAULT '',
  error TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, url, source_type),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vendor_url_checks (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  url TEXT NOT NULL,
  phase TEXT NOT NULL,
  status TEXT NOT NULL,
  http_status INTEGER,
  final_url TEXT,
  content_type TEXT,
  response_ms INTEGER,
  error TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, url, phase),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vendors (
  id BIGSERIAL PRIMARY KEY,
  canonical_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  domain TEXT,
  category TEXT NOT NULL DEFAULT 'other',
  aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_vendors_domain_unique
  ON vendors(domain)
  WHERE domain IS NOT NULL AND domain <> '';

CREATE TABLE IF NOT EXISTS company_vendors (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  vendor_id BIGINT NOT NULL,
  raw_vendor_name TEXT NOT NULL,
  relationship_type TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.5,
  evidence_url TEXT,
  source_type TEXT NOT NULL,
  evidence_snippet TEXT,
  last_checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, vendor_id, relationship_type, evidence_url),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE,
  FOREIGN KEY (vendor_id) REFERENCES vendors(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vendor_candidate_rejections (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  raw_vendor_name TEXT NOT NULL,
  normalized_name TEXT NOT NULL,
  evidence_url TEXT,
  source_type TEXT NOT NULL,
  evidence_snippet TEXT,
  rejection_reason TEXT NOT NULL,
  validator TEXT NOT NULL DEFAULT 'deterministic',
  validator_model TEXT,
  validator_response JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, normalized_name, evidence_url, source_type),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS vendor_jobs (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'succeeded', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_token UUID,
  lease_expires_at TIMESTAMPTZ,
  refresh_at TIMESTAMPTZ,
  last_outcome TEXT,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_vendor_jobs_due ON vendor_jobs(status, available_at);

CREATE TABLE IF NOT EXISTS vendor_runs (
  id UUID PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  attempt INTEGER NOT NULL,
  outcome TEXT NOT NULL DEFAULT 'running',
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  duration_ms INTEGER,
  relationships INTEGER NOT NULL DEFAULT 0,
  metrics JSONB NOT NULL DEFAULT '{}',
  error TEXT
);
CREATE INDEX IF NOT EXISTS idx_vendor_runs_company ON vendor_runs(company_id, started_at DESC);

CREATE TABLE IF NOT EXISTS vendor_document_versions (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  source_type TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, url, source_type, content_hash)
);

CREATE TABLE IF NOT EXISTS vendor_relationship_observations (
  run_id UUID NOT NULL REFERENCES vendor_runs(id) ON DELETE CASCADE,
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL,
  evidence_url TEXT NOT NULL,
  evidence_snippet TEXT NOT NULL,
  confidence NUMERIC(4, 3) NOT NULL,
  observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (run_id, vendor_id, relationship_type, evidence_url)
);

CREATE TABLE IF NOT EXISTS vendor_validation_cache (
  cache_key TEXT PRIMARY KEY,
  model TEXT NOT NULL,
  response JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS vendor_pilot_companies (
  pilot_id TEXT NOT NULL,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  baseline_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (pilot_id, company_id)
);

CREATE TABLE IF NOT EXISTS founders (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL,
  full_name TEXT NOT NULL,
  title TEXT,
  bio TEXT,
  linkedin_url TEXT,
  twitter_url TEXT,
  github_url TEXT,
  personal_site_url TEXT,
  wikipedia_url TEXT,
  image_url TEXT,
  source TEXT NOT NULL DEFAULT 'yc_profile',
  needs_github_enrich INTEGER NOT NULL DEFAULT 0,
  needs_site_crawl INTEGER NOT NULL DEFAULT 0,
  needs_exa_enrich INTEGER NOT NULL DEFAULT 0,
  last_enriched_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, full_name),
  FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS founder_snapshots (
  founder_id BIGINT NOT NULL,
  source TEXT NOT NULL,
  url TEXT NOT NULL,
  content_markdown TEXT NOT NULL DEFAULT '',
  content_hash TEXT NOT NULL DEFAULT '',
  error TEXT,
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (founder_id, source, url),
  FOREIGN KEY (founder_id) REFERENCES founders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS founder_github (
  founder_id BIGINT PRIMARY KEY,
  github_username TEXT NOT NULL,
  name TEXT,
  bio TEXT,
  company TEXT,
  location TEXT,
  blog TEXT,
  public_repos INTEGER,
  followers INTEGER,
  following INTEGER,
  top_languages JSONB NOT NULL DEFAULT '[]'::jsonb,
  top_repos JSONB NOT NULL DEFAULT '[]'::jsonb,
  error TEXT,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (founder_id) REFERENCES founders(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS founder_mentions (
  id BIGSERIAL PRIMARY KEY,
  founder_id BIGINT NOT NULL,
  url TEXT NOT NULL,
  title TEXT,
  excerpt TEXT,
  kind TEXT NOT NULL DEFAULT 'other',
  source TEXT NOT NULL DEFAULT 'exa',
  published_at TIMESTAMPTZ,
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (founder_id, url),
  FOREIGN KEY (founder_id) REFERENCES founders(id) ON DELETE CASCADE
);

ALTER TABLE founders ADD COLUMN IF NOT EXISTS background JSONB;
ALTER TABLE founders ADD COLUMN IF NOT EXISTS background_fetched_at TIMESTAMPTZ;

ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS founders_upserted INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS founders_extracted INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS github_enriched INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS github_failed INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS founder_sites_crawled INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS founder_sites_failed INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS exa_founders_queried INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS exa_mentions_added INTEGER;
ALTER TABLE sync_runs ADD COLUMN IF NOT EXISTS exa_backgrounds_fetched INTEGER;

CREATE INDEX IF NOT EXISTS idx_companies_batch ON companies(batch);
CREATE INDEX IF NOT EXISTS idx_companies_launched_at ON companies(launched_at);
CREATE INDEX IF NOT EXISTS idx_companies_stage ON companies(stage);
CREATE INDEX IF NOT EXISTS idx_companies_is_hiring ON companies(is_hiring);
CREATE INDEX IF NOT EXISTS idx_companies_nonprofit ON companies(nonprofit);
CREATE INDEX IF NOT EXISTS idx_companies_top_company ON companies(top_company);
CREATE INDEX IF NOT EXISTS idx_companies_industry ON companies(industry);
CREATE INDEX IF NOT EXISTS idx_companies_status ON companies(status);
CREATE INDEX IF NOT EXISTS idx_companies_source_kind ON companies(source_kind);
CREATE INDEX IF NOT EXISTS idx_companies_source_year ON companies(source_year);
CREATE INDEX IF NOT EXISTS idx_companies_source_list_name ON companies(source_list_name);
CREATE INDEX IF NOT EXISTS idx_companies_founded_year ON companies(founded_year);
CREATE INDEX IF NOT EXISTS idx_companies_needs_scrape ON companies(needs_scrape);
CREATE INDEX IF NOT EXISTS idx_companies_needs_website_scrape ON companies(needs_website_scrape);
CREATE INDEX IF NOT EXISTS idx_companies_needs_yc_profile_scrape ON companies(needs_yc_profile_scrape);
CREATE INDEX IF NOT EXISTS idx_companies_needs_vendor_enrichment ON companies(needs_vendor_enrichment);
CREATE INDEX IF NOT EXISTS idx_companies_needs_embed ON companies(needs_embed);
CREATE INDEX IF NOT EXISTS idx_snapshots_company_id ON website_snapshots(company_id);
CREATE INDEX IF NOT EXISTS idx_snapshots_content_hash ON website_snapshots(content_hash);
CREATE INDEX IF NOT EXISTS idx_embeddings_source_hash ON company_embeddings(source_hash);
CREATE INDEX IF NOT EXISTS idx_query_embeddings_updated_at ON query_embeddings(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_runs_started_at ON sync_runs(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_runs_status ON sync_runs(status);
CREATE INDEX IF NOT EXISTS idx_vendor_trust_profiles_checked ON vendor_trust_profiles(last_checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_vendor_snapshots_company_id ON vendor_snapshots(company_id);
CREATE INDEX IF NOT EXISTS idx_vendor_snapshots_content_hash ON vendor_snapshots(content_hash);
CREATE INDEX IF NOT EXISTS idx_vendor_url_checks_company_id ON vendor_url_checks(company_id);
CREATE INDEX IF NOT EXISTS idx_vendor_url_checks_phase_status ON vendor_url_checks(phase, status);
CREATE INDEX IF NOT EXISTS idx_vendor_url_checks_checked_at ON vendor_url_checks(checked_at DESC);
CREATE INDEX IF NOT EXISTS idx_vendors_category ON vendors(category);
CREATE INDEX IF NOT EXISTS idx_company_vendors_company_id ON company_vendors(company_id);
CREATE INDEX IF NOT EXISTS idx_company_vendors_vendor_id ON company_vendors(vendor_id);
CREATE INDEX IF NOT EXISTS idx_company_vendors_relationship_type ON company_vendors(relationship_type);
CREATE INDEX IF NOT EXISTS idx_company_vendors_category ON company_vendors(category);
CREATE INDEX IF NOT EXISTS idx_vendor_candidate_rejections_company_id ON vendor_candidate_rejections(company_id);
CREATE INDEX IF NOT EXISTS idx_vendor_candidate_rejections_normalized_name ON vendor_candidate_rejections(normalized_name);
CREATE INDEX IF NOT EXISTS idx_vendor_candidate_rejections_reason ON vendor_candidate_rejections(rejection_reason);

CREATE INDEX IF NOT EXISTS idx_founders_company_id ON founders(company_id);
CREATE INDEX IF NOT EXISTS idx_founders_needs_github_enrich ON founders(needs_github_enrich);
CREATE INDEX IF NOT EXISTS idx_founders_needs_site_crawl ON founders(needs_site_crawl);
CREATE INDEX IF NOT EXISTS idx_founders_needs_exa_enrich ON founders(needs_exa_enrich);
CREATE INDEX IF NOT EXISTS idx_founder_snapshots_founder_id ON founder_snapshots(founder_id);
CREATE INDEX IF NOT EXISTS idx_founder_mentions_founder_id ON founder_mentions(founder_id);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT,
  image_url TEXT,
  plan TEXT NOT NULL DEFAULT 'free',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_plan ON users(plan);

CREATE TABLE IF NOT EXISTS usage_events (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  cost_units INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_usage_events_user_created ON usage_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_usage_events_endpoint_created ON usage_events(endpoint, created_at DESC);

CREATE TABLE IF NOT EXISTS chat_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  title TEXT,
  ui_snapshot JSONB,
  messages_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

ALTER TABLE chat_threads ADD COLUMN IF NOT EXISTS messages_json JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_chat_threads_user_updated ON chat_threads(user_id, updated_at DESC);

DROP TABLE IF EXISTS chat_messages;

CREATE TABLE IF NOT EXISTS chat_feedback (
  thread_id UUID NOT NULL,
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  rating TEXT NOT NULL CHECK (rating IN ('up', 'down')),
  comment TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (thread_id, message_id, user_id),
  FOREIGN KEY (thread_id) REFERENCES chat_threads(id) ON DELETE CASCADE
);

-- YC profile extras: founder headshots, partner, launches, photos, "Hear from the founders".
-- Images are downloaded from YC's short-lived signed URLs and stored here, keyed by YC id.
CREATE TABLE IF NOT EXISTS stored_images (
  key TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_path TEXT,
  content_type TEXT NOT NULL,
  width INTEGER,
  height INTEGER,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  bytes BYTEA NOT NULL,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE founders ADD COLUMN IF NOT EXISTS yc_user_id BIGINT;
ALTER TABLE founders ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE founders ADD COLUMN IF NOT EXISTS headshot_key TEXT;
ALTER TABLE founders ADD COLUMN IF NOT EXISTS headshot_source_path TEXT;
ALTER TABLE founders ADD COLUMN IF NOT EXISTS current_position TEXT;
ALTER TABLE founders ADD COLUMN IF NOT EXISTS background_source TEXT;
ALTER TABLE founders ADD COLUMN IF NOT EXISTS background_model TEXT;
ALTER TABLE founders ADD COLUMN IF NOT EXISTS background_input_hash TEXT;

CREATE TABLE IF NOT EXISTS founder_experiences (
  id BIGSERIAL PRIMARY KEY,
  founder_id BIGINT NOT NULL REFERENCES founders(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('work', 'education')),
  organization TEXT NOT NULL,
  role TEXT,
  field TEXT,
  start_year INTEGER,
  end_year INTEGER,
  is_current BOOLEAN NOT NULL DEFAULT FALSE,
  evidence_source TEXT NOT NULL,
  evidence_quote TEXT,
  model TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS founder_extraction_runs (
  id BIGSERIAL PRIMARY KEY,
  founder_id BIGINT NOT NULL REFERENCES founders(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  cached_input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  cost_dollars NUMERIC(12, 8) NOT NULL DEFAULT 0,
  response JSONB,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS yc_partners (
  id BIGINT PRIMARY KEY,
  full_name TEXT NOT NULL,
  headshot_key TEXT,
  headshot_source_path TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE companies ADD COLUMN IF NOT EXISTS yc_partner_id BIGINT;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS yc_extras_fetched_at TIMESTAMPTZ;
ALTER TABLE companies ADD COLUMN IF NOT EXISTS yc_extras_error TEXT;

CREATE TABLE IF NOT EXISTS company_launches (
  id BIGINT PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  tagline TEXT,
  body TEXT,
  slug TEXT,
  url TEXT,
  yc_launch_url TEXT,
  vote_count INTEGER,
  published_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS company_photos (
  id BIGINT PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  image_key TEXT,
  source_path TEXT,
  photo_type TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS company_founder_answers (
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_founders_yc_user_id ON founders(yc_user_id);
CREATE INDEX IF NOT EXISTS idx_founder_experiences_founder_id ON founder_experiences(founder_id);
CREATE INDEX IF NOT EXISTS idx_founder_experiences_org ON founder_experiences(LOWER(organization));
CREATE INDEX IF NOT EXISTS idx_founder_extraction_runs_founder_id ON founder_extraction_runs(founder_id);
CREATE INDEX IF NOT EXISTS idx_company_launches_company_id ON company_launches(company_id);
CREATE INDEX IF NOT EXISTS idx_company_photos_company_id ON company_photos(company_id);

CREATE TABLE IF NOT EXISTS anon_chat_calls (
  ip_hash TEXT PRIMARY KEY,
  call_count INTEGER NOT NULL DEFAULT 0,
  window_start TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

${STACK_SCHEMA}
`;
