import { execute, withTransaction } from "../db";
import { nameKey, type companyResolver } from "./extract";
import { companyDomain } from "../company-discovery/extract";

// A company writing on its own site about a tool it runs, such as an
// engineering post. Kept by hand, one entry per post and tool: the quote is a
// sentence copied from the post, and `checked` is the day it was read.
// The post must be served from the company's own domain, which is what makes
// it the company's own word; a vendor's account of the same work is a customer
// story and is read from the vendor instead.
export type CompanyPost = {
  company: string;
  /** The company's own domain, as its website gives it. The post is on it or a subdomain of it. */
  domain: string;
  /** A tool in lib/stack/providers.ts, by its name there. */
  tool: string;
  url: string;
  quote: string;
  checked: string;
};

export const COMPANY_POSTS: CompanyPost[] = [
  {
    company: "OpenAI", domain: "openai.com", tool: "PostgreSQL", url: "https://openai.com/index/scaling-postgresql/", checked: "2026-12-22",
    quote: "For years, PostgreSQL has been one of the most critical, under-the-hood data systems powering core products like ChatGPT and OpenAI’s API.",
  },
];

/**
 * Replaces the stored posts with the list above, each tied to its company the
 * way a customer story is: by its domain, and only when one indexed company has it.
 * An entry whose company is not indexed is kept unlinked and counts nowhere.
 */
export async function syncCompanyPosts(tools: Map<string, number>, resolve: ReturnType<typeof companyResolver>, posts = COMPANY_POSTS) {
  let linked = 0;
  await withTransaction(async (client) => {
    await execute("DELETE FROM stack_company_posts", {}, client);
    for (const post of posts) {
      const vendorId = tools.get(post.tool);
      if (!vendorId) throw new Error(`Company post names ${post.tool}, which is not in the provider registry`);
      const match = resolve({ kind: "case_study", key: nameKey(post.company), domain: companyDomain(post.domain) });
      if (match.companyId) linked += 1;
      await execute(`INSERT INTO stack_company_posts (company_id, company_domain, vendor_id, evidence_url, evidence_text, checked_at)
        VALUES (@company, @domain, @vendor, @url, @quote, @checked::date)`,
      { company: match.companyId, domain: post.domain, vendor: vendorId, url: post.url, quote: post.quote, checked: post.checked }, client);
    }
  });
  return { posts: posts.length, linked };
}
