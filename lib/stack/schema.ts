import { HOST_OF } from "./domains";

// Additive to the YC Search schema. Three evidence streams feed one graph:
//   company_vendors          what a company discloses about its own vendors
//   stack_customer_evidence  what a vendor publishes about its customers
//   stack_company_posts      a company's own posts about a tool it runs (lib/stack/company-posts.ts)
// stack_edges joins them. A customer that cannot be tied to an indexed company
// stays in stack_customer_evidence with a resolution reason, and never becomes
// an edge on a name alone.

// Readable page addresses, kept forever once given out; see lib/stack/slugs.ts.
export const SLUG_SCHEMA = `
CREATE TABLE IF NOT EXISTS stack_slugs (
  kind TEXT NOT NULL CHECK (kind IN ('company', 'vendor')),
  slug TEXT NOT NULL,
  entity_id BIGINT NOT NULL,
  current BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (kind, slug)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stack_slugs_current ON stack_slugs(kind, entity_id) WHERE current;
`;

// Readers' corrections, read by a person; see lib/stack/corrections.ts.
export const CORRECTIONS_SCHEMA = `
CREATE TABLE IF NOT EXISTS stack_corrections (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('company', 'vendor')),
  entity_id BIGINT NOT NULL,
  reason TEXT NOT NULL,
  message TEXT NOT NULL,
  source_url TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_stack_corrections_once ON stack_corrections(kind, entity_id, MD5(message));
CREATE INDEX IF NOT EXISTS idx_stack_corrections_created ON stack_corrections(created_at);
`;

export const STACK_SCHEMA = `
${SLUG_SCHEMA}
${CORRECTIONS_SCHEMA}
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS stack_category TEXT;
CREATE INDEX IF NOT EXISTS idx_vendors_stack_category ON vendors(stack_category);
-- Other categories a vendor belongs to besides stack_category, its main one.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS stack_also TEXT[] NOT NULL DEFAULT '{}';
-- Vendor pages look up the company at the vendor's domain by website host.
CREATE INDEX IF NOT EXISTS idx_companies_website_host ON companies ((${HOST_OF("website")}));

CREATE TABLE IF NOT EXISTS stack_provider_runs (
  vendor_id BIGINT PRIMARY KEY REFERENCES vendors(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  case_studies INTEGER NOT NULL DEFAULT 0,
  logos INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  next_check_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stack_customer_evidence (
  id BIGSERIAL PRIMARY KEY,
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('case_study', 'logo')),
  evidence_url TEXT NOT NULL,
  customer_key TEXT NOT NULL,
  customer_name TEXT NOT NULL,
  customer_domain TEXT,
  evidence_text TEXT NOT NULL,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  resolution TEXT NOT NULL DEFAULT 'unmatched',
  confidence NUMERIC(4, 3) NOT NULL DEFAULT 0,
  detail_checked_at TIMESTAMPTZ,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (vendor_id, kind, evidence_url, customer_key)
);
CREATE INDEX IF NOT EXISTS idx_stack_evidence_company ON stack_customer_evidence(company_id);
CREATE INDEX IF NOT EXISTS idx_stack_evidence_domain ON stack_customer_evidence(customer_domain);

-- A logo taken off a customer page, or a story that now returns 404, stops counting
-- but is kept: when a customer disappears is itself a signal.
ALTER TABLE stack_customer_evidence ADD COLUMN IF NOT EXISTS gone_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_stack_evidence_pending ON stack_customer_evidence(vendor_id) WHERE detail_checked_at IS NULL;

-- The crawlable vendors. Seeded from lib/stack/providers.ts, then extended at
-- run time by discovery and by the stack:vendors command, without a deploy.
CREATE TABLE IF NOT EXISTS stack_providers (
  vendor_id BIGINT PRIMARY KEY REFERENCES vendors(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  domain TEXT NOT NULL UNIQUE,
  category TEXT,
  customers_url TEXT,
  case_prefix TEXT,
  origin TEXT NOT NULL DEFAULT 'seed',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'candidate', 'needs_review', 'paused')),
  page_hash TEXT,
  probed_at TIMESTAMPTZ,
  probe_result JSONB,
  repaired_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One row per thing to crawl. A recurring job (interval_seconds set) returns to
-- pending after each run; a one-off job ends as done or dead.
CREATE TABLE IF NOT EXISTS stack_jobs (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  domain TEXT,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  priority INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  base_interval_seconds INTEGER,
  interval_seconds INTEGER,
  available_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lease_token TEXT,
  lease_expires_at TIMESTAMPTZ,
  last_error TEXT,
  last_result JSONB,
  last_run_at TIMESTAMPTZ,
  last_changed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (kind, key)
);
CREATE INDEX IF NOT EXISTS idx_stack_jobs_ready ON stack_jobs(priority DESC, available_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_stack_jobs_running ON stack_jobs(lease_expires_at) WHERE status = 'running';

-- Shared politeness: every worker waits for the same per-site clock.
CREATE TABLE IF NOT EXISTS stack_domains (
  domain TEXT PRIMARY KEY,
  next_allowed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  rate_limited INTEGER NOT NULL DEFAULT 0
);

-- What each company does. The description is the homepage's own summary, kept
-- only for companies that arrive without one.
CREATE TABLE IF NOT EXISTS stack_company_profiles (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  description TEXT,
  fetched_at TIMESTAMPTZ,
  classified_version INTEGER,
  classified_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS stack_company_sectors (
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  sector TEXT NOT NULL,
  PRIMARY KEY (company_id, sector)
);
CREATE INDEX IF NOT EXISTS idx_stack_company_sectors_sector ON stack_company_sectors(sector);

-- Spellings of one vendor ("Anthropic, PBC") point at the vendor that stands for
-- them; see lib/stack/merge.ts. Every count reads through this.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS stack_merged_into BIGINT REFERENCES vendors(id) ON DELETE SET NULL;
-- The name a vendor is shown under when the stored one carries a legal form ("Grammarly Inc."); NULL shows the stored name.
ALTER TABLE vendors ADD COLUMN IF NOT EXISTS stack_name TEXT;

-- Why a vendor counts as another one. Rows with method 'manual' are a person's
-- decision and are never rewritten; a NULL target keeps the vendor on its own.
CREATE TABLE IF NOT EXISTS stack_entity_links (
  vendor_id BIGINT PRIMARY KEY REFERENCES vendors(id) ON DELETE CASCADE,
  target_id BIGINT REFERENCES vendors(id) ON DELETE CASCADE,
  relation TEXT NOT NULL DEFAULT 'same',
  method TEXT NOT NULL,
  confidence NUMERIC(4,3) NOT NULL DEFAULT 1,
  note TEXT,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS stack_entity_links_target_idx ON stack_entity_links (target_id);

-- What a brand's own website says about a look-alike name: whether it prints
-- that name as its legal entity. See lib/stack/identity.ts.
CREATE TABLE IF NOT EXISTS stack_site_checks (
  vendor_id BIGINT PRIMARY KEY REFERENCES vendors(id) ON DELETE CASCADE,
  brand_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  domain TEXT,
  found BOOLEAN NOT NULL,
  evidence_url TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Where each company's website leads today. A site that now lands on another
-- company's site was renamed or bought, and what was read there is not its own.
CREATE TABLE IF NOT EXISTS stack_company_sites (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  domain TEXT NOT NULL,
  final_url TEXT,
  final_domain TEXT,
  error TEXT,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- A company that counts as another one (a duplicate row, or a site that now
-- redirects there). Method 'manual' is a person's decision and is never
-- rewritten; a NULL target keeps the company on its own.
CREATE TABLE IF NOT EXISTS stack_company_links (
  company_id INTEGER PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
  target_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,
  relation TEXT NOT NULL DEFAULT 'same',
  method TEXT NOT NULL,
  confidence NUMERIC(4,3) NOT NULL DEFAULT 1,
  evidence TEXT,
  note TEXT,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS stack_company_links_target_idx ON stack_company_links (target_id);

-- Another domain of an indexed company, for matching customer evidence: a story
-- that links notion.so names the company indexed at notion.com. Recorded only
-- after one site was seen redirecting to the other, or from DOMAIN_GROUPS.
CREATE TABLE IF NOT EXISTS stack_company_domains (
  domain TEXT PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  evidence TEXT,
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Archived copies of companies' subprocessor pages (Wayback Machine), read with the
-- same extractor as today's pages; see lib/stack/history.ts. A copy that is not
-- reliable (too few vendors, or a table the extractor misread) is kept but not counted.
CREATE TABLE IF NOT EXISTS stack_history_snapshots (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  page_url TEXT NOT NULL,
  captured_at TIMESTAMPTZ NOT NULL,
  vendors INTEGER NOT NULL,
  table_rows INTEGER,
  reliable BOOLEAN NOT NULL,
  source TEXT NOT NULL DEFAULT 'wayback',
  loaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (page_url, captured_at)
);
CREATE INDEX IF NOT EXISTS idx_stack_history_snapshots_company ON stack_history_snapshots(company_id, captured_at);
CREATE TABLE IF NOT EXISTS stack_history_vendors (
  snapshot_id BIGINT NOT NULL REFERENCES stack_history_snapshots(id) ON DELETE CASCADE,
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  PRIMARY KEY (snapshot_id, vendor_id)
);
CREATE INDEX IF NOT EXISTS idx_stack_history_vendors_vendor ON stack_history_vendors(vendor_id);

-- Rewritten from COMPANY_POSTS on every sync; company_id is NULL when the company is not indexed.
CREATE TABLE IF NOT EXISTS stack_company_posts (
  id BIGSERIAL PRIMARY KEY,
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  company_domain TEXT NOT NULL,
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  evidence_url TEXT NOT NULL,
  evidence_text TEXT NOT NULL,
  checked_at DATE NOT NULL,
  UNIQUE (vendor_id, evidence_url)
);

-- Published prices; see lib/stack/pricing. One row per vendor says how the last look went.
CREATE TABLE IF NOT EXISTS stack_pricing (
  vendor_id BIGINT PRIMARY KEY REFERENCES vendors(id) ON DELETE CASCADE,
  -- public: prices are printed. contact: only a sales contact. none: no pricing page. blocked: the site refuses crawlers.
  status TEXT NOT NULL CHECK (status IN ('public', 'contact', 'none', 'blocked')),
  url TEXT,
  currency TEXT,
  version_id BIGINT,
  normalizer_version INTEGER NOT NULL DEFAULT 0,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Each pricing page and what was last copied from it. The copy is kept so a new rule
-- in normalize.ts, or an unchanged page, needs neither a fetch nor a model call.
CREATE TABLE IF NOT EXISTS stack_pricing_pages (
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  url TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  price_hash TEXT NOT NULL,
  extractor_version INTEGER NOT NULL,
  model TEXT NOT NULL,
  raw JSONB NOT NULL,
  dropped JSONB NOT NULL DEFAULT '[]'::jsonb,
  rendered BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (vendor_id, url)
);
-- Price history: a row for every time a vendor's prices were different from before.
CREATE TABLE IF NOT EXISTS stack_pricing_versions (
  id BIGSERIAL PRIMARY KEY,
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  facts JSONB NOT NULL,
  offer JSONB NOT NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_stack_pricing_versions_vendor ON stack_pricing_versions(vendor_id, first_seen_at DESC);
-- The current plans. Prices are per month for one unit of "per" (account, seats, hosts, ...).
CREATE TABLE IF NOT EXISTS stack_pricing_plans (
  id BIGSERIAL PRIMARY KEY,
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  product TEXT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('free', 'paid', 'custom', 'usage')),
  per TEXT NOT NULL,
  per_label TEXT,
  monthly NUMERIC,
  yearly NUMERIC,
  starting_at BOOLEAN NOT NULL DEFAULT FALSE,
  minimum_units NUMERIC,
  maximum_units NUMERIC,
  is_floor BOOLEAN NOT NULL DEFAULT FALSE,
  included JSONB NOT NULL DEFAULT '[]'::jsonb,
  highlights JSONB NOT NULL DEFAULT '[]'::jsonb,
  quote TEXT NOT NULL,
  url TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stack_pricing_plans_vendor ON stack_pricing_plans(vendor_id, position);
-- The current rates. "price" is per the metric's standard quantity (lib/stack/pricing/metrics.ts), so it can be
-- ranked across vendors; NULL means the printed price could not be converted and is only shown.
CREATE TABLE IF NOT EXISTS stack_pricing_rates (
  id BIGSERIAL PRIMARY KEY,
  vendor_id BIGINT NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  product TEXT,
  plan TEXT,
  metric TEXT NOT NULL,
  label TEXT NOT NULL,
  item TEXT,
  price NUMERIC,
  amount NUMERIC NOT NULL,
  quantity NUMERIC NOT NULL,
  unit TEXT NOT NULL,
  interval TEXT NOT NULL,
  over_quantity NUMERIC,
  is_main BOOLEAN NOT NULL DEFAULT TRUE,
  derived TEXT,
  quote TEXT NOT NULL,
  url TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_stack_pricing_rates_vendor ON stack_pricing_rates(vendor_id, position);
CREATE INDEX IF NOT EXISTS idx_stack_pricing_rates_metric ON stack_pricing_rates(metric, price) WHERE price IS NOT NULL;

CREATE OR REPLACE VIEW stack_edges AS
  SELECT COALESCE(l.target_id, cv.company_id) AS company_id, COALESCE(v.stack_merged_into, cv.vendor_id) AS vendor_id, cv.relationship_type AS kind, cv.confidence,
    cv.evidence_url, cv.evidence_snippet AS evidence_text,
    cv.created_at AS first_seen_at, cv.last_checked_at AS last_seen_at
  FROM company_vendors cv JOIN vendors v ON v.id = cv.vendor_id LEFT JOIN stack_company_links l ON l.company_id = cv.company_id
  WHERE cv.relationship_type IN ('subprocessor', 'disclosed_vendor')
  UNION ALL
  SELECT COALESCE(l.target_id, e.company_id) AS company_id, COALESCE(v.stack_merged_into, e.vendor_id) AS vendor_id, e.kind, e.confidence,
    e.evidence_url, e.evidence_text, e.first_seen_at, e.last_seen_at
  FROM stack_customer_evidence e JOIN vendors v ON v.id = e.vendor_id LEFT JOIN stack_company_links l ON l.company_id = e.company_id
  WHERE e.company_id IS NOT NULL AND e.gone_at IS NULL
  UNION ALL
  SELECT COALESCE(l.target_id, p.company_id) AS company_id, COALESCE(v.stack_merged_into, p.vendor_id) AS vendor_id, 'company_post'::text AS kind, 0.95::numeric(4, 3) AS confidence,
    p.evidence_url, p.evidence_text, p.checked_at::timestamptz AS first_seen_at, p.checked_at::timestamptz AS last_seen_at
  FROM stack_company_posts p JOIN vendors v ON v.id = p.vendor_id LEFT JOIN stack_company_links l ON l.company_id = p.company_id
  WHERE p.company_id IS NOT NULL;
`;
