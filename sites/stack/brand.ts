// The brand lives only here, so renaming is a one-line change. The site is served at whatcompaniesuse.com.
export const BRAND = {
  name: "What Companies Use",
  tagline: "Tech stacks of leading companies, with a public source for every tool",
  description: "The databases, models, infrastructure and tools used by leading AI and technology companies, with a public source for every entry.",
};
/** Absolute origin for canonical links and the sitemap. Set SITE_URL to serve elsewhere. */
export const SITE_URL = (process.env.SITE_URL || "https://whatcompaniesuse.com").replace(/\/+$/, "");
