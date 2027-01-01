import { extractUrlsFromMarkdown } from "./snapshot-utils";

export type CompanyLink = {
  label: string;
  url: string;
  kind: "website" | "yc" | "x" | "linkedin" | "github" | "other";
};

type BuildCompanyLinksInput = {
  website?: string | null;
  ycUrl?: string | null;
  snapshotWebsiteUrl?: string | null;
  contentMarkdown?: string | null;
  additionalContentMarkdown?: string | string[] | null;
  /** Checked to be the company's own. They come first, and links of the same kind found in page text are left out. */
  ownLinks?: CompanyLink[];
};

function normalizeUrl(url: string) {
  try {
    return new URL(url).toString();
  } catch {
    return null;
  }
}

function getHostname(url: string | null | undefined) {
  if (!url) {
    return "";
  }

  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** Other places a company publishes, each with its own icon. Any other site named in its text is not the company's. */
const CHANNELS: Record<string, string> = { "youtube.com": "YouTube", "discord.gg": "Discord", "discord.com": "Discord" };
// First path parts that are features of the site, or YC's own accounts from the footer of every YC profile.
const NOT_PROFILES = /^(?:ycombinator|share|intent|home|search|hashtag|i|login|signup|sponsors|features|about|watch|embed|playlist|results|sharearticle|sharing|feed|posts|pulse|jobs|marketplace|topics|orgs|apps|settings|privacy|tos|terms)$/i;

/**
 * Names a link found in page text by where it leads, or null when it adds nothing:
 * sections and inner pages of the company's own site, share buttons, founders (listed
 * with their own links further down the page) and sites that belong to someone else.
 */
function classifyUrl(url: string, canonicalWebsiteHost: string): CompanyLink | null {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.replace(/^www\./, "").toLowerCase();
    const [first, second, ...rest] = parsed.pathname.split("/").filter(Boolean);

    if (canonicalWebsiteHost && hostname === `docs.${canonicalWebsiteHost}`) {
      return { label: "Docs", url: parsed.origin, kind: "other" };
    }
    if (!first || NOT_PROFILES.test(first)) return null;

    if (hostname === "linkedin.com" || hostname.endsWith(".linkedin.com")) {
      return /^(?:company|showcase|school)$/.test(first) && second
        ? { label: "LinkedIn", url: `https://www.linkedin.com/${first}/${second}`, kind: "linkedin" } : null;
    }
    if (hostname === "x.com" || hostname === "twitter.com" || hostname === "mobile.twitter.com") {
      return second ? null : { label: "X", url: `https://x.com/${first}`, kind: "x" };
    }
    if (hostname === "github.com") {
      return rest.length ? null : { label: "GitHub", url: `https://github.com/${first}${second ? `/${second}` : ""}`, kind: "github" };
    }
    const channel = CHANNELS[hostname];
    return channel ? { label: channel, url: `${parsed.origin}${parsed.pathname}`, kind: "other" } : null;
  } catch {
    return null;
  }
}

/** Of several links of one kind, the one whose address carries the company's name, else the first on the page. */
function bestOfEach(links: CompanyLink[], canonicalWebsiteHost: string) {
  const brand = (canonicalWebsiteHost.split(".").slice(-2)[0] ?? "").replace(/[^a-z0-9]/gi, "").toLowerCase();
  const best = new Map<string, CompanyLink>();
  const carriesName = (link: CompanyLink) => brand.length >= 3 && link.url.toLowerCase().replace(/[^a-z0-9]/g, "").includes(brand);
  for (const link of links) {
    const current = best.get(link.label);
    if (!current || (!carriesName(current) && carriesName(link))) best.set(link.label, link);
  }
  return [...best.values()];
}

function dedupeLinks(links: CompanyLink[]) {
  const seen = new Set<string>();
  const unique: CompanyLink[] = [];

  for (const link of links) {
    const normalized = normalizeUrl(link.url);
    if (!normalized || seen.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    unique.push({ ...link, url: normalized });
  }

  return unique;
}

const KIND_PRIORITY: Record<CompanyLink["kind"], number> = {
  website: 0,
  yc: 1,
  linkedin: 2,
  x: 3,
  github: 4,
  other: 5,
};

export function buildCompanyLinks({
  website,
  ycUrl,
  snapshotWebsiteUrl,
  contentMarkdown,
  additionalContentMarkdown,
  ownLinks = [],
}: BuildCompanyLinksInput): CompanyLink[] {
  const canonicalWebsite = normalizeUrl(website ?? "") ?? normalizeUrl(snapshotWebsiteUrl ?? "") ?? null;
  const canonicalWebsiteHost = getHostname(canonicalWebsite);
  const markdownSources = [
    contentMarkdown,
    ...(Array.isArray(additionalContentMarkdown) ? additionalContentMarkdown : [additionalContentMarkdown]),
  ].filter((value): value is string => Boolean(value && value.trim()));
  const extractedUrls = markdownSources.flatMap((markdown) => extractUrlsFromMarkdown(markdown));

  const found = extractedUrls.map((url) => classifyUrl(url, canonicalWebsiteHost)).filter((link): link is CompanyLink => Boolean(link));
  const derived = [
    // The address says more than the word "Website".
    canonicalWebsite ? { label: canonicalWebsiteHost || "Website", url: canonicalWebsite, kind: "website" as const } : null,
    ycUrl ? { label: "YC profile", url: ycUrl, kind: "yc" as const } : null,
    ...ownLinks,
    ...bestOfEach(found, canonicalWebsiteHost).filter((link) => !ownLinks.some((own) => own.label === link.label)),
  ].filter((item): item is CompanyLink => Boolean(item));

  const unique = dedupeLinks(derived);

  return unique
    .sort((left, right) => {
      if (KIND_PRIORITY[left.kind] !== KIND_PRIORITY[right.kind]) {
        return KIND_PRIORITY[left.kind] - KIND_PRIORITY[right.kind];
      }
      const own = Number(ownLinks.some((link) => link.label === right.label)) - Number(ownLinks.some((link) => link.label === left.label));
      return own || left.label.localeCompare(right.label);
    })
    .slice(0, Math.max(8, ownLinks.length + 2));
}
