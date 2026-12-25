import { companyFounded, companyFunding, foundedLabel } from "../company-facts";
import { looksLikePageCode } from "../page-code";
import { HOST_OF } from "./domains";

// What a business says about itself, shown above the evidence on company and tool pages.
// Every part is optional: a fact nobody published is left out, never guessed.

export type AboutRow = {
  name: string; one_liner: string | null; long_description: string | null; site_description: string | null;
  founded_year: number | null; founded_year_estimate: number | null; founded_year_estimate_source: string | null; site_founded_year: number | null;
  location: string | null; team_size: number | null; funding: string | null; site_funding_total_usd: number | null;
  linkedin_url: string | null; x_url: string | null; github_url: string | null; youtube_url: string | null; careers_url: string | null;
};
export type About = { description: string | null; foundedYear: number | null; facts: { label: string; value: string }[]; links: { label: string; url: string }[] };

/** Needs `companies c`; ABOUT_JOINS adds the rest. */
export const ABOUT_COLUMNS = `COALESCE(NULLIF(c.one_liner, ''), split_part(p.description, ' | ', 1)) AS one_liner, c.long_description, s.description AS site_description,
  c.founded_year, c.founded_year_estimate, c.founded_year_estimate_source, s.founded_year AS site_founded_year,
  COALESCE(NULLIF(c.all_locations, ''), s.location) AS location, c.team_size, c.funding, c.site_funding_total_usd::float8 AS site_funding_total_usd,
  s.linkedin_url, s.x_url, s.github_url, s.youtube_url, s.careers_url`;
export const ABOUT_JOINS = "LEFT JOIN stack_company_profiles p ON p.company_id = c.id LEFT JOIN company_site_profiles s ON s.company_id = c.id";
/** Companies at a tool's own domains, the best documented first. */
export const MAKERS_SQL = `SELECT c.name, ${ABOUT_COLUMNS} FROM companies c ${ABOUT_JOINS} WHERE ${HOST_OF("c.website")} = ANY(string_to_array(@domains, ','))
  ORDER BY (SELECT COUNT(DISTINCT vendor_id) FROM stack_edges e WHERE e.company_id = c.id) DESC, c.id LIMIT 5`;

const squash = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** A company at a tool's domain can be one the vendor bought, or one listed under a directory page there. Its name must agree too. */
export function makerOf<T extends { name: string }>(tool: string, companies: T[]): T | null {
  const wanted = squash(tool);
  return companies.find(({ name }) => {
    const found = squash(name);
    return Boolean(wanted && found) && (found.includes(wanted) || wanted.includes(found));
  }) ?? null;
}

const MAX_TEXT = 280;
/** Whole sentences up to the limit, else a cut at a word. */
export function clip(text: string, max = MAX_TEXT) {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const end = Math.max(...[...flat.slice(0, max + 1).matchAll(/[.!?](?= )/g)].map((match) => match.index + 1), 0);
  return end >= 40 ? flat.slice(0, end) : `${flat.slice(0, max).replace(/[\s,;:]+\S*$/, "")}…`;
}

const sentence = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

const MAX_TAGLINE = 100;
/** A tagline, then the longer text. When both are full descriptions they tend to say the same thing, so only the longer source is kept. */
export function describe(row: Pick<AboutRow, "one_liner" | "long_description" | "site_description">): string | null {
  const [short, long] = [row.one_liner, row.site_description || row.long_description].map((text) => (text?.trim() && !looksLikePageCode(text) ? clip(text) : ""));
  if (!short || !long) return short || long ? sentence(short || long) : null;
  const [a, b] = [squash(short), squash(long)];
  if (a.includes(b)) return sentence(short);
  return b.includes(a) || short.length > MAX_TAGLINE ? sentence(long) : `${sentence(short)} ${sentence(long)}`;
}

function place(location: string) {
  const places = location.split(";").map((part) => part.trim()).filter(Boolean);
  return places.length > 2 ? `${places.slice(0, 2).join("; ")} and ${places.length - 2} more` : places.join("; ");
}

export function aboutOf(row: AboutRow): About {
  const founded = companyFounded(row);
  const facts = [
    { label: "Founded", value: founded && foundedLabel(founded) },
    { label: "Location", value: row.location && place(row.location) },
    { label: "Team", value: row.team_size ? `${row.team_size.toLocaleString("en-US")} ${row.team_size === 1 ? "person" : "people"}` : null },
    { label: "Funding", value: companyFunding(row) },
  ].filter((fact): fact is { label: string; value: string } => Boolean(fact.value));
  const links = [
    { label: "LinkedIn", url: row.linkedin_url }, { label: "X", url: row.x_url }, { label: "GitHub", url: row.github_url },
    { label: "YouTube", url: row.youtube_url }, { label: "Careers", url: row.careers_url },
  ].filter((link): link is { label: string; url: string } => /^https?:\/\//.test(link.url ?? ""));
  return { description: describe(row), foundedYear: founded && !founded.approximate ? founded.year : null, facts, links };
}
