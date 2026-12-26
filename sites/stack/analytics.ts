// Pure helpers for What Companies Use analytics, kept apart from the PostHog client so they can be tested.

export type PageType = "home" | "category" | "vendor" | "company" | "compare" | "versus" | "pricing" | "shortlist" | "find" | "my-stack" | "switches" | "method" | "agents" | "other";

/** Which kind of page a pathname is, with the public cohort filter when one is set. */
export function pageInfo(pathname: string, search = ""): { page_type: PageType; cohort?: string; compare_count?: number } {
  const [first] = pathname.split("/").filter(Boolean);
  const params = new URLSearchParams(search);
  const cohort = params.get("cohort");
  // Cohorts are a fixed vocabulary of list and sector ids ("yc", "sector:fintech"); free text is not recorded.
  const extra = cohort && /^[a-z0-9_:-]{1,60}$/.test(cohort) ? { cohort } : {};
  if (!first) return { page_type: "home", ...extra };
  if (first === "compare") return { page_type: "compare", compare_count: params.getAll("c").length };
  if (first === "versus") return { page_type: "versus", compare_count: pathname.split("/").filter(Boolean).length - 1 };
  if (first === "category" || first === "pricing" || first === "vendor" || first === "company" || first === "method" || first === "shortlist" || first === "find" || first === "my-stack" || first === "switches" || first === "agents") return { page_type: first, ...extra };
  return { page_type: "other" };
}

/** The bare domain a link leaves the site for, or null for links that stay on it. */
export function outboundDomain(href: string, siteHost: string): string | null {
  try {
    const url = new URL(href, `https://${siteHost}`);
    if (!/^https?:$/.test(url.protocol)) return null;
    const host = url.hostname.replace(/^www\./, "");
    return host === siteHost.replace(/^www\./, "") ? null : host;
  } catch {
    return null;
  }
}

/** Origin and path only: query strings and fragments never leave the browser. */
export function cleanUrl(value: string) {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "";
  }
}
