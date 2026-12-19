// Domains that belong to one business. A vendor and a company are the same
// business when their domains match, but some are indexed under different
// ones: an old domain kept by one source ("neon.tech"), a country domain
// ("zoom.us"), or a move ("fathom.video" to "fathom.ai"). Add a group only
// after checking both sites are the same company: many unrelated businesses
// share a name across domains (axiom.co and axiom.trade, convex.dev and
// convex.com).
export const DOMAIN_GROUPS: readonly (readonly string[])[] = [
  ["snowflake.com", "snowflake.net"],
  ["zoom.com", "zoom.us"],
  ["neon.com", "neon.tech"],
  ["fathom.ai", "fathom.video"],
];

/**
 * The same bare host in SQL, for a website column or parameter. The companies host index is built from
 * this exact expression, so queries must use it unchanged for Postgres to pick the index.
 */
export const HOST_OF = (sql: string) => `regexp_replace(regexp_replace(LOWER(${sql}), '^https?://(www\\.)?', ''), '[/?#:].*$', '')`;

/** A website or domain as a bare host: no scheme, www, path or port. Matches HOST_OF. */
export function bareHost(value: string) {
  return value.toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/[/?#:].*$/, "");
}

/** Every domain of the business at this website or domain, its own first. */
export function sameBusinessDomains(value: string) {
  const host = bareHost(value);
  const group = DOMAIN_GROUPS.find((domains) => domains.includes(host)) ?? [];
  return [host, ...group.filter((domain) => domain !== host)];
}
