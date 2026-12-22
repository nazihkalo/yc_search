const slugify = (name: string) => name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "company";

type Addressed = { id: number; name: string; slug?: string | null };

// A page is served at its readable slug once the worker has given it one (lib/stack/slugs.ts).
// Until then, and for /compare, the id-based token below is used; it redirects to the slug later.
export const companyHref = (company: Addressed) => `/company/${company.slug ?? companyToken(company)}`;
// Discovered companies have negative ids; "x" keeps the sign out of the URL.
export const companyToken = (company: { id: number; name: string }) => `${slugify(company.name)}-${company.id < 0 ? `x${-company.id}` : company.id}`;
export const vendorHref = (vendor: Addressed) => `/vendor/${vendor.slug ?? `${slugify(vendor.name)}-${vendor.id}`}`;

// Ids are Postgres integers, so some run to ten digits; anything larger would make the query fail.
const MAX_ID = 2_147_483_647;
export function idFromToken(token: string) {
  const match = token.match(/(?:^|-)(x?)(\d{1,10})$/);
  const id = match ? Number(match[2]) : null;
  return match && id !== null && id <= MAX_ID ? id * (match[1] ? -1 : 1) : null;
}
export const withCohort = (path: string, cohort: string) => (cohort === "all" ? path : `${path}?cohort=${encodeURIComponent(cohort)}`);
export const hostOf = (website: string | null) => {
  if (!website) return null;
  try { return new URL(/^https?:/.test(website) ? website : `https://${website}`).hostname.replace(/^www\./, ""); } catch { return null; }
};
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
export const companyTopicHref = (company: Addressed, topic: { slug: string }) => `${companyHref(company)}/${topic.slug}`;
