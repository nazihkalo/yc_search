import type { About } from "../../../lib/stack/about";

/** Structured data for search engines. `<` is escaped so page text cannot close the script tag. */
export function JsonLd({ data }: { data: object }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export const faqData = (faq: { question: string; answer: string }[]) => ({
  "@context": "https://schema.org", "@type": "FAQPage",
  mainEntity: faq.map((item) => ({ "@type": "Question", name: item.question, acceptedAnswer: { "@type": "Answer", text: item.answer } })),
});

export const breadcrumbData = (items: { name: string; url: string }[]) => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, name: item.name, item: item.url })),
});

/** The business a company page is about, in the words and links it publishes itself. */
export const organizationData = (name: string, host: string, about: About) => ({
  "@context": "https://schema.org", "@type": "Organization", name, url: `https://${host}`,
  ...(about.description ? { description: about.description } : {}), ...(about.foundedYear ? { foundingDate: String(about.foundedYear) } : {}),
  ...(about.links.length ? { sameAs: about.links.filter((link) => link.label !== "Careers").map((link) => link.url) } : {}),
});

/** Who publishes the site and what it is, for the homepage. */
export const siteData = (site: { name: string; url: string; description: string }) => ({
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "Organization", "@id": `${site.url}/#organization`, name: site.name, url: site.url, logo: `${site.url}/icon.svg` },
    { "@type": "WebSite", "@id": `${site.url}/#website`, name: site.name, url: site.url, description: site.description, publisher: { "@id": `${site.url}/#organization` }, inLanguage: "en" },
  ],
});

/** A ranked list of pages, in the order the page shows them. */
export const itemListData = (name: string, items: { name: string; url: string }[]) => ({
  "@context": "https://schema.org", "@type": "ItemList", name, numberOfItems: items.length,
  itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, name: item.name, url: item.url })),
});
