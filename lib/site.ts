/**
 * The public origin used for canonical links, the sitemap and JSON-LD.
 * Pinned to the production domain so the Railway hostname never becomes canonical.
 */
export const SITE_URL = (process.env.SITE_URL || "https://ycsearch.com").replace(/\/+$/, "");

export const SITE_NAME = "YC Search";

export function absoluteUrl(path: string) {
  return `${SITE_URL}${path.startsWith("/") ? path : `/${path}`}`;
}

/** Trims text to a meta description length on a word boundary. */
export function metaDescription(text: string | null | undefined, max = 160) {
  const clean = (text ?? "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max * 0.6))}…`;
}

/** Serialises JSON-LD safely for a <script> tag. */
export function jsonLd(data: unknown) {
  return { __html: JSON.stringify(data).replace(/</g, "\\u003c") };
}
