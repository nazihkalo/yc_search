import { initializeDatabase, query, queryOne } from "./db";
import { storedImageUrl } from "./stored-images";

export type FounderExperience = {
  kind: "work" | "education";
  organization: string;
  role: string | null;
  field: string | null;
  startYear: number | null;
  endYear: number | null;
  isCurrent: boolean;
  evidenceSource: string;
  evidenceQuote: string | null;
};

export type FounderProfile = {
  id: number;
  fullName: string;
  title: string | null;
  currentPosition: string | null;
  bio: string | null;
  isActive: boolean;
  headshotUrl: string | null;
  linkedinUrl: string | null;
  twitterUrl: string | null;
  githubUrl: string | null;
  personalSiteUrl: string | null;
  summary: string | null;
  notable: string[];
  backgroundModel: string | null;
  backgroundFetchedAt: string | null;
  experiences: FounderExperience[];
  company: {
    id: number;
    name: string;
    slug: string | null;
    logoUrl: string | null;
    oneLiner: string | null;
    batch: string | null;
    location: string | null;
    industry: string | null;
    status: string | null;
    ycUrl: string | null;
    website: string | null;
    partner: { name: string; headshotUrl: string | null } | null;
  };
  cofounders: Array<{ id: number; fullName: string; title: string | null; headshotUrl: string | null; isActive: boolean }>;
  otherCompanies: Array<{ founderId: number; companyId: number; name: string; batch: string | null; title: string | null; isActive: boolean }>;
  github: { username: string; followers: number | null; publicRepos: number | null; bio: string | null } | null;
  launches: Array<{ title: string; tagline: string | null; url: string | null; publishedAt: string | null; voteCount: number | null }>;
};

type FounderRow = {
  id: number;
  company_id: number;
  full_name: string;
  title: string | null;
  current_position: string | null;
  bio: string | null;
  is_active: boolean;
  headshot_key: string | null;
  image_url: string | null;
  linkedin_url: string | null;
  twitter_url: string | null;
  github_url: string | null;
  personal_site_url: string | null;
  background: unknown;
  background_model: string | null;
  background_fetched_at: string | null;
  yc_user_id: number | null;
  company_name: string;
  slug: string | null;
  small_logo_thumb_url: string | null;
  one_liner: string | null;
  batch: string | null;
  all_locations: string | null;
  industry: string | null;
  status: string | null;
  url: string | null;
  website: string | null;
  partner_name: string | null;
  partner_headshot_key: string | null;
  github_username: string | null;
  followers: number | null;
  public_repos: number | null;
  github_bio: string | null;
};

/** Headshot for a founder row: stored YC photo, else an explicit image URL, else the GitHub avatar. */
export function founderHeadshotUrl(row: { headshot_key?: string | null; image_url?: string | null; github_url?: string | null }) {
  const stored = storedImageUrl(row.headshot_key);
  if (stored) return stored;
  if (row.image_url) return row.image_url;
  const match = row.github_url?.match(/github\.com\/([^/?#]+)/i);
  return match ? `https://github.com/${match[1]}.png?size=160` : null;
}

export async function getFounderProfile(founderId: number): Promise<FounderProfile | null> {
  await initializeDatabase();
  const row = await queryOne<FounderRow>(
    `
      SELECT f.id, f.company_id, f.full_name, f.title, f.current_position, f.bio, f.is_active, f.headshot_key, f.image_url,
        f.linkedin_url, f.twitter_url, f.github_url, f.personal_site_url, f.background, f.background_model,
        f.background_fetched_at, f.yc_user_id,
        c.name AS company_name, c.slug, c.small_logo_thumb_url, c.one_liner, c.batch, c.all_locations, c.industry,
        c.status, c.url, c.website,
        p.full_name AS partner_name, p.headshot_key AS partner_headshot_key,
        g.github_username, g.followers, g.public_repos, g.bio AS github_bio
      FROM founders f
      JOIN companies c ON c.id = f.company_id
      LEFT JOIN yc_partners p ON p.id = c.yc_partner_id
      LEFT JOIN founder_github g ON g.founder_id = f.id
      WHERE f.id = @id
    `,
    { id: founderId },
  );
  if (!row) return null;

  const [experiences, cofounders, otherCompanies, launches] = await Promise.all([
    query<{
      kind: "work" | "education";
      organization: string;
      role: string | null;
      field: string | null;
      start_year: number | null;
      end_year: number | null;
      is_current: boolean;
      evidence_source: string;
      evidence_quote: string | null;
    }>(
      `SELECT kind, organization, role, field, start_year, end_year, is_current, evidence_source, evidence_quote
       FROM founder_experiences WHERE founder_id = @id ORDER BY is_current DESC, position ASC`,
      { id: founderId },
    ),
    query<{ id: number; full_name: string; title: string | null; headshot_key: string | null; image_url: string | null; github_url: string | null; is_active: boolean }>(
      `SELECT id, full_name, title, headshot_key, image_url, github_url, is_active FROM founders
       WHERE company_id = @company_id AND id <> @id ORDER BY is_active DESC, id ASC`,
      { company_id: row.company_id, id: founderId },
    ),
    row.yc_user_id
      ? query<{ founder_id: number; company_id: number; name: string; batch: string | null; title: string | null; is_active: boolean }>(
          `SELECT f.id AS founder_id, c.id AS company_id, c.name, c.batch, f.title, f.is_active
           FROM founders f JOIN companies c ON c.id = f.company_id
           WHERE f.yc_user_id = @yc_user_id AND f.id <> @id ORDER BY c.id DESC`,
          { yc_user_id: row.yc_user_id, id: founderId },
        )
      : Promise.resolve([]),
    query<{ title: string; tagline: string | null; url: string | null; published_at: string | null; vote_count: number | null }>(
      `SELECT title, tagline, url, published_at, vote_count FROM company_launches
       WHERE company_id = @company_id ORDER BY published_at DESC NULLS LAST LIMIT 5`,
      { company_id: row.company_id },
    ),
  ]);

  const background = row.background && typeof row.background === "object" ? (row.background as Record<string, unknown>) : {};
  const notable = Array.isArray(background.notable_activities)
    ? background.notable_activities.filter((value): value is string => typeof value === "string")
    : [];

  return {
    id: Number(row.id),
    fullName: row.full_name,
    title: row.title,
    currentPosition: row.current_position,
    bio: row.bio,
    isActive: row.is_active,
    headshotUrl: founderHeadshotUrl(row),
    linkedinUrl: row.linkedin_url || null,
    twitterUrl: row.twitter_url || null,
    githubUrl: row.github_url || null,
    personalSiteUrl: row.personal_site_url || null,
    summary: typeof background.summary === "string" ? background.summary : null,
    notable,
    backgroundModel: row.background_model,
    backgroundFetchedAt: row.background_fetched_at,
    experiences: experiences.map((entry) => ({
      kind: entry.kind,
      organization: entry.organization,
      role: entry.role,
      field: entry.field,
      startYear: entry.start_year,
      endYear: entry.end_year,
      isCurrent: entry.is_current,
      evidenceSource: entry.evidence_source,
      evidenceQuote: entry.evidence_quote,
    })),
    company: {
      id: Number(row.company_id),
      name: row.company_name,
      slug: row.slug,
      logoUrl: row.small_logo_thumb_url,
      oneLiner: row.one_liner,
      batch: row.batch,
      location: row.all_locations,
      industry: row.industry,
      status: row.status,
      ycUrl: row.url,
      website: row.website,
      partner: row.partner_name ? { name: row.partner_name, headshotUrl: storedImageUrl(row.partner_headshot_key) } : null,
    },
    cofounders: cofounders.map((entry) => ({
      id: Number(entry.id),
      fullName: entry.full_name,
      title: entry.title,
      headshotUrl: founderHeadshotUrl(entry),
      isActive: entry.is_active,
    })),
    otherCompanies: otherCompanies.map((entry) => ({
      founderId: Number(entry.founder_id),
      companyId: Number(entry.company_id),
      name: entry.name,
      batch: entry.batch,
      title: entry.title,
      isActive: entry.is_active,
    })),
    github: row.github_username
      ? { username: row.github_username, followers: row.followers, publicRepos: row.public_repos, bio: row.github_bio }
      : null,
    launches: launches.map((launch) => ({
      title: launch.title,
      tagline: launch.tagline,
      url: launch.url,
      publishedAt: launch.published_at,
      voteCount: launch.vote_count,
    })),
  };
}
