import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

import { closeDb, getDb, initializeDatabase } from "../lib/db";
import { parseRobots } from "../lib/stack/crawl";
import { caseSlug, cleanName, companyResolver, customerSiteFromStory, extractCustomers, nameFromSlug, nameKey } from "../lib/stack/extract";
import { createServer, type Server } from "node:http";
import { crawlProviderIndex, crawlStory, promoteCustomers, resolveEvidence, storedProvider, syncProviders } from "../lib/stack/ingest-customers";
import { addVendor, crawlHealth, discoverVendors, expandGraph, forceDue, retryProbes, runJob, scheduleJobs } from "../lib/stack/jobs";
import { classifyCompanies, classifySectors, descriptionFromHtml } from "../lib/stack/sectors";
import { getCohorts, getStack, getVendor, validCohort } from "../lib/stack/queries";
import { overrideCompany, queueIdentityChecks, resolveCompanies } from "../lib/stack/identity";
import { mergeDuplicateVendors, nameParts, overrideVendor, planMerges, type MergeVendor } from "../lib/stack/merge";
import { PROBE_VERSION, linkedCustomerPages, probeCustomerPages, scoreCustomerPage } from "../lib/stack/probe";
import { extractHomepageLogos } from "../lib/stack/extract";
import { ALSO, alternativesTo, categoriesOf, inCategory, sharedCategory } from "../lib/stack/also";
import { getPricingCounts } from "../lib/stack/pricing/queries";
import { FOUND_NAMES, FOUND_TOOLS } from "../lib/stack/found-tools";
import { claim, complete, enqueue, fail, renew } from "../lib/stack/queue";
import { COMPANY_SOURCES, dedupeMembers, websiteFromDetail } from "../lib/stack/portfolios";
import { getCategoryCounts, getCompany, getCompanyTags, getSitemapRows, getVendorCompanyRows, getVendors, resolveAddress, searchGraph } from "../lib/stack/queries";
import { assignSlugs } from "../lib/stack/slugs";
import { closeCorrection, DAILY_LIMIT, listCorrections, saveCorrection } from "../lib/stack/corrections";
import { strengthOf } from "../lib/stack/freshness";
import { findCompanies, getNeighbourTools, getShortlist, getKeptRates, getSharedTools, getSwitches, getToolComparison, getToolMap, getToolsByToken, smartSearch } from "../lib/stack/tool-queries";
import { COMPANY_POSTS, syncCompanyPosts } from "../lib/stack/company-posts";
import { PROVIDERS } from "../lib/stack/providers";
import { indexedCompanies } from "../lib/stack/identity";
import { idFromToken } from "../sites/stack/links";

const companies = [
  { id: 1, name: "Notion", website: "https://www.notion.so" },
  { id: 2, name: "Mercury", website: "https://mercury.com" },
  { id: 3, name: "Mercury", website: "https://mercury.ai" },
  { id: 4, name: "Meta", website: "https://getmeta.ai" },
  { id: 5, name: "Pylon", website: "https://usepylon.com/?utm_source=x" },
];

test("a customer is linked only on a confirmed domain or an owned, unique name", () => {
  const resolve = companyResolver(companies);
  assert.deepEqual(resolve({ kind: "case_study", key: "anything", domain: "notion.so" }), { companyId: 1, resolution: "domain", confidence: 0.95 });
  assert.equal(resolve({ kind: "logo", key: "notion", domain: null }).companyId, 1);
  // Two companies share the name, so neither is chosen.
  assert.equal(resolve({ kind: "logo", key: "mercury", domain: null }).resolution, "ambiguous_name");
  // A startup called Meta at getmeta.ai must not absorb Meta's logo.
  assert.deepEqual(resolve({ kind: "logo", key: "meta", domain: null }), { companyId: null, resolution: "unconfirmed_name", confidence: 0 });
  assert.equal(resolve({ kind: "logo", key: "pylon", domain: null }).resolution, "unconfirmed_name");
  assert.equal(resolve({ kind: "case_study", key: "pylon", domain: "usepylon.com" }).companyId, 5);
  // A story that names another domain is never matched by name instead.
  assert.equal(resolve({ kind: "case_study", key: "notion", domain: "notion.vc" }).resolution, "not_indexed");
  assert.ok(resolve({ kind: "case_study", key: "notion", domain: null }).confidence > resolve({ kind: "logo", key: "notion", domain: null }).confidence);
});

test("customer pages yield stories and logos but not page chrome or the vendor itself", () => {
  const html = `<html><body><header><img alt="Acme logo" src="/acme.svg"></header><nav><a href="/customers/navlink">Nav</a></nav><main>
    <a href="/customers/notion"><img alt="Notion logo" src="/l/notion.svg">Notion ships search</a>
    <a href="/customers/how-ramp-cut-costs">Read</a><a href="/customers/">All</a><a href="/customers/page/2">Next</a><a href="https://other.com/customers/zed">Zed</a>
    <img alt="Linear" src="/logos/linear.svg"><img alt="" src="/img/customer-logos/open-ai-white.svg"><img alt="Acme" src="/acme.svg"><img alt="Quote" src="/q.svg">
    <img alt="" src="/hero/6a3192c4bb7de877b006262a_photo.jpg"></main><footer><img alt="Globex logo"></footer></body></html>`;
  const { stories, logos } = extractCustomers(html, "https://acme.dev/customers", "/customers/", "Acme");
  assert.deepEqual(stories.map((story) => [story.slug, story.name]), [["notion", "Notion"], ["how-ramp-cut-costs", null]]);
  assert.deepEqual(logos.map((logo) => logo.name).sort(), ["Linear", "Notion", "open ai"]);
});

test("names are cleaned and narrative slugs are not mistaken for company names", () => {
  assert.equal(cleanName("Capital One Logo"), "Capital One");
  assert.equal(cleanName("Weights &amp; Biases logo"), "Weights & Biases");
  for (const junk of ["logo", "G2 Stars", "SOC 2 Type II certified", "x", "A very long sentence that describes a photograph of people"]) assert.equal(cleanName(junk), null);
  assert.equal(nameFromSlug("ai21-labs"), "Ai21 Labs");
  for (const slug of ["how-notion-uses-acme", "attentive-migrates-temporal-cloud", "vercel-relies-on-tinybird-to-power-analytics"]) assert.equal(nameFromSlug(slug), null);
  assert.equal(caseSlug(new URL("https://a.dev/customers/category/ai"), "/customers/"), null);
  assert.equal(caseSlug(new URL("https://a.dev/blog/x"), "/customers/"), null);
  assert.equal(nameKey("Condé Nast"), "condenast");
});

test("a story's customer site must be named in its slug", () => {
  const page = (links: string) => `<html><head><title>How Rippling went AI native | Acme</title></head><body>${links}</body></html>`;
  const story = "https://acme.dev/blog/how-rippling-went-ai-native";
  const found = customerSiteFromStory(page('<a href="https://www.rippling.com/">Rippling</a><a href="https://partner.io">Partner</a><a href="https://twitter.com/rippling">X</a>'), story, "how-rippling-went-ai-native");
  assert.deepEqual(found, { domain: "rippling.com", title: "How Rippling went AI native | Acme" });
  assert.equal(customerSiteFromStory(page('<a href="https://partner.io">Partner</a><a href="https://acme.dev/x">Us</a>'), story, "how-rippling-went-ai-native").domain, null);
  // Prefixes such as "use" are ignored when matching, yet the real domain is kept.
  assert.equal(customerSiteFromStory(page('<a href="https://usepylon.com">Pylon</a>'), "https://acme.dev/customers/pylon", "pylon").domain, "usepylon.com");
  assert.equal(customerSiteFromStory(page('<a href="https://ai.com">x</a>'), "https://acme.dev/customers/openai", "openai").domain, null);
});

test("robots rules use the longest match and block when a path is disallowed", () => {
  const rules = parseRobots("User-agent: *\nDisallow: /private\nAllow: /private/customers\nDisallow: /*.pdf$\nSitemap: https://a.dev/s.xml\n\nUser-agent: GPTBot\nDisallow: /");
  assert.equal(rules.allowed("/customers/notion"), true);
  assert.equal(rules.allowed("/private/x"), false);
  assert.equal(rules.allowed("/private/customers/x"), true);
  assert.equal(rules.allowed("/files/a.pdf"), false);
  assert.deepEqual(rules.sitemaps, ["https://a.dev/s.xml"]);
  assert.equal(parseRobots("User-agent: *\nDisallow: /").allowed("/customers"), false);
  assert.equal(parseRobots("").allowed("/anything"), true);
});

test("portfolio parsers read names with websites and refuse a guessed website", () => {
  const source = (id: string) => COMPANY_SOURCES.find((item) => item.id === id)!;
  assert.deepEqual(source("khosla").parse('<a class="company-card-wrapper" href="https://www.cognition.ai/x"><div class="back-company-title">Cognition</div></a><a class="company-card-wrapper" href="https://www.linkedin.com/company/y"><div class="back-company-title">Y</div></a>', "https://www.khoslaventures.com/portfolio"),
    [{ name: "Cognition", website: "https://www.cognition.ai", detailUrl: null, rank: null }, { name: "Y", website: null, detailUrl: null, rank: null }]);
  assert.deepEqual(source("forbes_cloud100").parse('x"dataRows":[{"organizationName":"Open [AI]","webSite":"http://openai.com","rank":1,"n":{"a":["]"]}},{"organizationName":"Lambda","rank":2}],"y":1', ""),
    [{ name: "Open [AI]", website: "http://openai.com", detailUrl: null, rank: 1 }, { name: "Lambda", website: null, detailUrl: null, rank: 2 }]);
  assert.equal(source("usv").parse('<a href="/portfolio/company/mongodb"><img alt="MongoDB logo"></a><a href="/portfolio/">All</a><a href="https://x.com/portfolio/company/z">Z</a>', "https://www.usv.com/companies/")[0].detailUrl, "https://www.usv.com/portfolio/company/mongodb");
  assert.equal(dedupeMembers([{ name: "Acme", website: null, rank: null, detailUrl: null }, { name: "ACME", website: "https://acme.dev", rank: null, detailUrl: null }])[0].website, "https://acme.dev");
  const detail = '<a href="https://jobs.fund.com">Jobs</a><a href="https://twitter.com/abnormal">X</a><a href="https://abnormal.ai/">site</a>';
  assert.equal(websiteFromDetail(detail, "https://fund.com/portfolio/abnormal-ai", "Abnormal AI"), "https://abnormal.ai");
  assert.equal(websiteFromDetail('<a href="https://press.example.org/story">Press</a>', "https://fund.com/portfolio/acme", "Acme"), null);
});

test("each company post is on the company's own site, names a registry tool and quotes it", () => {
  for (const post of COMPANY_POSTS) {
    const provider = PROVIDERS.find((item) => item.name === post.tool);
    assert.ok(provider, `${post.tool} is not in the registry`);
    const host = new URL(post.url).hostname.replace(/^www\./, "");
    assert.ok(host === post.domain || host.endsWith(`.${post.domain}`), `${post.url} is not on ${post.domain}`);
    assert.ok([provider.name, ...(provider.aliases ?? [])].some((name) => post.quote.includes(name)), `the quote for ${post.url} does not name ${post.tool}`);
    assert.match(post.checked, /^\d{4}-\d{2}-\d{2}$/);
  }
});

const databaseUrl = process.env.STACK_TEST_DATABASE_URL;
const dbTest = databaseUrl ? test : test.skip;
const schema = `stack_test_${randomUUID().replace(/-/g, "")}`;
let admin: Pool | undefined;
before(async () => {
  if (!databaseUrl) return;
  admin = new Pool({ connectionString: databaseUrl });
  await admin.query(`CREATE SCHEMA ${schema}`);
  const url = new URL(databaseUrl); url.searchParams.set("options", `-c search_path=${schema}`);
  process.env.DATABASE_URL = url.href;
  await initializeDatabase();
});
beforeEach(async () => {
  if (databaseUrl) await getDb().query("TRUNCATE companies, vendors, company_list_sources, company_list_documents, company_list_memberships, stack_jobs, stack_domains, stack_slugs, stack_corrections RESTART IDENTITY CASCADE");
});
after(async () => { if (!admin) return; await closeDb(); await admin.query(`DROP SCHEMA ${schema} CASCADE`); await admin.end(); });

dbTest("both evidence streams form one graph, and well-evidenced customers join the index", async () => {
  const db = getDb();
  await db.query(`INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'Notion', 'https://www.notion.so', 'yc'), (2, 'Pylon', 'https://usepylon.com', 'yc')`);
  const ids = await syncProviders();
  const [pinecone, modal, stripe] = ["Pinecone", "Modal", "Stripe"].map((name) => ids.get(name)!);
  // A pre-existing vendor row from trust-page crawling is reused, not duplicated.
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM vendors WHERE normalized_name = 'pinecone'")).rows[0].n, 1);
  await db.query(`INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type, evidence_snippet)
    VALUES (1, $1, 'Stripe', 'subprocessor', 0.9, 'https://notion.so/subprocessors', 'crawl4ai_trust', 'Stripe | payments'),
           (1, $2, 'Modal', 'inferred_technology', 0.4, 'https://notion.so/blog', 'crawl4ai_trust', 'modal dialog')`, [stripe, modal]);
  const evidence = (vendor: number, kind: string, name: string, domain: string | null, url: string) => db.query(
    `INSERT INTO stack_customer_evidence (vendor_id, kind, evidence_url, customer_key, customer_name, customer_domain, evidence_text) VALUES ($1, $2, $3, $4, $5, $6, 'text')`,
    [vendor, kind, url, nameKey(name), name, domain]);
  await evidence(pinecone, "case_study", "Notion", "notion.so", "https://pinecone.io/customers/notion");
  await evidence(pinecone, "logo", "Pylon", null, "https://pinecone.io/customers");
  await evidence(pinecone, "case_study", "Zoominfo", "zoominfo.com", "https://pinecone.io/customers/zoominfo");
  await evidence(modal, "logo", "ZoomInfo", null, "https://modal.com/customers");
  await evidence(modal, "case_study", "Lonely", "lonely.dev", "https://modal.com/customers/lonely");

  assert.deepEqual(await resolveEvidence(), { evidence: 5, changed: 5 });
  assert.deepEqual(await promoteCustomers(2), { promoted: 1 });
  await resolveEvidence();
  const rows = (await db.query("SELECT customer_name, resolution, company_id FROM stack_customer_evidence ORDER BY id")).rows;
  assert.deepEqual(rows.map((row) => row.resolution), ["domain", "unconfirmed_name", "domain", "name", "not_indexed"]);
  assert.equal(rows[2].company_id, rows[3].company_id);
  assert.ok(rows[2].company_id < 0);
  // One vendor's word is not enough to create a company.
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM companies WHERE website LIKE '%lonely%'")).rows[0].n, 0);

  const notion = await getCompany(1);
  assert.deepEqual(notion!.stack.map((tool) => [tool.name, tool.evidence.map((item) => item.kind)]), [["Pinecone", ["case_study"]], ["Stripe", ["subprocessor"]]]);
  assert.deepEqual((await getVendors("all", "vector-databases")).map((vendor) => [vendor.name, vendor.companies]), [["Pinecone", 2]]);
  assert.deepEqual((await getVendors("yc", "vector-databases")).map((vendor) => vendor.companies), [1]);
  assert.deepEqual((await getVendors("vendor_stories")).map((vendor) => vendor.name).sort(), ["Modal", "Pinecone"]);
  assert.deepEqual((await searchGraph("pine")).map((hit) => [hit.type, hit.name]), [["vendor", "Pinecone"]]);
  assert.deepEqual(await searchGraph("100%_"), []);
  // A search can be narrowed to tools or to companies, and a tool hit carries its category.
  assert.deepEqual((await searchGraph("pine", "vendor")).map((hit) => [hit.name, hit.category]), [["Pinecone", "vector-databases"]]);
  assert.deepEqual(await searchGraph("pine", "company"), []);
  assert.deepEqual((await searchGraph("notion")).map((hit) => hit.type), ["company"]);
  assert.equal((await getCategoryCounts()).get("vector-databases"), 1);
  // A vendor's companies can be filtered by the lists they are on.
  const tagged = await getCompanyTags(pinecone);
  assert.deepEqual(tagged.byCompany.get(1), ["yc"]);
  assert.deepEqual(tagged.tags.find((tag) => tag.id === "yc"), { id: "yc", label: "Y Combinator", kind: "list", companies: 1 });
  // The rows a vendor page loads later are the page's own list, in the same order and with the same filters.
  const listed = (await getVendor(pinecone))!.companies;
  const later = await getVendorCompanyRows(pinecone);
  assert.deepEqual(later.map((row) => row.id), listed.map((company) => company.id));
  const { seenAt } = listed.find((company) => company.id === 1)!.evidence[0];
  assert.deepEqual(later.find((row) => row.id === 1), { id: 1, name: "Notion", slug: listed.find((company) => company.id === 1)!.slug, website: "https://www.notion.so", one_liner: null, tags: ["yc"],
    evidence: [{ kind: "case_study", url: "https://pinecone.io/customers/notion", text: "text", seenAt }] });
  // Page code stored as evidence keeps its source link but is never shown or sent.
  await db.query(`UPDATE stack_customer_evidence SET evidence_text = '"}},"integrations":{"posthog":{"apiKey":"phc_example"}},"styling":{"latex":true}' WHERE vendor_id = $1 AND customer_name = 'Notion'`, [pinecone]);
  assert.deepEqual((await getVendorCompanyRows(pinecone)).find((row) => row.id === 1)!.evidence,
    [{ kind: "case_study", url: "https://pinecone.io/customers/notion", text: null, seenAt }]);
});

dbTest("PostgreSQL found on trust pages is an application database, under either spelling", async () => {
  const db = getDb();
  await db.query(`INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'OpenAI', 'https://openai.com', 'yc')`);
  // As the trust-page pipeline stores them: the shared seed files PostgreSQL under "infrastructure", which has no site category.
  const rows = (await db.query(`INSERT INTO vendors (canonical_name, normalized_name, domain, category) VALUES ('PostgreSQL', 'postgresql', 'postgresql.org', 'infrastructure'), ('Postgres', 'postgres', NULL, 'infrastructure') RETURNING id`)).rows;
  await db.query(`INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type, evidence_snippet)
    VALUES (1, $1, 'PostgreSQL', 'subprocessor', 0.9, 'https://openai.com/subprocessors', 'crawl4ai_trust', 'PostgreSQL | database')`, [rows[0].id]);
  const ids = await syncProviders();
  assert.equal(ids.get("PostgreSQL"), Number(rows[0].id));
  assert.deepEqual((await db.query("SELECT stack_category FROM vendors ORDER BY id")).rows.slice(0, 2).map((row) => row.stack_category), ["app-db", "app-db"]);
  assert.deepEqual((await getVendors("all", "app-db")).map((vendor) => [vendor.name, vendor.companies]), [["PostgreSQL", 1]]);
});

dbTest("a company's own post becomes an edge once the company is indexed, and leaves with its entry", async () => {
  const db = getDb();
  const tools = await syncProviders();
  const post = { company: "OpenAI", domain: "openai.com", tool: "PostgreSQL", url: "https://openai.com/index/scaling-postgresql/", quote: "PostgreSQL powers ChatGPT.", checked: "2026-12-22" };
  const resolver = async () => companyResolver(await indexedCompanies());
  assert.deepEqual(await syncCompanyPosts(tools, await resolver(), [post]), { posts: 1, linked: 0 });
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM stack_edges WHERE kind = 'company_post'")).rows[0].n, 0);
  await db.query(`INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'OpenAI', 'https://openai.com', 'yc')`);
  assert.deepEqual(await syncCompanyPosts(tools, await resolver(), [post]), { posts: 1, linked: 1 });
  const openai = await getCompany(1);
  assert.deepEqual(openai!.stack.map((tool) => [tool.name, tool.evidence.map((item) => [item.kind, item.url])]), [["PostgreSQL", [["company_post", post.url]]]]);
  assert.equal(new Date(openai!.stack[0].evidence[0].seenAt).toISOString().slice(0, 10), "2026-12-22");
  await assert.rejects(syncCompanyPosts(tools, await resolver(), [{ ...post, tool: "Nope" }]), /not in the provider registry/);
  assert.deepEqual(await syncCompanyPosts(tools, await resolver(), []), { posts: 0, linked: 0 });
  assert.equal((await getCompany(1))!.stack.length, 0);
});

dbTest("company and tool pages show what the business says about itself", async () => {
  const db = getDb();
  await syncProviders();
  await db.query(`INSERT INTO companies (id, name, website, source_kind, one_liner, founded_year_estimate, founded_year_estimate_source) VALUES (1, 'Ionic Security', 'https://twilio.com', 'yc', 'Data security', 2011, 'wikidata'), (2, 'Datadog', 'https://www.datadoghq.com/', 'yc', NULL, 2010, 'wikidata')`);
  await db.query(`INSERT INTO company_site_profiles (company_id, description, location, linkedin_url, next_check_at) VALUES (2, 'See metrics in one place.', 'New York', 'https://www.linkedin.com/company/datadog', NOW())`);
  const vendor = async (name: string) => getVendor(Number((await db.query("SELECT id FROM vendors WHERE canonical_name = $1", [name])).rows[0].id));
  const datadog = (await getCompany(2))!.about;
  assert.equal(datadog.description, "See metrics in one place.");
  assert.deepEqual(datadog.facts, [{ label: "Founded", value: "2010" }, { label: "Location", value: "New York" }]);
  assert.deepEqual((await vendor("Datadog"))!.about, datadog);
  assert.equal((await vendor("Twilio"))!.about, null);
});

dbTest("every page gets a readable address that is never reused, and old addresses redirect", async () => {
  const db = getDb();
  await db.query(`INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'Mercury', 'https://mercury.com', 'yc'), (2, 'Mercury', 'https://mercury.ai', 'yc'), (3, 'Lonely', 'https://lonely.dev', 'yc')`);
  const stripe = (await syncProviders()).get("Stripe")!;
  await db.query(`INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type, evidence_snippet)
    VALUES (1, $1, 'Stripe', 'subprocessor', 0.9, 'https://mercury.com/sub', 'crawl4ai_trust', 'Stripe'), (2, $1, 'Stripe', 'subprocessor', 0.9, 'https://mercury.ai/sub', 'crawl4ai_trust', 'Stripe')`, [stripe]);

  // Only companies and vendors in the graph get one; the first namesake gets the bare name.
  assert.deepEqual(await assignSlugs(), { company: 2, vendor: 1 });
  assert.deepEqual(await assignSlugs(), { company: 0, vendor: 0 });
  assert.deepEqual((await getSitemapRows()).companies.map((row) => row.slug), ["mercury", "mercury-ai"]);
  assert.equal((await getCompany(2))!.slug, "mercury-ai");
  assert.deepEqual((await getVendors("all", "payments")).map((vendor) => vendor.slug), ["stripe"]);

  assert.deepEqual(await resolveAddress("company", "mercury-ai", idFromToken), { id: 2, redirect: null });
  assert.deepEqual(await resolveAddress("company", "mercury-2", idFromToken), { id: 2, redirect: "mercury-ai" });
  assert.deepEqual(await resolveAddress("vendor", `stripe-${stripe}`, idFromToken), { id: stripe, redirect: "stripe" });
  // A company outside the graph has no slug yet and is served at its id address.
  assert.deepEqual(await resolveAddress("company", "lonely-3", idFromToken), { id: 3, redirect: null });
  assert.equal(await resolveAddress("company", "no-such-page", idFromToken), null);

  // A rename moves the page and leaves the old address redirecting to it.
  await db.query("UPDATE companies SET name = 'Mercury Bank' WHERE id = 1");
  assert.deepEqual(await assignSlugs(), { company: 1, vendor: 0 });
  assert.deepEqual(await resolveAddress("company", "mercury", idFromToken), { id: 1, redirect: "mercury-bank" });
});

test("a probe picks the page and prefix that hold a vendor's customer stories", () => {
  const stories = ["notion", "ramp", "linear", "vercel"].map((slug) => `<a href="/customers/${slug}">${slug}</a>`).join("");
  const page = `<html><body><main>${stories}<a href="/blog/customer-love">Blog</a><a href="/pricing">Pricing</a></main></body></html>`;
  assert.deepEqual(scoreCustomerPage(page, "https://acme.dev/customers", "Acme"), { customersUrl: "https://acme.dev/customers", casePrefix: "/customers/", stories: 4, logos: 0 });
  // An ordinary marketing page with a few images is not a customer list.
  assert.equal(scoreCustomerPage('<main><img alt="Notion" src="/a.svg"><img alt="Ramp" src="/b.svg"><a href="/pricing">Pricing</a></main>', "https://acme.dev/about", "Acme"), null);
  const wall = Array.from({ length: 9 }, (_, i) => `<img alt="Customer${"abcdefghi"[i]} Inc" src="/logos/${i}.svg">`).join("");
  assert.deepEqual(scoreCustomerPage(`<main>${wall}</main>`, "https://acme.dev/customers", "Acme"), { customersUrl: "https://acme.dev/customers", casePrefix: null, stories: 0, logos: 9 });
});

const row = (names: string[]) => `<div>${names.map((name) => `<span><img alt="${name}" src="/i.svg"></span>`).join("")}</div>`;
const CUSTOMERS = ["Nvidia", "Mayo Clinic", "Paramount", "Rocket", "Shopify"];
test("a customer page's integration icons, step icons and portraits are not customers", () => {
  const img = (names: string[], box: string) => names.map((name) => `<div class="${box}"><img alt="${name}" src="/i.svg"></div>`).join("");
  const read = (body: string) => {
    const { logos, rejected } = extractCustomers(`<main>${body}</main>`, "https://acme.dev/customers", undefined, "Acme");
    return { logos: logos.map((logo) => logo.name), rejected };
  };
  const wall = `<div>${img(["Hebbia", "Notion", "Stripe", "MongoDB", "Vercel", "Coursera"], "wall")}</div>`;
  // Well-known apps can be customers: only a product among them, or a row of little else, says otherwise.
  assert.deepEqual(read(wall).logos, ["Hebbia", "Notion", "Stripe", "MongoDB", "Vercel", "Coursera"]);
  const page = read(`${wall}<div>${img(["Slack", "Snowflake", "BigQuery", "Stripe", "Cube"], "tile")}</div>`);
  assert.deepEqual(page.logos, ["Hebbia", "Notion", "Stripe", "MongoDB", "Vercel", "Coursera"]);
  // Stripe is in both rows, so it stays a customer.
  assert.deepEqual(page.rejected.sort(), ["bigquery", "cube", "slack", "snowflake"]);
  // A story card shows its customer above the tools it used.
  assert.deepEqual(read(`<div><section class="card"><h3><img alt="LifeMD" src="/l.svg"></h3><div>${img(["Gmail", "OpenAI", "Slack", "Airtable"], "tool")}</div></section></div>`).logos, ["LifeMD"]);
  // The same slot holds tools in every card, even one that shows a single tool.
  const card = (customer: string, tools: string[]) => `<section class="card"><h3><img alt="${customer}" src="/l.svg"></h3><div>${img(tools, "tool")}</div></section>`;
  assert.deepEqual(read(`<div>${card("Glossier", ["MySQL", "Slack", "Jira", "Snowflake"])}</div><div>${card("Resend", ["Supabase"])}${card("Xometry", [])}${card("Deel", [])}${card("Prodege", [])}${card("Curri", [])}</div>`).logos,
    ["Glossier", "Resend", "Xometry", "Deel", "Prodege", "Curri"]);
  // One product on a wall of customers does not turn the wall into a list of integrations.
  assert.deepEqual(read(`<div>${img(["Netflix", "Lyft", "Stripe", "Kubernetes", "Grab", "Docker", "Quora", "Gett"], "wall")}</div>`).logos, ["Netflix", "Lyft", "Stripe", "Grab", "Docker", "Quora", "Gett"]);
  assert.deepEqual(read(`<img alt="Canva" src="/img/integration-canva.svg"><img alt="Zywave" src="/integrations/clients/zywave.svg"><img alt="DocuPost logo" src="/d.png">`).logos, ["Zywave", "DocuPost"]);
  // Where every customer logo is called an icon, the icons are the customers.
  assert.deepEqual(read(`<img alt="Kriptomat icon" src="/k.svg"><img alt="Flooz icon" src="/f.svg">`).logos, ["Kriptomat", "Flooz"]);
  const mixed = `<p><img alt="Fila" src="/f.svg"></p>${["Amdocs", "Apple", "Gorgias", "Quadis"].map((name) => `<p><img alt="${name}" src="/c.svg"></p>`).join("")}`;
  assert.deepEqual(read(`${mixed}<p><img alt="Build icon" src="/b.svg"><img alt="Jo Smith avatar" src="/j.png"></p>`), { logos: ["Fila", "Amdocs", "Apple", "Gorgias", "Quadis"], rejected: ["build", "josmithavatar"] });
  assert.deepEqual(read(`<div>${img(["Zoom", "Slack", "Linear", "Notion", "Jira"], "app")}</div>`).logos, []);
});

test("a homepage counts only a row of customer logos, not its other images", () => {
  const names = (body: string) => extractHomepageLogos(`<html><body>${body}</body></html>`, "https://www.acme.dev/", "Acme").logos.map((logo) => logo.name);
  assert.deepEqual(names(`<h1>Acme</h1><p>Data for AI teams, delivered fast.</p>${row([...CUSTOMERS, "Acme"])}`), CUSTOMERS);
  assert.deepEqual(names(row(CUSTOMERS.slice(0, 4))), []);
  // The apps a data tool reads from, and where its founders used to work, are not customers either.
  assert.deepEqual(names(row(CUSTOMERS) + row(["Salesforce", "HubSpot", "Klaviyo", "Zendesk", "Tiktok"])), CUSTOMERS);
  assert.deepEqual(names(row(["Power BI", "Tableau", "Looker", "Grafana", "Hex"])), []);
  assert.deepEqual(names(row([...CUSTOMERS, "Salesforce", "Stripe"])), [...CUSTOMERS, "Salesforce", "Stripe"]);
  assert.deepEqual(names(`<section><p>Created for data teams, by data leaders from:</p>${row(["Google", "Apple", "Airbnb", "Netflix", "Uber"])}</section>`), []);
  // Pictures with prose around them, however many, are not a row of logos.
  assert.deepEqual(names(CUSTOMERS.map((name) => `<div><img alt="${name}" src="/i.svg"><p>${"A long line about a benchmark. ".repeat(3)}</p></div>`).join("")), []);
  assert.deepEqual(names(`<section><h2>Works with your tools</h2>${row(CUSTOMERS)}</section>`), []);
  assert.deepEqual(names(`<section><h2>Backed by the best</h2>${row(CUSTOMERS)}</section>`), []);
  assert.deepEqual(names(`${row(["Salesforce", "Notion", "Slack", "Gmail", "Stripe"])}`), []);
  assert.deepEqual(names(`<footer>${row(CUSTOMERS)}</footer>`), []);
});

test("a probe follows the homepage's own links to its customers", async () => {
  const home = `<nav><a href="/en/client-stories">Stories</a><a href="/customers/time">Time</a><a href="/wall-of-love">Customers</a><a href="https://other.com/customers">Other</a><a href="https://app.acme.dev/customers">App</a><a href="/customer-support">Help</a></nav>${row(CUSTOMERS)}`;
  assert.deepEqual(linkedCustomerPages(home, "https://www.acme.dev/"), ["https://www.acme.dev/wall-of-love", "https://www.acme.dev/en/client-stories", "https://www.acme.dev/customers"]);
  const stories = `<main>${["a1", "b2", "c3"].map((slug) => `<a href="/en/client-stories/${slug}-co">x</a>`).join("")}</main>`;
  const site = (pages: Record<string, string>) => async (url: string) => { const html = pages[new URL(url).pathname]; if (!html) throw new Error("HTTP 404"); return { html, url }; };
  assert.equal((await probeCustomerPages("acme.dev", "Acme", { fetch: site({ "/": home, "/en/client-stories": stories }) }))?.customersUrl, "https://www.acme.dev/en/client-stories");
  // With no list anywhere, the homepage's logo row is used, and only for a vendor known to be a tool.
  assert.equal(await probeCustomerPages("acme.dev", "Acme", { fetch: site({ "/": home }) }), null);
  assert.deepEqual(await probeCustomerPages("acme.dev", "Acme", { homepage: true, fetch: site({ "/": home }) }), { customersUrl: "https://www.acme.dev/", casePrefix: null, stories: 0, logos: 5 });
});

test("the sorted list names each tool once, by a plain domain, and none the registry already holds", () => {
  const domains = Object.values(FOUND_TOOLS).flat();
  assert.equal(new Set(domains).size, domains.length);
  for (const domain of [...domains, ...Object.keys(FOUND_NAMES)]) assert.match(domain, /^[a-z0-9-]+(\.[a-z]+)+$/);
  const registry = new Set(PROVIDERS.map((provider) => provider.domain));
  assert.deepEqual(domains.filter((domain) => registry.has(domain)), []);
});

test("a tool's other categories are real, never repeat its main one, and belong to a tool that is listed", () => {
  const main = new Map<string, string>([...PROVIDERS.map((provider): [string, string] => [provider.domain, provider.category]),
    ...Object.entries(FOUND_TOOLS).flatMap(([category, domains]) => domains.map((domain): [string, string] => [domain, category]))]);
  // Tools whose main category comes from the vendor pipeline or was set by hand.
  const elsewhere = new Set(["oracle.com", "ubicloud.com", "mozartdata.com"]);
  for (const [domain, also] of Object.entries(ALSO)) {
    assert.ok(main.has(domain) || elsewhere.has(domain), domain);
    assert.ok(also.length && !also.includes(main.get(domain) as never), domain);
    assert.equal(new Set(also).size, also.length, domain);
  }
});

test("alternatives lead with the same main job and leave room for tools that share another", () => {
  const tool = (id: number, category: string, companies: number, also: string[] = []) => ({ id, category, companies, also });
  const [mongo, neon, pinecone, qdrant, okta] = [tool(1, "app-db", 594, ["vector-databases"]), tool(2, "app-db", 79), tool(3, "vector-databases", 42), tool(4, "vector-databases", 49), tool(5, "identity-providers", 900)];
  const more = [6, 7, 8, 9].map((id) => tool(id, "app-db", 100 + id));
  assert.deepEqual(categoriesOf(mongo), ["app-db", "vector-databases"]);
  assert.deepEqual(categoriesOf({ category: null, also: ["app-db"] }), []);
  assert.equal(inCategory(mongo, "vector-databases"), true);
  assert.equal(sharedCategory([mongo, neon]), "app-db");
  assert.equal(sharedCategory([pinecone, mongo]), "vector-databases");
  assert.equal(sharedCategory([neon, pinecone]), null);
  assert.equal(sharedCategory([]), null);
  assert.deepEqual(alternativesTo(mongo, [mongo, neon, pinecone, qdrant, okta, ...more], 5).map((item) => item.id), [9, 8, 7, 6, 4]);
  assert.deepEqual(alternativesTo(neon, [mongo, neon, okta], 5).map((item) => item.id), [1]);
  // With few of its own kind, the others fill the list.
  assert.deepEqual(alternativesTo(mongo, [neon, pinecone, qdrant], 5).map((item) => item.id), [2, 4, 3]);
});

dbTest("a tool in several categories is ranked once, under its main one, and priced in each", async () => {
  const db = getDb();
  await db.query("INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'Notion', 'https://notion.so', 'yc')");
  const ids = await syncProviders();
  const mongo = ids.get("MongoDB")!, clouds = ids.get("Amazon Web Services")!;
  for (const id of [mongo, clouds]) await db.query("INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type) VALUES (1, $1, 'x', 'subprocessor', 0.9, 'https://notion.so/subprocessors', 'crawl4ai_trust')", [id]);
  const catalog = await getVendors("all");
  assert.deepEqual(catalog.find((vendor) => vendor.id === mongo)!.also, ["vector-databases"]);
  assert.deepEqual((await getVendors("all", "vector-databases")), []);
  assert.deepEqual(catalog.filter((vendor) => inCategory(vendor, "app-db")).map((vendor) => vendor.id).sort(), [mongo, clouds].sort());
  assert.deepEqual([...(await getCategoryCounts())].sort(), [["app-db", 1], ["cloud", 1]]);
  assert.deepEqual((await getToolsByToken([`mongodb-v${mongo}`], () => mongo))[0].also, ["vector-databases"]);
  await db.query("INSERT INTO stack_pricing (vendor_id, status) VALUES ($1, 'public')", [mongo]);
  assert.deepEqual((await getPricingCounts()).filter((row) => row.published).map((row) => row.category).sort(), ["app-db", "vector-databases"]);

  // An entry that left the list is cleared, one whose main category moved into it is not repeated, and a tool with no category has no others.
  await db.query("UPDATE vendors SET stack_also = '{payments}' WHERE id = $1", [ids.get("Stripe")]);
  await db.query("UPDATE vendors SET stack_also = '{}' WHERE id = $1", [mongo]);
  const oracle = await addVendor({ name: "Oracle", domain: "oracle.com", category: "app-db", origin: "recursive" });
  const loose = await addVendor({ name: "Ubicloud", domain: "ubicloud.com", category: null, origin: "recursive" });
  await syncProviders();
  const also = async (id: number) => (await db.query("SELECT stack_also FROM vendors WHERE id = $1", [id])).rows[0].stack_also;
  assert.deepEqual([await also(ids.get("Stripe")!), await also(mongo), await also(oracle), await also(loose)], [[], ["vector-databases"], ["data-warehouses"], []]);
});

dbTest("crawled tools get their category and name, and missed vendors are searched again", async () => {
  const db = getDb();
  await db.query("DELETE FROM stack_jobs");
  const braze = await addVendor({ name: "Braze Page Title", domain: "braze.com", category: null, origin: "recursive" });
  const splunk = await addVendor({ name: "Cmd", domain: "splunk.com", category: "app-db", origin: "recursive" });
  const shop = await addVendor({ name: "Shop", domain: "shop.example.com", category: null, origin: "recursive" });
  const claude = await addVendor({ name: "Crunched Vs Claude", domain: "claude.com", category: null, origin: "recursive" });
  await syncProviders();
  const stored = async (id: number) => (await db.query("SELECT p.name, p.category, v.canonical_name, v.stack_category FROM stack_providers p JOIN vendors v ON v.id = p.vendor_id WHERE p.vendor_id = $1", [id])).rows[0];
  assert.equal((await stored(braze)).stack_category, "email-marketing");
  // A category set by hand stays; the name is still corrected.
  assert.deepEqual(await stored(splunk), { name: "Splunk", category: "app-db", canonical_name: "Splunk", stack_category: "app-db" });
  assert.equal((await stored(shop)).stack_category, null);
  assert.equal((await db.query("SELECT v.domain FROM stack_entity_links l JOIN vendors v ON v.id = l.target_id WHERE l.vendor_id = $1", [claude])).rows[0].domain, "anthropic.com");

  // A page a probe found for a registry vendor without one survives the next start.
  const scale = Number((await db.query("UPDATE stack_providers SET customers_url = 'https://scale.com/' WHERE domain = 'scale.com' RETURNING vendor_id")).rows[0].vendor_id);
  await syncProviders();
  assert.equal((await db.query("SELECT customers_url FROM stack_providers WHERE vendor_id = $1", [scale])).rows[0].customers_url, "https://scale.com/");

  await db.query("DELETE FROM stack_jobs");
  const searched = (id: number, days: number, version: number, homepage: boolean) => db.query("UPDATE stack_providers SET probed_at = NOW() - make_interval(days => $2), probe_result = $3 WHERE vendor_id = $1", [id, days, JSON.stringify({ found: false, version, homepage })]);
  await db.query("UPDATE stack_providers SET status = 'paused' WHERE vendor_id <> ALL($1)", [[braze, splunk, shop, claude]]);
  await searched(braze, 1, PROBE_VERSION, false);   // has a category since: its homepage may now be read
  await searched(splunk, 1, PROBE_VERSION, true);  // up to date
  await searched(shop, 31, PROBE_VERSION, false);   // a month old
  await searched(claude, 1, PROBE_VERSION - 1, false); // searched by an older version
  assert.equal(await retryProbes(), 3);
  assert.deepEqual((await db.query("SELECT key FROM stack_jobs WHERE kind = 'probe' ORDER BY priority DESC, key::int")).rows.map((item) => Number(item.key)), [braze, ...[shop, claude].sort((a, b) => a - b)]);
  // Already queued: not queued again.
  assert.equal(await retryProbes(), 0);
});

const job = (key: string, extra: Partial<Parameters<typeof enqueue>[0]> = {}) => enqueue({ kind: "story", key, ...extra });
const jobRow = async (key: string) => (await getDb().query("SELECT status, attempts, interval_seconds, available_at > NOW() AS waiting, last_error FROM stack_jobs WHERE key = $1", [key])).rows[0];

dbTest("workers share a per-site clock and never hold the same job twice", async () => {
  await job("https://a.dev/1", { domain: "a.dev" });
  await job("https://a.dev/2", { domain: "a.dev", priority: 5 });
  await job("https://b.dev/1", { domain: "b.dev" });
  const [first, second, third] = [await claim(), await claim(), await claim()];
  // The urgent job on a.dev goes first; its site is then held, so the next claim moves to b.dev.
  assert.deepEqual([first?.key, second?.key, third], ["https://a.dev/2", "https://b.dev/1", null]);
  await complete(first!);
  assert.equal(await claim(), null, "a.dev still inside its gap after a job finishes");
  await getDb().query("UPDATE stack_domains SET next_allowed_at = NOW() - INTERVAL '1 second'");
  assert.equal((await claim())?.key, "https://a.dev/1");
  // Enqueueing again must not disturb a running job or rerun a finished one.
  await job("https://a.dev/1", { domain: "a.dev" });
  await job("https://a.dev/2", { domain: "a.dev" });
  assert.deepEqual([(await jobRow("https://a.dev/1")).status, (await jobRow("https://a.dev/2")).status], ["running", "done"]);
});

dbTest("a crashed worker's job is reclaimed, and its late result is ignored", async () => {
  await job("orphan");
  const lost = (await claim())!;
  assert.equal(await claim(), null);
  await getDb().query("UPDATE stack_jobs SET lease_expires_at = NOW() - INTERVAL '1 second'");
  const taken = (await claim())!;
  assert.deepEqual([taken.key, taken.attempts], ["orphan", 2]);
  await complete(lost);
  assert.equal((await jobRow("orphan")).status, "running");
  assert.equal(await renew(lost), false);
  assert.equal(await renew(taken), true);
});

dbTest("unchanged pages are checked less often, and failures back off without losing recurring jobs", async () => {
  await enqueue({ kind: "provider", key: "1", intervalSeconds: 100 });
  const intervals: number[] = [];
  for (const changed of [false, false, false, false, false, true]) {
    await getDb().query("UPDATE stack_jobs SET available_at = NOW()");
    await complete((await claim())!, { changed });
    intervals.push((await jobRow("1")).interval_seconds);
  }
  assert.deepEqual(intervals, [150, 225, 338, 400, 400, 100]);
  assert.equal((await jobRow("1")).waiting, true);

  await enqueue({ kind: "probe", key: "once" });
  for (let attempt = 1; attempt <= 5; attempt++) {
    await getDb().query("UPDATE stack_jobs SET available_at = NOW()");
    await fail((await claim(["probe"]))!, "boom");
    await getDb().query("UPDATE stack_jobs SET available_at = NOW() WHERE kind = 'provider'");
    await fail((await claim(["provider"]))!, "boom");
  }
  // A one-off job gives up; a recurring one keeps trying daily and is reported as failing.
  assert.deepEqual([(await jobRow("once")).status, (await jobRow("1")).status, (await jobRow("1")).waiting], ["dead", "pending", true]);
  assert.deepEqual((await crawlHealth()).failing.map((row) => [row.kind, row.attempts]), [["probe", 5], ["provider", 5]]);
  // A site that asks us to slow down pauses every job on it.
  await job("https://slow.dev/1", { domain: "slow.dev" });
  await job("https://slow.dev/2", { domain: "slow.dev" });
  await fail((await claim(["story"]))!, "429", 600);
  await getDb().query("UPDATE stack_jobs SET available_at = NOW() WHERE kind = 'story'");
  assert.equal(await claim(["story"]), null);
  assert.equal((await crawlHealth()).rate_limited[0].domain, "slow.dev");
});

dbTest("the schedule covers every source and crawlable vendor, and vendors can be added without a deploy", async () => {
  const db = getDb();
  await scheduleJobs();
  await scheduleJobs();
  const counts = Object.fromEntries((await db.query("SELECT kind, COUNT(*)::int AS n FROM stack_jobs GROUP BY kind")).rows.map((row) => [row.kind, row.n]));
  const crawlable = (await db.query("SELECT COUNT(*)::int AS n FROM stack_providers WHERE customers_url IS NOT NULL")).rows[0].n;
  assert.deepEqual(counts, { source: COMPANY_SOURCES.length, provider: crawlable, maintain: 1, discover: 1, expand: 1, classify: 1, merge: 1, slugs: 1 });

  await db.query("UPDATE stack_jobs SET available_at = NOW() + INTERVAL '1 day'");
  assert.equal(await forceDue(["provider"], ["pinecone"]), 1);
  assert.equal((await claim(["provider"]))?.key, String((await db.query("SELECT vendor_id FROM stack_providers WHERE name = 'Pinecone'")).rows[0].vendor_id));

  // Trust pages keep naming a vendor we do not crawl: it becomes a candidate with a probe queued.
  await db.query(`INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'A', 'https://a.dev', 'yc'), (2, 'B', 'https://b.dev', 'yc'), (3, 'C', 'https://c.dev', 'yc')`);
  const vendor = (await db.query("INSERT INTO vendors (canonical_name, normalized_name, domain, category) VALUES ('Newco', 'newco', 'newco.io', 'observability'), ('Rare', 'rare', 'rare.io', 'other') RETURNING id")).rows;
  for (const company of [1, 2, 3]) await db.query(`INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type, evidence_snippet)
    VALUES ($1, $2, 'Newco', 'subprocessor', 0.9, 'https://x.dev/sub', 'crawl4ai_trust', 'Newco')`, [company, vendor[0].id]);
  await db.query(`INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type, evidence_snippet)
    VALUES (1, $1, 'Rare', 'subprocessor', 0.9, 'https://x.dev/sub', 'crawl4ai_trust', 'Rare')`, [vendor[1].id]);
  assert.equal(await discoverVendors(), 1);
  assert.equal(await discoverVendors(), 0);
  assert.deepEqual((await db.query("SELECT name, category, status, origin FROM stack_providers WHERE domain = 'newco.io'")).rows, [{ name: "Newco", category: "observability", status: "candidate", origin: "trust_pages" }]);
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM stack_jobs WHERE kind = 'probe' AND key = $1", [vendor[0].id])).rows[0].n, 1);

  const id = await addVendor({ name: "Handmade", domain: "https://www.handmade.dev/about", category: "devops", origin: "manual", customersUrl: "https://handmade.dev/customers", casePrefix: "/customers/" });
  assert.deepEqual((await db.query("SELECT domain, status FROM stack_providers WHERE vendor_id = $1", [id])).rows, [{ domain: "handmade.dev", status: "active" }]);
  assert.equal((await db.query("SELECT stack_category FROM vendors WHERE id = $1", [id])).rows[0].stack_category, "devops");
  await assert.rejects(addVendor({ name: "X", domain: "x.dev", category: "nope", origin: "manual" }), /Unknown category/);
  // A later sync of the code registry leaves run-time vendors alone.
  await syncProviders();
  assert.equal((await db.query("SELECT stack_category FROM vendors WHERE id = $1", [id])).rows[0].stack_category, "devops");
});

dbTest("new companies claim held evidence on the next maintenance run, which then goes quiet", async () => {
  const db = getDb();
  const ids = await syncProviders();
  await db.query(`INSERT INTO stack_customer_evidence (vendor_id, kind, evidence_url, customer_key, customer_name, customer_domain, evidence_text, resolution)
    VALUES ($1, 'case_study', 'https://pinecone.io/customers/latecomer', 'latecomer', 'Latecomer', 'latecomer.dev', 't', 'not_indexed')`, [ids.get("Pinecone")]);
  await enqueue({ kind: "maintain", key: "resolve", intervalSeconds: 900 });
  assert.equal(((await runJob((await claim(["maintain"]))!)) as { changed?: boolean }).changed, false);
  await db.query(`INSERT INTO companies (id, name, website, source_kind) VALUES (7, 'Latecomer', 'https://latecomer.dev', 'yc')`);
  await db.query("UPDATE stack_jobs SET available_at = NOW()");
  const run = await runJob((await claim(["maintain"]))!) as { changed: boolean; relinked?: number };
  assert.deepEqual([run.changed, run.relinked], [true, 1]);
  assert.equal((await db.query("SELECT company_id FROM stack_customer_evidence WHERE customer_key = 'latecomer'")).rows[0].company_id, 7);
  await db.query("UPDATE stack_jobs SET available_at = NOW()");
  assert.equal(((await runJob((await claim(["maintain"]))!)) as { changed?: boolean }).changed, false);
});

let site: Server | undefined;
after(() => { site?.close(); });
dbTest("a vendor page is re-read incrementally: new stories are queued, removed customers stop counting", async () => {
  const db = getDb();
  let logos = ["Notion", "Linear", "Vercel"], stories = ["notion", "how-we-scaled"], storyStatus = 200;
  site = createServer((request, response) => {
    const send = (status: number, body: string, type = "text/html") => { response.writeHead(status, { "content-type": type }); response.end(body); };
    if (request.url === "/customers") return send(200, `<html><body><main>${stories.map((slug) => `<a href="/customers/${slug}">Read</a>`).join("")}${logos.map((name) => `<img alt="${name}" src="/logos/${name}.svg">`).join("")}</main></body></html>`);
    if (request.url === "/customers/how-we-scaled") return send(storyStatus, `<html><head><title>How Scaled grew</title></head><body><a href="https://scaled.dev">Scaled</a></body></html>`);
    if (request.url === "/customers/notion") return send(200, `<html><head><title>Notion</title></head><body><a href="https://www.notion.so">Notion</a></body></html>`);
    return send(404, "missing", "text/plain");
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => site!.once("listening", resolve));
  const origin = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
  await db.query(`INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'Notion', 'https://www.notion.so', 'yc'), (2, 'Linear', 'https://linear.app', 'yc'), (3, 'Scaled', 'https://scaled.dev', 'yc')`);
  const id = await addVendor({ name: "Acme", domain: "acme.dev", category: "devops", origin: "manual", customersUrl: `${origin}/customers`, casePrefix: "/customers/" });
  const resolve = companyResolver((await db.query("SELECT id, name, website FROM companies")).rows);
  const index = async () => crawlProviderIndex((await storedProvider(id))!, resolve);
  const edges = async () => (await db.query("SELECT c.name, e.kind FROM stack_edges e JOIN companies c ON c.id = e.company_id WHERE e.vendor_id = $1 ORDER BY 1, 2", [id])).rows.map((row) => `${row.name}:${row.kind}`);

  assert.deepEqual(await index(), { changed: true, stories: 2, logos: 3 });
  assert.deepEqual(await edges(), ["Linear:logo", "Notion:case_study", "Notion:logo"]);
  const queued = (await db.query("SELECT key, priority, payload FROM stack_jobs WHERE kind = 'story' ORDER BY priority DESC")).rows;
  assert.deepEqual(queued.map((row) => [new URL(row.key).pathname, row.priority]), [["/customers/how-we-scaled", 2], ["/customers/notion", 0]]);
  // Reading the unnamed story identifies its customer by the site it links to.
  assert.equal((await crawlStory(queued[0].key, queued[0].payload, resolve)).result.resolution, "domain");
  assert.deepEqual(await edges(), ["Linear:logo", "Notion:case_study", "Notion:logo", "Scaled:case_study"]);

  // Nothing changed on the page: no writes, and the job is told so it can slow down.
  await db.query("DELETE FROM stack_jobs");
  assert.equal((await index()).changed, false);
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM stack_jobs")).rows[0].n, 0);

  // Linear's logo comes down and a new story appears; the story already read waits for its recheck.
  logos = ["Notion", "Vercel"]; stories = [...stories, "ramp"];
  assert.equal((await index()).changed, true);
  assert.deepEqual(await edges(), ["Notion:case_study", "Notion:logo", "Scaled:case_study"]);
  const again = (await db.query("SELECT key, available_at <= NOW() AS due FROM stack_jobs WHERE kind = 'story' ORDER BY key")).rows;
  assert.deepEqual(again.map((row) => [new URL(row.key).pathname, row.due]), [["/customers/how-we-scaled", false], ["/customers/notion", true], ["/customers/ramp", true]]);
  // A name now known to be an integration is deleted, not marked as a customer that left.
  await db.query(`INSERT INTO stack_customer_evidence (vendor_id, kind, evidence_url, customer_key, customer_name, evidence_text)
    SELECT vendor_id, 'logo', evidence_url, 'gmail', 'Gmail', 't' FROM stack_customer_evidence WHERE vendor_id = $1 AND kind = 'logo' LIMIT 1`, [id]);
  logos = ["Notion", "Vercel", "Gmail"];
  await db.query("UPDATE stack_providers SET page_hash = NULL WHERE vendor_id = $1", [id]);
  await index();
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM stack_customer_evidence WHERE vendor_id = $1 AND customer_key = 'gmail'", [id])).rows[0].n, 0);
  // A redesign that drops most logos at once is not read as lost customers.
  logos = [];
  await index();
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM stack_customer_evidence WHERE vendor_id = $1 AND kind = 'logo' AND gone_at IS NULL", [id])).rows[0].n, 2);

  // The story is taken down: it stops counting but the record is kept.
  storyStatus = 404;
  assert.deepEqual((await crawlStory(queued[0].key, queued[0].payload, resolve)).result, { gone: true });
  assert.deepEqual(await edges(), ["Notion:case_study", "Notion:logo"]);
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM stack_customer_evidence WHERE vendor_id = $1 AND gone_at IS NOT NULL", [id])).rows[0].n, 2);
});

test("sectors come from YC's labels first and need a real signal in free text", () => {
  assert.deepEqual(classifySectors({ industry: "Fintech", subindustry: "Fintech -> Payments", tags: ["Payments", "API", "B2B"], text: "Payments infrastructure for the internet." }), ["fintech", "devtools"]);
  assert.deepEqual(classifySectors({ industry: "B2B", subindustry: "B2B -> Infrastructure", tags: ["AI", "Developer Tools", "Open Source"], text: "Open-source LLM observability for developers." }), ["devtools", "ai", "infrastructure"]);
  // A database company that mentions sales once in passing is not a sales company.
  assert.deepEqual(classifySectors({ tags: ["Infrastructure"], text: "The serverless Postgres database. Talk to sales." }).includes("sales-marketing"), false);
  // With nothing but a short homepage line, one clear word is enough.
  assert.deepEqual(classifySectors({ text: "The AI legal assistant for law firms" }), ["legal", "ai"]);
  // "Estate agents" are not AI agents.
  assert.deepEqual(classifySectors({ text: "Search for property. Browse houses for sale and find estate agents in your area. | Property to buy, estate agents" }), ["real-estate"]);
  assert.deepEqual(classifySectors({ text: "" }), []);
  assert.equal(descriptionFromHtml('<html><head><title>Acme | Home</title><meta name="description" content="Acme builds  payroll software for restaurants."></head></html>'), "Acme builds payroll software for restaurants. | Acme | Home");
  assert.equal(descriptionFromHtml("<html><head></head><body>hi</body></html>"), null);
  assert.equal(validCohort("sector:fintech"), "sector:fintech");
  assert.equal(validCohort("sector:tool:vector-databases"), "sector:tool:vector-databases");
  assert.equal(validCohort("sector:nope"), "all");
});

dbTest("companies in the graph are queued as vendors to probe, once, and filtered by sector", async () => {
  const db = getDb();
  const ids = await syncProviders();
  await db.query(`INSERT INTO companies (id, name, website, source_kind, industry, tags, one_liner) VALUES
    (1, 'Paywell', 'https://www.paywell.com/home', 'yc', 'Fintech', '["Payments","Fintech"]', 'Payments for clinics'),
    (2, 'Lawbot', 'https://app.lawbot.ai', 'a16z_lists', NULL, '[]', NULL),
    (3, 'Hosted', 'https://hosted.github.io', 'yc', NULL, '[]', 'A side project'),
    (4, 'Quiet', 'https://quiet.dev', 'yc', 'Fintech', '["Fintech"]', 'Banking'),
    (5, 'Pinecone', 'https://www.pinecone.io', 'yc', 'B2B', '["AI"]', 'Vector database')`);
  const evidence = (company: number, vendor: string, n: number) => db.query(`INSERT INTO stack_customer_evidence (vendor_id, kind, evidence_url, customer_key, customer_name, evidence_text, company_id, resolution, confidence)
    VALUES ($1, 'logo', $2, $3, 'x', 't', $4, 'name', 0.7)`, [ids.get(vendor), `https://v.dev/${n}`, `k${company}${n}`, company]);
  await evidence(1, "Stripe", 1); await evidence(1, "Pinecone", 2); await evidence(2, "Stripe", 3); await evidence(3, "Stripe", 4); await evidence(5, "Stripe", 5);

  // Paywell and Lawbot are in the graph and not yet vendors; Quiet has no stack, Hosted has no site of its own, Pinecone is already tracked.
  assert.deepEqual(await expandGraph(10), { vendorsQueued: 2, profilesQueued: 1 });
  assert.deepEqual((await db.query("SELECT name, domain, status, category FROM stack_providers WHERE origin = 'recursive' ORDER BY name")).rows,
    [{ name: "Lawbot", domain: "lawbot.ai", status: "candidate", category: null }, { name: "Paywell", domain: "paywell.com", status: "candidate", category: null }]);
  assert.deepEqual((await db.query("SELECT kind, COUNT(*)::int AS n FROM stack_jobs GROUP BY 1 ORDER BY 1")).rows, [{ kind: "probe", n: 2 }, { kind: "profile", n: 1 }]);
  assert.deepEqual(await expandGraph(10), { vendorsQueued: 0, profilesQueued: 0 });

  // Lawbot arrived as a bare name; its homepage description is what classifies it.
  await db.query("INSERT INTO stack_company_profiles (company_id, description, fetched_at) VALUES (2, 'AI contract review for law firms and legal teams', NOW())");
  assert.equal((await classifyCompanies()).classified, 5);
  const sectors = Object.fromEntries((await db.query("SELECT c.name, array_agg(s.sector ORDER BY s.sector) AS sectors FROM stack_company_sectors s JOIN companies c ON c.id = s.company_id GROUP BY 1")).rows.map((row) => [row.name, row.sectors]));
  assert.deepEqual(sectors, { Paywell: ["fintech"], Lawbot: ["ai", "legal"], Quiet: ["fintech"], Pinecone: ["ai", "tool:vector-databases"] });
  assert.deepEqual(await classifyCompanies(), { classified: 0, toolSectors: 0 });

  assert.deepEqual((await getVendors("sector:fintech")).map((vendor) => [vendor.name, vendor.companies]), [["Pinecone", 1], ["Stripe", 1]]);
  assert.deepEqual((await getVendors("sector:tool:vector-databases")).map((vendor) => vendor.name), ["Stripe"]);
  assert.deepEqual((await getVendors("sector:legal")).map((vendor) => vendor.name), ["Stripe"]);
  const cohorts = await getCohorts();
  assert.deepEqual(cohorts.filter((cohort) => cohort.kind !== "list").map((cohort) => [cohort.id, cohort.companies]),
    [["sector:ai", 2], ["sector:fintech", 1], ["sector:legal", 1], ["sector:tool:vector-databases", 1]]);
  assert.deepEqual((await getCompany(5))!.sectors.map((sector) => sector.label), ["Vector Databases vendors", "AI & Machine Learning"]);
});

test("spellings of one vendor fold together, and different vendors stay apart", () => {
  let next = 1;
  const anchor = (name: string, domain: string, aliases?: string[]): MergeVendor => ({ id: next++, name, domain, links: 100, registry: true, aliases });
  const loose = (name: string, links = 1): MergeVendor => ({ id: next++, name, domain: null, links, registry: false });
  const anchors = [anchor("OpenAI", "openai.com", ["ChatGPT"]), anchor("Anthropic", "anthropic.com", ["Claude"]), anchor("Sentry", "sentry.io"), anchor("Google Cloud", "cloud.google.com", ["GCP"]),
    anchor("Okta", "okta.com", ["Auth0"]), anchor("Auth0", "auth0.com"), anchor("Salesforce", "salesforce.com"), anchor("Segment", "segment.com"), anchor("Twilio", "twilio.com"),
    anchor("Fireworks AI, Inc.", "fireworks.ai"), anchor("Modal", "modal.com"), anchor("Slack", "slack.com"), anchor("Open", "open.co")];
  const expected: [string, string | null][] = [
    ["OpenAI OpCo, LLC", "OpenAI"], ["OpenAI Ireland Ltd.", "OpenAI"], ["OpenAI (ChatGPT)", "OpenAI"], ["ChatGPT New", "OpenAI"],
    ["Anthropic, PBC", "Anthropic"], ["Anthropic Ireland, Limited, Ireland", "Anthropic"], ["Claude (Anthropic)", "Anthropic"],
    ["Functional Software, Inc. (d/b/a Sentry)", "Sentry"], ["Sentry (Functional Software, Inc.)", "Sentry"], ["Sentry Cloud", "Sentry"],
    ["Google Cloud Platform (GCP)", "Google Cloud"], ["Google Cloud EMEA Ltd.", "Google Cloud"], ["Google LLC (Google Cloud Platform)", "Google Cloud"],
    ["Fireworks", "Fireworks AI, Inc."], ["Modal Labs, Inc.", "Modal"], ["Twilio dba Segment.io, Inc.", "Segment"], ["Slack Technologies, LLC (Salesforce)", "Slack"],
    // A space inside the name, or the name run into itself by a scrape, is still the same vendor, and not the vendor "Open".
    ["Open AI", "OpenAI"], ["OpenAIOpenAI OpCo, LLC", "OpenAI"],
    // An alias never outranks a vendor tracked under that name.
    ["Auth0 (by Okta, Inc.)", "Auth0"],
    // A broader or different product is not the same vendor.
    ["Google Workspace", null], ["OpenAI Foundation", null], ["Amazon Bedrock", null],
  ];
  const named = expected.map(([name]) => loose(name));
  // "Google" and "Heroku" are listed on their own by several companies; "Typesafe" spellings have no anchor at all.
  const google = loose("Google", 58), heroku = loose("Heroku", 7), viaParent = loose("Heroku (Salesforce)"), viaEntity = loose("Google LLC (YouTube)");
  const typesafe = loose("TypeSafe AI, Inc.", 12), typesafeToo = loose("TypeSafe, Inc. (typesafe.ai)"), typesafeShort = loose("TypeSafe", 6);
  const all = [...anchors, ...named, google, heroku, viaParent, viaEntity, typesafe, typesafeToo, typesafeShort];
  const plan = planMerges(all);
  const nameOf = (id: number | undefined) => all.find((vendor) => vendor.id === id)?.name ?? null;
  assert.deepEqual(named.map((vendor) => [vendor.name, nameOf(plan.get(vendor.id))]), expected);
  assert.equal(plan.has(google.id), false);
  assert.equal(nameOf(plan.get(viaParent.id)), "Heroku");
  assert.equal(nameOf(plan.get(viaEntity.id)), "Google");
  assert.equal(nameOf(plan.get(typesafeToo.id)), "TypeSafe AI, Inc.");
  assert.equal(nameOf(plan.get(typesafeShort.id)), "TypeSafe AI, Inc.");
  // No merge points at a vendor that is itself merged.
  assert.equal([...plan.values()].some((target) => plan.has(target)), false);
  assert.equal(anchors.some((vendor) => plan.has(vendor.id)), false);
  assert.deepEqual(nameParts("Not Just Tickets Ltd. (d/b/a “Plain”)"), ["Plain", "Not Just Tickets Ltd."]);
});

dbTest("only tools someone listed count as LLMs, whatever trust pages call them", async () => {
  const db = getDb();
  await syncProviders();
  const add = async (name: string, normalized: string, domain: string | null, category = "AI/model provider") => Number((await db.query(
    "INSERT INTO vendors (canonical_name, normalized_name, domain, category, stack_category) VALUES ($1, $2, $3, $4, 'foundational-llms') RETURNING id", [name, normalized, domain, category])).rows[0].id);
  const provider = (id: number, name: string, domain: string, category: string | null) => db.query("INSERT INTO stack_providers (vendor_id, name, domain, category, origin) VALUES ($1, $2, $3, $4, 'recursive')", [id, name, domain, category]);
  const unknown = await add("Acme Calls", "acme calls", null), pika = await add("Pika", "pika", null), gemini = await add("Google Gemini", "google gemini", null), short = await add("Gemini", "gemini", null);
  const exchange = await add("Gemini Trust", "gemini trust", "gemini.com", "payments"), higgsfield = await add("Higgsfield", "higgsfield", "higgsfield.ai"), writer = await add("Writer", "writer", "writer.com", "other"), kept = await add("House Model", "house model", "house.dev");
  await provider(higgsfield, "Higgsfield", "higgsfield.ai", null); await provider(writer, "Writer", "writer.com", "foundational-llms"); await provider(kept, "House Model", "house.dev", "foundational-llms");
  const categories = async () => Object.fromEntries((await db.query("SELECT id::int, stack_category FROM vendors WHERE id = ANY($1)", [[unknown, pika, gemini, exchange, higgsfield, writer, kept]])).rows.map((row) => [row.id, row.stack_category]));
  const expected = { [unknown]: null, [pika]: "image-video-ai", [gemini]: "foundational-llms", [exchange]: "payments", [higgsfield]: "image-video-ai", [writer]: "content-creation", [kept]: "foundational-llms" };
  await syncProviders();
  assert.deepEqual(await categories(), expected);
  await syncProviders();
  assert.deepEqual(await categories(), expected);
  await mergeDuplicateVendors();
  assert.equal(Number((await db.query("SELECT stack_merged_into FROM vendors WHERE id = $1", [short])).rows[0].stack_merged_into), gemini);
});

dbTest("merged spellings count once under the vendor they belong to, and can be unmerged", async () => {
  const db = getDb();
  const ids = await syncProviders();
  const anthropic = ids.get("Anthropic")!;
  await db.query(`INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'Acme', 'https://acme.com', 'yc'), (2, 'Beta', 'https://beta.io', 'yc'), (3, 'Gamma', 'https://gamma.dev', 'yc')`);
  const variant = Number((await db.query("INSERT INTO vendors (canonical_name, normalized_name) VALUES ('Anthropic, PBC', 'anthropic pbc') RETURNING id")).rows[0].id);
  const link = (company: number, vendor: number) => db.query("INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, source_type, relationship_type, confidence, evidence_url, evidence_snippet) VALUES ($1, $2, 'Anthropic', 'trust_page', 'subprocessor', 0.9, 'https://x.dev/trust', 'listed')", [company, vendor]);
  await link(1, anthropic); await link(2, variant); await link(3, variant); await link(1, variant);
  const count = async () => Object.fromEntries((await getVendors("all", "foundational-llms")).map((vendor) => [vendor.name, vendor.companies]));
  assert.deepEqual(await count(), { Anthropic: 1 });

  assert.deepEqual(await mergeDuplicateVendors(), { merged: 1, changed: 1, renamed: 0 });
  // Acme lists both spellings and is still one company.
  assert.deepEqual(await count(), { Anthropic: 3 });
  assert.deepEqual((await getVendor(variant))!.name, "Anthropic");
  assert.equal((await getVendor(anthropic))!.companies.length, 3);
  assert.deepEqual((await getStack(1)).map((tool) => [tool.name, tool.evidence.length]), [["Anthropic", 2]]);
  assert.deepEqual(await mergeDuplicateVendors(), { merged: 1, changed: 0, renamed: 0 });

  // Why it was folded is on record, and the record is not rewritten when nothing moved.
  const record = async () => (await db.query("SELECT vendor_id::int AS vendor, target_id::int AS target, relation, method FROM stack_entity_links ORDER BY vendor_id")).rows;
  assert.deepEqual(await record(), [{ vendor: variant, target: anthropic, relation: "same", method: "name" }]);
  // A person's decision wins: kept apart, the spelling counts on its own until it is handed back to the rules.
  assert.deepEqual(await overrideVendor("Anthropic, PBC", null, "same", "testing"), { vendor: { id: variant, name: "Anthropic, PBC" }, merged: 0, changed: 1, renamed: 0 });
  assert.deepEqual(await count(), { Anthropic: 1 });
  assert.deepEqual(await mergeDuplicateVendors(), { merged: 0, changed: 0, renamed: 0 });
  assert.deepEqual(await record(), [{ vendor: variant, target: null, relation: "same", method: "manual" }]);
  // A vendor the rules would never fold can be folded by hand, by name or id, and recorded as what it is.
  const cohere = ids.get("Cohere")!;
  assert.equal((await overrideVendor(String(cohere), "Anthropic", "product_of")).merged, 1);
  assert.deepEqual((await getVendor(cohere))!.name, "Anthropic");
  await assert.rejects(overrideVendor("No Such Vendor", null), /No vendor is named/);
  await assert.rejects(overrideVendor("Anthropic", "Anthropic"), /itself/);
  assert.equal((await overrideVendor(String(cohere), "rules")).merged, 0);
  assert.deepEqual(await overrideVendor("Anthropic, PBC", "rules"), { vendor: { id: variant, name: "Anthropic, PBC" }, merged: 1, changed: 1, renamed: 0 });
  assert.deepEqual(await record(), [{ vendor: variant, target: anthropic, relation: "same", method: "name" }]);

  // Nothing was rewritten: clearing the pointer restores the original picture.
  assert.equal((await db.query("SELECT COUNT(*)::int AS n FROM company_vendors WHERE vendor_id = $1", [variant])).rows[0].n, 3);
  await db.query("UPDATE vendors SET stack_merged_into = NULL");
  assert.deepEqual(await count(), { Anthropic: 1 });
});

dbTest("a bought company's evidence and page move to the buyer, and a person can undo it", async () => {
  const db = getDb();
  const ids = await syncProviders();
  const [stripe, anthropic] = [ids.get("Stripe")!, ids.get("Anthropic")!];
  await db.query(`INSERT INTO companies (id, name, website, source_kind, status) VALUES (1, 'Figma', 'https://figma.com', 'a16z_lists', NULL), (2, 'Visly', 'https://visly.app', 'yc', 'Acquired'), (3, 'Solo', 'https://solo.dev', 'yc', 'Active')`);
  const link = (company: number, vendor: number) => db.query("INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, source_type, relationship_type, confidence, evidence_url, evidence_snippet) VALUES ($1, $2, 'x', 'crawl4ai_trust', 'subprocessor', 0.9, 'https://visly.app/sub-processors', 'x')", [company, vendor]);
  await link(2, stripe); await link(2, anthropic); await link(3, stripe);
  await db.query("INSERT INTO stack_customer_evidence (vendor_id, company_id, kind, evidence_url, customer_key, customer_name, evidence_text, resolution) VALUES ($1, 1, 'case_study', 'https://stripe.com/customers/figma', 'figma', 'Figma', 'text', 'domain')", [stripe]);
  await assignSlugs();
  const tools = async (id: number) => (await getStack(id)).map((tool) => tool.name).sort();
  assert.deepEqual(await tools(2), ["Anthropic", "Stripe"]);

  // Every company with a trust page gets its website followed, once.
  assert.deepEqual((await queueIdentityChecks()).companies, 2);
  assert.deepEqual((await db.query("SELECT key, domain FROM stack_jobs WHERE kind = 'identity' ORDER BY key")).rows, [{ key: "2", domain: "visly.app" }, { key: "3", domain: "solo.dev" }]);
  await db.query("INSERT INTO stack_company_sites (company_id, domain, final_url, final_domain) VALUES (2, 'visly.app', 'https://www.figma.com/', 'figma.com'), (3, 'solo.dev', 'https://solo.dev/', 'solo.dev')");
  assert.equal((await queueIdentityChecks()).companies, 0);
  assert.deepEqual(await resolveCompanies(), { linked: 1, changed: 1 });
  assert.deepEqual(await resolveCompanies(), { linked: 1, changed: 0 });

  // What was read on Visly's address is Figma's, and counts once per tool.
  assert.deepEqual(await tools(1), ["Anthropic", "Stripe"]);
  assert.deepEqual(await tools(2), []);
  const stripeUsers = (await getVendor(stripe))!.companies.map((company) => company.name).sort();
  assert.deepEqual(stripeUsers, ["Figma", "Solo"]);
  // Visly's address answers as Figma, which says whose evidence it carries.
  assert.deepEqual(await resolveAddress("company", "visly", () => null), { id: 1, redirect: "figma" });
  assert.deepEqual((await getCompany(1))!.includes, [{ name: "Visly", website: "https://visly.app" }]);

  // A person can keep it apart, and the job does not undo that.
  assert.deepEqual(await overrideCompany("visly", null, "same", "testing"), { company: { id: 2, name: "Visly" }, linked: 0, changed: 0 });
  assert.deepEqual(await tools(2), ["Anthropic", "Stripe"]);
  assert.deepEqual(await resolveAddress("company", "visly", () => null), { id: 2, redirect: null });
  await assert.rejects(overrideCompany("Nobody", null), /No company matches/);
  assert.equal((await overrideCompany("Solo", "Figma", "acquired")).linked, 1);
  assert.deepEqual(await tools(1), ["Stripe"]);
  assert.deepEqual((await overrideCompany("2", "rules")).linked, 2);
  assert.deepEqual(await tools(1), ["Anthropic", "Stripe"]);
});

dbTest("tools are compared, shortlisted and combined from the same evidence", async () => {
  const db = getDb();
  await db.query(`INSERT INTO companies (id, name, website, source_kind, batch, founded_year) VALUES (1, 'Acme', 'https://acme.com', 'yc', 'W23', 2023), (2, 'Bolt', 'https://bolt.com', 'yc', NULL, 2010), (3, 'Cargo', 'https://cargo.com', 'yc', NULL, NULL), (-4, 'Delta', 'https://delta.com', 'vendor_customer', NULL, 2024)`);
  await db.query("INSERT INTO stack_company_sectors (company_id, sector) VALUES (1, 'ai'), (-4, 'ai'), (2, 'fintech')");
  const ids = await syncProviders();
  const [auth0, okta, stripe] = ["Auth0", "Okta", "Stripe"].map((name) => Number(ids.get(name)!));
  const own = (company: number, vendor: number, kind: string) => db.query(`INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type, evidence_snippet) VALUES ($1, $2, 'x', $3, 0.9, 'https://x.com/' || $3, 'crawl4ai_trust', 'x')`, [company, vendor, kind]);
  const story = (company: number, vendor: number, kind: string) => db.query(`INSERT INTO stack_customer_evidence (vendor_id, kind, evidence_url, customer_key, customer_name, evidence_text, company_id, resolution) VALUES ($1, $2, 'https://v.com/' || $2, $3, 'x', 'x', $4, 'domain')`, [vendor, kind, `c${company}`, company]);
  await own(1, auth0, "subprocessor"); await own(1, stripe, "disclosed_vendor"); await story(1, stripe, "logo");
  await own(2, okta, "disclosed_vendor"); await story(2, stripe, "case_study"); await story(2, auth0, "logo");
  await story(3, stripe, "logo"); await story(-4, auth0, "logo"); await story(-4, stripe, "logo");
  const anyone = { sector: "", list: "", from: null, to: null };

  const found = async (uses: number[], lacks: number[] = [], group: Partial<typeof anyone> | object = {}) => (await findCompanies(uses, lacks, { ...anyone, ...group }, 0, 10)).companies.map((company) => company.id);
  assert.deepEqual(await found([auth0, stripe]), [1, 2, -4]);
  assert.deepEqual(await found([auth0, stripe], [okta]), [1, -4]);
  // Cargo's founding year is not known, so a year leaves it out.
  assert.deepEqual(await found([stripe], [], { from: 2000 }), [1, 2, -4]);
  assert.deepEqual(await found([stripe], [], { from: 2020, sector: "sector:ai", list: "yc" }), [1]);
  assert.deepEqual(await found([]), []);
  const paged = await findCompanies([stripe], [], anyone, 3, 10);
  assert.deepEqual([paged.total, paged.companies.map((company) => company.name)], [4, ["Delta"]]);
  assert.deepEqual((await findCompanies([stripe], [], anyone, 0, 1)).companies[0].evidence.map((item) => [item.vendorId, item.kind]), [[stripe, "disclosed_vendor"], [stripe, "logo"]]);

  const shortlist = await getShortlist("identity-providers", anyone);
  assert.deepEqual([shortlist.companies, shortlist.tools.map((tool) => [tool.name, tool.companies, tool.strong])], [3, [["Auth0", 3, 1], ["Okta", 1, 0]]]);
  // Better evidence comes first among the examples.
  assert.equal(shortlist.tools[0].examples[0].name, "Acme");
  assert.deepEqual((await getShortlist("identity-providers", { ...anyone, sector: "sector:fintech" })).companies, 1);
  assert.deepEqual(await getShortlist("identity-providers", { ...anyone, from: 2090 }), { companies: 0, tools: [] });

  const compared = await getToolComparison([auth0, okta], new Date("2026-06-01"));
  assert.deepEqual(compared.profiles.map((profile) => [profile.companies, profile.strength, profile.young, profile.old, profile.examples.map((company) => company.name)]),
    [[3, { strong: 1, good: 0, light: 2 }, 2, 1, ["Acme", "Delta"]], [1, { strong: 0, good: 1, light: 0 }, 0, 1, []]]);
  assert.deepEqual(compared.pairs.map((pair) => [pair.companies, pair.examples.map((company) => company.name)]), [[1, ["Bolt"]]]);
  // The database and the browser grade evidence alike.
  for (const vendor of [auth0, okta, stripe]) {
    const graded = { strong: 0, good: 0, light: 0 };
    for (const company of (await getVendor(vendor))!.companies) graded[strengthOf(company.evidence)] += 1;
    assert.deepEqual((await getToolComparison([vendor])).profiles[0].strength, graded);
  }
  // A tool nobody else is known to use (Okta) has nowhere to lead, so it is left out; the company itself is never counted.
  assert.deepEqual((await getSharedTools(2)).map((tool) => [tool.name, tool.others, tool.examples.map((company) => company.name)]), [["Auth0", 2, ["Acme", "Delta"]], ["Stripe", 3, ["Acme", "Cargo", "Delta"]]]);
  // Two companies are a handful here, so the rarer tool leads; at three, Stripe does.
  assert.deepEqual([(await getSharedTools(2, 1, 2))[0].name, (await getSharedTools(2, 1, 3))[0].name], ["Auth0", "Stripe"]);
  // Retired and id-based addresses, merged vendors and repeats all lead to one tool.
  await assignSlugs();
  await db.query("UPDATE vendors SET stack_merged_into = $1 WHERE id = $2", [auth0, okta]);
  assert.deepEqual((await getToolsByToken(["okta", `auth0-${auth0}`, "nothing", "stripe"], (token) => Number(token.match(/-(\d+)$/)?.[1]) || null)).map((tool) => tool.name), ["Auth0", "Stripe"]);
  assert.deepEqual((await getNeighbourTools([1, 2, 3, -4], [stripe], 2)).map((tool) => [tool.name, tool.companies]), [["Auth0", 3]]);
});

dbTest("search answers questions, addresses and typos", async () => {
  const db = getDb();
  await db.query(`INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'Harvey', 'https://harvey.ai', 'yc'), (2, 'Replit', 'https://replit.com', 'yc')`);
  const ids = await syncProviders();
  for (const [company, name] of [[1, "Auth0"], [2, "Auth0"], [2, "Okta"], [1, "Datadog"]] as const)
    await db.query(`INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type, evidence_snippet) VALUES ($1, $2, 'x', 'subprocessor', 0.9, 'https://x.com', 'crawl4ai_trust', 'x')`, [company, ids.get(name)]);
  const catalog = await getVendors("all");
  const hrefs = { versus: (tools: { name: string }[]) => `versus ${tools.map((tool) => tool.name)}`, companies: () => "companies", find: (uses: { name: string }[], lacks: { name: string }[]) => `find ${uses.map((tool) => tool.name)} not ${lacks.map((tool) => tool.name)}` };
  const search = async (text: string, only: "company" | "vendor" | null = null) => (await smartSearch(text, only, catalog, hrefs)).map((hit) => (hit.type === "link" ? hit.href : `${hit.type} ${hit.name}`));
  assert.deepEqual(await search("okta vs auth0"), ["versus Okta,Auth0", "vendor Okta", "vendor Auth0"]);
  assert.deepEqual(await search("okta alternatives"), ["/category/identity-providers", "versus Okta,Auth0", "vendor Auth0"]);
  assert.deepEqual(await search("companies using auth0 but not okta"), ["find Auth0 not Okta", "vendor Auth0"]);
  assert.deepEqual(await search("https://www.replit.com/about"), ["company Replit"]);
  assert.deepEqual(await search("what does replit use"), ["company Replit"]);
  assert.deepEqual(await search("Harvy"), ["company Harvey"]);
  assert.deepEqual(await search("datadgo"), ["vendor Datadog"]);
  // Labels that list several tools are not offered and leave no gap, but are found when typed in full.
  await db.query(`WITH joined AS (INSERT INTO vendors (canonical_name, normalized_name) SELECT 'Auth0 and Okta ' || n, 'auth0 and okta ' || n FROM generate_series(1, 15) n UNION ALL SELECT 'Auth0 Teams', 'auth0 teams' RETURNING id)
    INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type, evidence_snippet) SELECT 1, id, 'x', 'subprocessor', 0.9, 'https://x.com', 'crawl4ai_trust', 'x' FROM joined`);
  assert.deepEqual(await search("auth0", "vendor"), ["vendor Auth0", "vendor Auth0 Teams"]);
  assert.deepEqual(await search("Auth0 and Okta 3", "vendor"), ["vendor Auth0 and Okta 3"]);
  // The company picker gets companies only.
  assert.deepEqual(await search("auth0", "company"), []);
  assert.deepEqual(await search("repllit", "company"), ["company Replit"]);
  for (const text of ["", "   ", "%_", "'; DROP TABLE vendors; --"]) assert.deepEqual(await search(text), []);
});

dbTest("changes are read from archived lists, and corrections wait for a person", async () => {
  const db = getDb();
  await db.query("INSERT INTO companies (id, name, website, source_kind) VALUES (1, 'Acme', 'https://acme.com', 'yc')");
  const ids = await syncProviders();
  const snapshot = async (at: string, names: string[], reliable = true) => {
    const { rows } = await db.query("INSERT INTO stack_history_snapshots (company_id, page_url, captured_at, vendors, reliable) VALUES (1, 'https://acme.com/subprocessors', $1, $2, $3) RETURNING id", [at, names.length, reliable]);
    for (const name of names) await db.query("INSERT INTO stack_history_vendors (snapshot_id, vendor_id) VALUES ($1, $2)", [rows[0].id, ids.get(name)]);
  };
  assert.deepEqual(await getSwitches(), []);
  await snapshot("2023-01-01", ["Auth0", "Stripe", "Datadog"]);
  await snapshot("2023-04-01", ["Okta", "Stripe", "Datadog"]);
  await snapshot("2023-07-01", ["Okta", "Stripe", "Datadog"]);
  // An unreadable copy cannot bring the tool back.
  await snapshot("2023-09-01", ["Auth0"], false);
  assert.deepEqual((await getSwitches()).map((change) => [change.company.name, change.dropped.map((tool) => tool.name), change.added.map((tool) => tool.name)]), [["Acme", ["Auth0"], ["Okta"]]]);

  // One company is far too few to show a share, but its lists are read.
  const kept = await getKeptRates(new Date("2023-08-01"));
  assert.deepEqual([kept.companies, kept.tools], [0, []]);
  await snapshot("2025-01-10", ["Okta", "Stripe", "Datadog"]);
  assert.deepEqual((({ companies, all }) => ({ companies, all }))(await getKeptRates(new Date("2025-02-01"))), { companies: 1, all: { listed: 3, kept: 2 } });

  const correction = { kind: "company" as const, entityId: 1, reason: "outdated" as const, message: "Moved to Okta", sourceUrl: null };
  assert.equal(await saveCorrection(correction), "saved");
  assert.equal(await saveCorrection(correction), "saved");
  assert.equal(await saveCorrection({ ...correction, entityId: 99 }), "unknown");
  const open = await listCorrections();
  assert.deepEqual(open.map((row) => [row.name, row.message]), [["Acme", "Moved to Okta"]]);
  await db.query("INSERT INTO stack_corrections (kind, entity_id, reason, message) SELECT 'company', 1, 'other', 'x' || n FROM generate_series(1, $1::int) n", [DAILY_LIMIT]);
  assert.equal(await saveCorrection({ ...correction, message: "One more" }), "full");
  assert.equal(await closeCorrection(Number(open[0].id), "accepted"), 1);
  assert.equal(await closeCorrection(Number(open[0].id), "rejected"), 0);
});

dbTest("the tool map counts companies' own lists and leaves out customers vendors publish", async () => {
  const db = getDb();
  const ids = await syncProviders();
  for (let id = 1; id <= 24; id++) {
    await db.query("INSERT INTO companies (id, name, website, source_kind, founded_year) VALUES ($1, $2, $3, 'yc', $4)", [id, `Company${id}`, `https://company${id}.com`, id <= 6 ? 2024 : 2008]);
    await db.query("INSERT INTO company_vendors (company_id, vendor_id, raw_vendor_name, relationship_type, confidence, evidence_url, source_type, evidence_snippet) VALUES ($1, $2, 'x', 'subprocessor', 0.9, 'https://x.com', 'crawl4ai_trust', 'x')", [id, ids.get("Okta")]);
    await db.query("INSERT INTO stack_customer_evidence (vendor_id, kind, evidence_url, customer_key, customer_name, evidence_text, company_id, resolution, confidence) VALUES ($1, 'logo', 'https://auth0.com/customers', $2, $2, 'x', $3, 'domain', 0.9)", [ids.get("Auth0"), `company${id}`, id]);
  }
  const map = await getToolMap(new Date("2026-06-01"));
  assert.deepEqual([map.youngFrom, map.companies, map.dated, map.young, map.rivals], [2022, 24, 24, 6, []]);
  assert.deepEqual(map.tools.map((tool) => [tool.name, tool.category, tool.companies, tool.young]), [["Okta", "identity-providers", 24, 6]]);
});
