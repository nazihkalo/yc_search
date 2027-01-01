import assert from "node:assert/strict";
import { test } from "node:test";

import { announcedLabel, companyFounded, companyFunding, stageLabel } from "../lib/company-facts";
import { buildCompanyLinks } from "../lib/company-links";
import { addressLocation, extractSiteProfile, isSameSite, socialAccount } from "../lib/site-profile";

const NOW = new Date("2026-12-25");
const ld = (value: unknown) => `<script type="application/ld+json">${JSON.stringify(value)}</script>`;
const read = (html: string, name = "Acme Robotics", url = "https://acme.io/") => extractSiteProfile(html, url, name, NOW);

test("reads description, structured data, accounts and careers page", () => {
  const profile = read(`<meta name="description" content="Industrial robots that learn from one demonstration.">
    ${ld({ "@graph": [{ "@type": "WebSite", publisher: { "@type": ["Corporation"], url: "https://www.acme.io", foundingDate: "2019-04-02", address: { addressLocality: "Berlin", addressRegion: "Berlin", addressCountry: "DE" }, sameAs: ["https://twitter.com/AcmeHQ"] } }] })}
    <a href="https://de.linkedin.com/company/acme-robotics/about?x=1">in</a><a href="https://github.com/acme/arm">code</a>
    <a href="https://www.youtube.com/@acme">yt</a><a href="/company/careers/?ref=nav#open">Jobs</a>`);
  assert.deepEqual(profile, {
    description: "Industrial robots that learn from one demonstration.", location: "Berlin, Germany", foundedYear: 2019,
    linkedinUrl: "https://www.linkedin.com/company/acme-robotics", xUrl: "https://x.com/AcmeHQ", githubUrl: "https://github.com/acme",
    youtubeUrl: "https://www.youtube.com/@acme", careersUrl: "https://acme.io/company/careers/",
  });
});

test("share buttons, posts, people and other companies' accounts are not the company's", () => {
  for (const href of ["https://twitter.com/intent/tweet?url=x", "https://x.com/acme/status/1", "https://www.linkedin.com/in/jane", "https://www.linkedin.com/shareArticle?u=1", "https://www.youtube.com/watch?v=1", "https://notx.com/acme", "javascript:void(0)"]) assert.equal(socialAccount(href), null, href);
  const many = read('<a href="https://x.com/partnerone">1</a><a href="https://x.com/partnertwo">2</a><a href="https://github.com/facebook/react">React</a><a href="https://x.com/wix">Wix</a>');
  assert.equal(many.xUrl, null, "two accounts, neither named like the company");
  assert.equal(many.githubUrl, null, "a library the page mentions");
  assert.equal(read('<a href="https://x.com/wix">Wix</a>').xUrl, null, "the site builder's own account");
  assert.equal(read('<a href="https://x.com/partnerone">1</a><a href="https://x.com/acmerobotics">2</a>').xUrl, "https://x.com/acmerobotics");
});

test("facts declared about another organization, and impossible years, are ignored", () => {
  const other = read(ld({ "@type": "Organization", url: "https://bigparent.com", foundingDate: "1950", address: { addressLocality: "Paris" } }));
  assert.equal(other.foundedYear, null); assert.equal(other.location, null);
  const nested = read(ld({ "@type": "Organization", parentOrganization: { "@type": "Organization", foundingDate: "1950" } }));
  assert.equal(nested.foundedYear, null);
  for (const foundingDate of ["2031", "0001-01-01", "20190402", "", null]) assert.equal(read(ld({ "@type": "Organization", foundingDate })).foundedYear, null, String(foundingDate));
  assert.equal(read('<script type="application/ld+json">{broken</script>').foundedYear, null);
});

test("addresses drop empty and repeated parts and spell out countries", () => {
  assert.equal(addressLocation({ addressLocality: "Singapore", addressRegion: "", addressCountry: { "@type": "Country", name: "SG" } }), "Singapore");
  assert.equal(addressLocation([{ addressLocality: "Austin", addressRegion: "TX", addressCountry: "United States of America" }]), "Austin, TX, United States");
  assert.equal(addressLocation({ streetAddress: "1 Main St" }), null);
  assert.equal(addressLocation({ addressLocality: "{{city}}" }), null);
  assert.equal(addressLocation("1 Main St, Austin"), null);
});

test("a site that moved keeps its name; one that leads to another name is someone else's", () => {
  assert.ok(isSameSite("http://www.acme.com", "https://acme.io/en"));
  assert.ok(!isSameSite("https://acme.com", "https://bigbuyer.com/acme"));
});

test("profiles word facts by how good their source is", () => {
  const none = { founded_year: null, founded_year_estimate: null, founded_year_estimate_source: null, site_founded_year: null };
  assert.equal(companyFounded(none), null);
  assert.deepEqual(companyFounded({ ...none, founded_year: 2015, founded_year_estimate: 2010, founded_year_estimate_source: "wikidata" }), { year: 2015, approximate: false });
  assert.deepEqual(companyFounded({ ...none, founded_year_estimate: 2022, founded_year_estimate_source: "domain_age" }), { year: 2022, approximate: true });
  assert.deepEqual(companyFounded({ ...none, founded_year_estimate: 2022, founded_year_estimate_source: "domain_age", site_founded_year: 2020 }), { year: 2020, approximate: false });
  assert.equal(companyFunding({ funding: "$2B", site_funding_total_usd: 5 }), "$2B");
  assert.equal(companyFunding({ funding: null, site_funding_total_usd: 12_500_000 }), "$12.5M raised, per its website");
  assert.equal(announcedLabel("2024-03"), "Mar 2024"); assert.equal(announcedLabel("2024"), "2024"); assert.equal(announcedLabel("last spring"), null);
  assert.equal(stageLabel("series a"), "Series A"); assert.equal(stageLabel("unknown"), "Funding round");
});

test("the company's own accounts replace ones guessed from page text", () => {
  const links = buildCompanyLinks({ website: "https://acme.io", contentMarkdown: "[x](https://x.com/someoneelse) [b](https://bbb.com/p)", ownLinks: [{ label: "X", url: "https://x.com/acme", kind: "x" }, { label: "Careers", url: "https://acme.io/careers", kind: "other" }] });
  assert.deepEqual(links.map((link) => link.url), ["https://acme.io/", "https://x.com/acme", "https://acme.io/careers"]);
});

test("a company's links are one per destination, each named for where it goes", () => {
  const contentMarkdown = "[Home](https://www.acme.io) [Pricing](https://acme.io/#pricing) [FAQ](https://acme.io/#faq) [Ref](https://acme.io/?ref=nav) [Product](https://acme.io/product) " +
    "[Share](https://twitter.com/intent/tweet?text=hi) [Investor](https://x.com/investor) [X](https://twitter.com/acmehq?s=20) [In](https://www.linkedin.com/company/acme/about/) [Ann](https://linkedin.com/in/ann) " +
    "[Code](https://github.com/acme/app/issues/1) [Repo](https://github.com/acme/app) [Docs](https://docs.acme.io/start) [Chat](https://discord.gg/abc) [Press](https://news.example.com/acme)";
  const links = buildCompanyLinks({ website: "https://acme.io", ycUrl: "https://www.ycombinator.com/companies/acme", contentMarkdown, additionalContentMarkdown: "[YC](https://twitter.com/ycombinator)" });
  assert.deepEqual(links.map((link) => [link.label, link.url]), [
    ["acme.io", "https://acme.io/"], ["YC profile", "https://www.ycombinator.com/companies/acme"], ["LinkedIn", "https://www.linkedin.com/company/acme"],
    ["X", "https://x.com/acmehq"], ["GitHub", "https://github.com/acme/app"], ["Discord", "https://discord.gg/abc"], ["Docs", "https://docs.acme.io/"],
  ]);
});
