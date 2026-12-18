// The brand lives only here, so renaming is a one-line change. The site is served at whatcompaniesuse.com.
export const BRAND = { name: "What Companies Use", tagline: "Tech stacks of leading companies, with a public source for every tool" };
/** Absolute origin for canonical links and the sitemap. Set SITE_URL to serve elsewhere. */
export const SITE_URL = (process.env.SITE_URL || "https://whatcompaniesuse.com").replace(/\/+$/, "");
