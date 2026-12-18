import { SITEMAP_PAGE, sitemapEntries, sitemapPart } from "../../../sitemap";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ part: string }> }) {
  const match = (await params).part.match(/^(\d{1,4})\.xml$/);
  if (!match) return new Response("Not found", { status: 404 });
  const start = Number(match[1]) * SITEMAP_PAGE;
  const entries = await sitemapEntries();
  if (start > 0 && start >= entries.length) return new Response("Not found", { status: 404 });
  return sitemapPart(entries.slice(start, start + SITEMAP_PAGE));
}
