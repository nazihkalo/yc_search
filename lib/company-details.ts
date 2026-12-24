import { companyFounded, companyFunding, type FundingRound } from "./company-facts";
import { unstable_cache } from "next/cache";

import { isPgVectorReady, parseJsonArray, query, queryOne } from "./db";
import { looksLikePageCode } from "./page-code";
import { parseVectorString } from "./vector-utils";
import { founderHeadshotUrl } from "./founder-profile";
import { storedImageUrl } from "./stored-images";
import { parseYcCompanyProfileSnapshotMarkdown } from "./yc-company-page";

export type FounderGithubSummary = {
  username: string;
  name: string | null;
  bio: string | null;
  company: string | null;
  location: string | null;
  blog: string | null;
  publicRepos: number | null;
  followers: number | null;
  following: number | null;
  topLanguages: Array<{ language: string; count: number }>;
  topRepos: Array<{ name: string; url: string; description: string | null; stars: number; language: string | null }>;
  fetchedAt: string | null;
  error: string | null;
};

export type FounderMentionSummary = {
  url: string;
  title: string | null;
  excerpt: string | null;
  kind: string;
  publishedAt: string | null;
};

export type FounderSiteSnapshotSummary = {
  url: string;
  source: string;
  contentMarkdown: string | null;
  scrapedAt: string | null;
  error: string | null;
};

export type FounderBackgroundSummary = {
  summary: string | null;
  previousCompanies: Array<{ name: string; role?: string | null; years?: string | null }>;
  education: Array<{ school: string; degree?: string | null; field?: string | null }>;
  notableActivities: string[];
};

export type EnrichedFounder = {
  id: number;
  fullName: string;
  title: string | null;
  currentPosition: string | null;
  isActive: boolean;
  /** Stored YC headshot, else explicit image URL, else GitHub avatar. */
  headshotUrl: string | null;
  bio: string | null;
  linkedinUrl: string | null;
  twitterUrl: string | null;
  githubUrl: string | null;
  personalSiteUrl: string | null;
  wikipediaUrl: string | null;
  background: FounderBackgroundSummary | null;
  github: FounderGithubSummary | null;
  mentions: FounderMentionSummary[];
  siteSnapshot: FounderSiteSnapshotSummary | null;
};

export type CompanyVendorSummary = {
  id: number;
  name: string;
  domain: string | null;
  category: string;
  relationshipType: string;
  confidence: number;
  evidenceUrl: string | null;
  sourceType: string;
  evidenceSnippet: string | null;
  lastCheckedAt: string | null;
};

type FounderJoinRow = {
  id: number;
  full_name: string;
  title: string | null;
  current_position: string | null;
  is_active: boolean;
  headshot_key: string | null;
  image_url: string | null;
  bio: string | null;
  linkedin_url: string | null;
  twitter_url: string | null;
  github_url: string | null;
  personal_site_url: string | null;
  wikipedia_url: string | null;
  background: unknown;
  github_username: string | null;
  github_name: string | null;
  github_bio: string | null;
  github_company: string | null;
  github_location: string | null;
  github_blog: string | null;
  public_repos: number | null;
  followers: number | null;
  following: number | null;
  top_languages: unknown;
  top_repos: unknown;
  github_fetched_at: string | null;
  github_error: string | null;
};

function parseBackground(raw: unknown): FounderBackgroundSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  const prev = Array.isArray(record.previous_companies) ? record.previous_companies : [];
  const edu = Array.isArray(record.education) ? record.education : [];
  const acts = Array.isArray(record.notable_activities) ? record.notable_activities : [];
  return {
    summary: typeof record.summary === "string" ? record.summary : null,
    previousCompanies: prev
      .map((entry) => {
        if (!entry || typeof entry !== "object") return null;
        const e = entry as Record<string, unknown>;
        if (typeof e.name !== "string") return null;
        return {
          name: e.name,
          role: typeof e.role === "string" ? e.role : null,
          years: typeof e.years === "string" ? e.years : null,
        };
      })
      .filter((value): value is { name: string; role: string | null; years: string | null } => Boolean(value)),
    education: edu
      .map((entry) => {
        if (!entry || typeof entry !== "object") return null;
        const e = entry as Record<string, unknown>;
        if (typeof e.school !== "string") return null;
        return {
          school: e.school,
          degree: typeof e.degree === "string" ? e.degree : null,
          field: typeof e.field === "string" ? e.field : null,
        };
      })
      .filter((value): value is { school: string; degree: string | null; field: string | null } => Boolean(value)),
    notableActivities: acts.filter((value): value is string => typeof value === "string"),
  };
}

type FounderMentionRow = {
  founder_id: number;
  url: string;
  title: string | null;
  excerpt: string | null;
  kind: string;
  published_at: string | null;
};

type FounderSnapshotRow = {
  founder_id: number;
  url: string;
  source: string;
  content_markdown: string | null;
  scraped_at: string | null;
  error: string | null;
};

export async function getEnrichedFounders(companyId: number): Promise<EnrichedFounder[]> {
  const founderRows = await query<FounderJoinRow>(`
      SELECT
        f.id,
        f.full_name,
        f.title,
        f.current_position,
        f.is_active,
        f.headshot_key,
        f.image_url,
        f.bio,
        f.linkedin_url,
        f.twitter_url,
        f.github_url,
        f.personal_site_url,
        f.wikipedia_url,
        f.background,
        fg.github_username,
        fg.name AS github_name,
        fg.bio AS github_bio,
        fg.company AS github_company,
        fg.location AS github_location,
        fg.blog AS github_blog,
        fg.public_repos,
        fg.followers,
        fg.following,
        fg.top_languages,
        fg.top_repos,
        fg.fetched_at AS github_fetched_at,
        fg.error AS github_error
      FROM founders f
      LEFT JOIN founder_github fg ON fg.founder_id = f.id
      WHERE f.company_id = @company_id
      ORDER BY f.is_active DESC, f.id ASC
    `, { company_id: companyId });

  if (founderRows.length === 0) {
    return [];
  }

  const founderIds = founderRows.map((row) => row.id);
  const idsLiteral = `{${founderIds.join(",")}}`;

  const [mentionRows, snapshotRows] = await Promise.all([
    query<FounderMentionRow>(`
      SELECT founder_id, url, title, excerpt, kind, published_at
      FROM founder_mentions
      WHERE founder_id = ANY(@ids::bigint[])
      ORDER BY discovered_at DESC
    `, { ids: idsLiteral }),
    query<FounderSnapshotRow>(`
      SELECT founder_id, url, source, content_markdown, scraped_at, error
      FROM founder_snapshots
      WHERE founder_id = ANY(@ids::bigint[])
        AND source = 'personal_site'
      ORDER BY scraped_at DESC
    `, { ids: idsLiteral }),
  ]);

  const mentionsByFounder = new Map<number, FounderMentionSummary[]>();
  for (const row of mentionRows) {
    const existing = mentionsByFounder.get(row.founder_id);
    const entry: FounderMentionSummary = {
      url: row.url,
      title: row.title,
      excerpt: row.excerpt,
      kind: row.kind,
      publishedAt: row.published_at,
    };
    if (existing) existing.push(entry);
    else mentionsByFounder.set(row.founder_id, [entry]);
  }

  const snapshotByFounder = new Map<number, FounderSiteSnapshotSummary>();
  for (const row of snapshotRows) {
    if (snapshotByFounder.has(row.founder_id)) continue;
    snapshotByFounder.set(row.founder_id, {
      url: row.url,
      source: row.source,
      contentMarkdown: row.content_markdown,
      scrapedAt: row.scraped_at,
      error: row.error,
    });
  }

  return founderRows.map<EnrichedFounder>((row) => {
    const github: FounderGithubSummary | null = row.github_username || row.github_error
      ? {
          username: row.github_username ?? "",
          name: row.github_name,
          bio: row.github_bio,
          company: row.github_company,
          location: row.github_location,
          blog: row.github_blog,
          publicRepos: row.public_repos,
          followers: row.followers,
          following: row.following,
          topLanguages: Array.isArray(row.top_languages) ? row.top_languages as FounderGithubSummary["topLanguages"] : [],
          topRepos: Array.isArray(row.top_repos) ? row.top_repos as FounderGithubSummary["topRepos"] : [],
          fetchedAt: row.github_fetched_at,
          error: row.github_error,
        }
      : null;

    return {
      id: row.id,
      fullName: row.full_name,
      title: row.title,
      currentPosition: row.current_position,
      isActive: row.is_active !== false,
      headshotUrl: founderHeadshotUrl(row),
      bio: row.bio,
      linkedinUrl: row.linkedin_url,
      twitterUrl: row.twitter_url,
      githubUrl: row.github_url,
      personalSiteUrl: row.personal_site_url,
      wikipediaUrl: row.wikipedia_url,
      background: parseBackground(row.background),
      github,
      mentions: mentionsByFounder.get(row.id) ?? [],
      siteSnapshot: snapshotByFounder.get(row.id) ?? null,
    };
  });
}

async function getCompanyVendors(companyId: number): Promise<CompanyVendorSummary[]> {
  const rows = await query<{
    id: string | number;
    canonical_name: string;
    domain: string | null;
    category: string;
    relationship_type: string;
    confidence: string | number;
    evidence_url: string | null;
    source_type: string;
    evidence_snippet: string | null;
    last_checked_at: string | null;
  }>(`
    SELECT
      v.id,
      v.canonical_name,
      v.domain,
      cv.category,
      cv.relationship_type,
      cv.confidence,
      cv.evidence_url,
      cv.source_type,
      cv.evidence_snippet,
      cv.last_checked_at
    FROM company_vendors cv
    INNER JOIN vendors v ON v.id = cv.vendor_id
    WHERE cv.company_id = @company_id
    ORDER BY
      cv.relationship_type = 'subprocessor' DESC,
      cv.confidence DESC,
      v.canonical_name ASC
  `, { company_id: companyId });

  return rows.map((row) => ({
    id: Number(row.id),
    name: row.canonical_name,
    domain: row.domain,
    category: row.category,
    relationshipType: row.relationship_type,
    confidence: Number(row.confidence),
    evidenceUrl: row.evidence_url,
    sourceType: row.source_type,
    evidenceSnippet: row.evidence_snippet && looksLikePageCode(row.evidence_snippet) ? null : row.evidence_snippet,
    lastCheckedAt: row.last_checked_at,
  }));
}

type CompanyDetailRow = {
  id: number;
  name: string;
  slug: string | null;
  former_names: string;
  small_logo_thumb_url: string | null;
  website: string | null;
  all_locations: string | null;
  long_description: string | null;
  one_liner: string | null;
  team_size: number | null;
  highlight_black: number;
  highlight_latinx: number;
  highlight_women: number;
  industry: string | null;
  subindustry: string | null;
  launched_at: number | null;
  tags: string;
  top_company: number;
  is_hiring: number;
  nonprofit: number;
  batch: string | null;
  status: string | null;
  industries: string;
  regions: string;
  stage: string | null;
  app_video_public: number;
  demo_day_video_public: number;
  question_answers: number;
  url: string | null;
  api: string | null;
  search_text: string;
  source_kind: string;
  source_url: string | null;
  source_rank: number | null;
  source_year: number | null;
  source_list_name: string | null;
  founded_year: number | null;
  funding: string | null;
  founded_year_estimate: number | null;
  founded_year_estimate_source: string | null;
  site_funding_total_usd: number | null;
  site_description: string | null;
  site_location: string | null;
  site_founded_year: number | null;
  site_linkedin_url: string | null;
  site_x_url: string | null;
  site_github_url: string | null;
  site_youtube_url: string | null;
  site_careers_url: string | null;
  content_markdown: string | null;
  website_url: string | null;
  scraped_at: string | null;
  scrape_error: string | null;
  content_markdown_crawl4ai: string | null;
  website_url_crawl4ai: string | null;
  scraped_at_crawl4ai: string | null;
  scrape_error_crawl4ai: string | null;
  content_markdown_yc_profile: string | null;
  website_url_yc_profile: string | null;
  scraped_at_yc_profile: string | null;
  scrape_error_yc_profile: string | null;
  vector: string | null;
};

type SimilarCandidateRow = {
  id: number;
  name: string;
  slug: string | null;
  one_liner: string | null;
  industry: string | null;
  batch: string | null;
  stage: string | null;
  small_logo_thumb_url: string | null;
  website: string | null;
  url: string | null;
  similarity: number;
};

function cosineSimilarity(a: number[], b: number[]) {
  if (a.length !== b.length || a.length === 0) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  if (!normA || !normB) {
    return 0;
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export type YcCompanyExtras = {
  partner: { id: number; name: string; headshotUrl: string | null } | null;
  photos: Array<{ id: number; url: string; type: string | null }>;
  answers: Array<{ question: string; answer: string }>;
  launches: Array<{
    title: string;
    publishedAt: string | null;
    url: string | null;
    ycLaunchUrl: string | null;
    tagline: string | null;
    body: string | null;
    voteCount: number | null;
  }>;
};

export async function getYcCompanyExtras(companyId: number): Promise<YcCompanyExtras> {
  const [partner, photos, answers, launches] = await Promise.all([
    queryOne<{ id: number; full_name: string; headshot_key: string | null }>(
      `SELECT p.id, p.full_name, p.headshot_key FROM companies c JOIN yc_partners p ON p.id = c.yc_partner_id WHERE c.id = @id`,
      { id: companyId },
    ),
    query<{ id: number; image_key: string | null; photo_type: string | null }>(
      `SELECT id, image_key, photo_type FROM company_photos WHERE company_id = @id AND image_key IS NOT NULL ORDER BY position`,
      { id: companyId },
    ),
    query<{ question: string; answer: string }>(
      `SELECT question, answer FROM company_founder_answers WHERE company_id = @id ORDER BY position`,
      { id: companyId },
    ),
    query<{ title: string; published_at: string | null; url: string | null; yc_launch_url: string | null; tagline: string | null; body: string | null; vote_count: number | null }>(
      `SELECT title, published_at, url, yc_launch_url, tagline, body, vote_count FROM company_launches
       WHERE company_id = @id ORDER BY published_at DESC NULLS LAST`,
      { id: companyId },
    ),
  ]);
  return {
    partner: partner ? { id: Number(partner.id), name: partner.full_name, headshotUrl: storedImageUrl(partner.headshot_key) } : null,
    photos: photos
      .map((photo) => ({ id: Number(photo.id), url: storedImageUrl(photo.image_key) ?? "", type: photo.photo_type }))
      .filter((photo) => photo.url),
    answers,
    launches: launches.map((launch) => ({
      title: launch.title,
      publishedAt: launch.published_at ? new Date(launch.published_at).toISOString() : null,
      url: launch.url,
      ycLaunchUrl: launch.yc_launch_url,
      tagline: launch.tagline,
      body: launch.body,
      voteCount: launch.vote_count,
    })),
  };
}

export async function getCompanyDetail(companyId: number) {
  const row = await queryOne<CompanyDetailRow>(`
      SELECT
        c.id,
        c.name,
        c.slug,
        c.former_names,
        c.small_logo_thumb_url,
        c.website,
        c.all_locations,
        c.long_description,
        c.one_liner,
        c.team_size,
        c.highlight_black,
        c.highlight_latinx,
        c.highlight_women,
        c.industry,
        c.subindustry,
        c.launched_at,
        c.tags,
        c.top_company,
        c.is_hiring,
        c.nonprofit,
        c.batch,
        c.status,
        c.industries,
        c.regions,
        c.stage,
        c.app_video_public,
        c.demo_day_video_public,
        c.question_answers,
        c.url,
        c.api,
        c.search_text,
        c.source_kind,
        c.source_url,
        c.source_rank,
        c.source_year,
        c.source_list_name,
        c.founded_year,
        c.funding,
        c.founded_year_estimate,
        c.founded_year_estimate_source,
        c.site_funding_total_usd::float8 AS site_funding_total_usd,
        p.description AS site_description,
        p.location AS site_location,
        p.founded_year AS site_founded_year,
        p.linkedin_url AS site_linkedin_url,
        p.x_url AS site_x_url,
        p.github_url AS site_github_url,
        p.youtube_url AS site_youtube_url,
        p.careers_url AS site_careers_url,
        s_crawl4ai.content_markdown,
        s_crawl4ai.website_url,
        s_crawl4ai.scraped_at,
        s_crawl4ai.error AS scrape_error,
        s_crawl4ai.content_markdown AS content_markdown_crawl4ai,
        s_crawl4ai.website_url AS website_url_crawl4ai,
        s_crawl4ai.scraped_at AS scraped_at_crawl4ai,
        s_crawl4ai.error AS scrape_error_crawl4ai,
        s_yc_profile.content_markdown AS content_markdown_yc_profile,
        s_yc_profile.website_url AS website_url_yc_profile,
        s_yc_profile.scraped_at AS scraped_at_yc_profile,
        s_yc_profile.error AS scrape_error_yc_profile,
        e.vector
      FROM companies c
      LEFT JOIN website_snapshots s_crawl4ai
        ON s_crawl4ai.company_id = c.id AND s_crawl4ai.source = 'crawl4ai'
      LEFT JOIN website_snapshots s_yc_profile
        ON s_yc_profile.company_id = c.id AND s_yc_profile.source = 'yc_profile'
      LEFT JOIN company_embeddings e ON e.company_id = c.id
      LEFT JOIN company_site_profiles p ON p.company_id = c.id
      WHERE c.id = @id
      LIMIT 1
    `, { id: companyId });

  if (!row) {
    return null;
  }

  const ycProfile = row.content_markdown_yc_profile
    ? parseYcCompanyProfileSnapshotMarkdown(row.content_markdown_yc_profile)
    : { socials: [], founders: [], newsItems: [], launches: [] };

  const [enrichedFounders, vendors, companyLists, ycExtras, fundingRounds] = await Promise.all([
    getEnrichedFounders(companyId),
    getCompanyVendors(companyId),
    query<{ source_url: string; title: string; list_year: number | null; region: string | null; rank: number | null; evidence: string }>(`
      SELECT ls.url AS source_url,ls.title,ls.list_year,ls.region,lm.rank,lm.evidence
      FROM company_list_memberships lm JOIN company_list_sources ls ON ls.url=lm.source_url
      WHERE lm.company_id=@id AND ls.url LIKE 'http%' ORDER BY ls.list_year DESC NULLS LAST,ls.title
    `, { id: companyId }),
    getYcCompanyExtras(companyId),
    query<FundingRound>(`SELECT stage, amount_usd::float8 AS amount_usd, announced, lead_investors, source_url
      FROM company_funding_rounds WHERE company_id = @id
        AND (stage <> 'unknown' OR amount_usd IS NOT NULL OR announced IS NOT NULL OR lead_investors <> '[]')
      ORDER BY announced DESC NULLS LAST, amount_usd DESC NULLS LAST, id`, { id: companyId }),
  ]);

  return {
    ...row,
    former_names: parseJsonArray(row.former_names),
    tags: parseJsonArray(row.tags),
    industries: parseJsonArray(row.industries),
    regions: parseJsonArray(row.regions),
    highlight_black: Boolean(row.highlight_black),
    highlight_latinx: Boolean(row.highlight_latinx),
    highlight_women: Boolean(row.highlight_women),
    top_company: Boolean(row.top_company),
    is_hiring: Boolean(row.is_hiring),
    nonprofit: Boolean(row.nonprofit),
    app_video_public: Boolean(row.app_video_public),
    demo_day_video_public: Boolean(row.demo_day_video_public),
    question_answers: Boolean(row.question_answers),
    founded: companyFounded(row),
    funding: companyFunding(row),
    funding_rounds: fundingRounds,
    all_locations: row.all_locations || row.site_location,
    site_links: [
      { label: "LinkedIn", url: row.site_linkedin_url, kind: "linkedin" as const }, { label: "X", url: row.site_x_url, kind: "x" as const },
      { label: "GitHub", url: row.site_github_url, kind: "github" as const }, { label: "YouTube", url: row.site_youtube_url, kind: "other" as const },
      { label: "Careers", url: row.site_careers_url, kind: "other" as const },
    ].filter((link): link is typeof link & { url: string } => Boolean(link.url)),
    launched_year: row.launched_at ? new Date(row.launched_at * 1000).getUTCFullYear() : null,
    yc_profile_socials: ycProfile.socials,
    yc_profile_founders: ycProfile.founders,
    yc_profile_news_items: ycProfile.newsItems,
    // Launches synced from YC's JSON carry the body and vote count; fall back to the snapshot.
    yc_profile_launches: ycExtras.launches.length > 0 ? ycExtras.launches : ycProfile.launches.map((launch) => ({ ...launch, body: launch.body, voteCount: null as number | null })),
    yc_partner: ycExtras.partner,
    yc_photos: ycExtras.photos,
    yc_founder_answers: ycExtras.answers,
    enriched_founders: enrichedFounders,
    company_lists: companyLists,
    vendors,
  };
}

async function getSimilarCompaniesUncached(companyId: number, limit = 8) {
  const target = await queryOne<{ vector: string | null }>(
    "SELECT vector FROM company_embeddings WHERE company_id = @id",
    { id: companyId },
  );

  if (!target?.vector) {
    return [];
  }

  if (!(await isPgVectorReady())) {
    const targetVector = parseVectorString(target.vector);
    const candidates = await query<SimilarCandidateRow & { vector: string }>(`
      SELECT
        c.id,
        c.name,
        c.slug,
        c.one_liner,
        c.industry,
        c.batch,
        c.stage,
        c.small_logo_thumb_url,
        c.website,
        c.url,
        e.vector,
        0::float AS similarity
      FROM companies c
      INNER JOIN company_embeddings e ON e.company_id = c.id
      WHERE c.id != @id
    `, { id: companyId });

    return candidates
      .map((candidate) => ({
        ...candidate,
        similarity: cosineSimilarity(targetVector, parseVectorString(candidate.vector)),
      }))
      .sort((left, right) => right.similarity - left.similarity)
      .slice(0, limit)
      .map((candidate) => ({
        id: candidate.id,
        name: candidate.name,
        slug: candidate.slug,
        one_liner: candidate.one_liner,
        industry: candidate.industry,
        batch: candidate.batch,
        stage: candidate.stage,
        small_logo_thumb_url: candidate.small_logo_thumb_url,
        website: candidate.website,
        url: candidate.url,
        similarity: Number(candidate.similarity.toFixed(4)),
      }));
  }

  const candidates = await query<SimilarCandidateRow>(`
      SELECT
        c.id,
        c.name,
        c.slug,
        c.one_liner,
        c.industry,
        c.batch,
        c.stage,
        c.small_logo_thumb_url,
        c.website,
        c.url,
        1 - (e.vector <=> @target_vector::vector(1536)) AS similarity
      FROM companies c
      INNER JOIN company_embeddings e ON e.company_id = c.id
      WHERE c.id != @id
      ORDER BY e.vector <=> @target_vector::vector(1536), c.top_company DESC, c.name ASC
      LIMIT @limit
    `, {
    id: companyId,
    target_vector: target.vector,
    limit,
  });

  return candidates
    .map((candidate) => ({
      id: candidate.id,
      name: candidate.name,
      slug: candidate.slug,
      one_liner: candidate.one_liner,
      industry: candidate.industry,
      batch: candidate.batch,
      stage: candidate.stage,
      small_logo_thumb_url: candidate.small_logo_thumb_url,
      website: candidate.website,
      url: candidate.url,
      similarity: Number(candidate.similarity.toFixed(4)),
    }));
}

export const getSimilarCompanies = unstable_cache(
  getSimilarCompaniesUncached,
  ["similar-companies-v1"],
  { revalidate: 3600, tags: ["similar-companies"] },
);
