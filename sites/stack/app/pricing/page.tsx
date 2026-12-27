import type { Metadata } from "next";
import Link from "next/link";

import { inCategory } from "../../../../lib/stack/also";
import { STACK_CATEGORIES } from "../../../../lib/stack/providers";
import { getCatalog, getPricingCounts } from "../../cached";
import { Logo } from "../../components/logo";
import { plural, pricingHref } from "../../links";
import { PRICING_MIN_TOOLS } from "../../sitemap";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Compare software prices", description: "What software tools cost, by category: published plans and usage prices converted to the same units, with a calculator for your own use.", alternates: { canonical: "/pricing" } };

export default async function PricingPage() {
  const [counts, catalog] = await Promise.all([getPricingCounts(), getCatalog()]);
  const published = new Map(counts.map((row) => [row.category, row.published]));
  const groups = [...new Set(STACK_CATEGORIES.map((category) => category.group))].map((group) => ({ group, categories: STACK_CATEGORIES.filter((category) => category.group === group && (published.get(category.id) ?? 0) >= PRICING_MIN_TOOLS) })).filter((item) => item.categories.length);
  return (
    <>
      <section className="opening"><h1>What would it cost?</h1><p>Pick a category, click what you would use, and see its tools ranked by their published prices.</p></section>
      {groups.length ? groups.map(({ group, categories }) => (
        <section className="group" key={group}><h2>{group}</h2>
          <ul className="price-jobs">{categories.map((category) => (
            <li key={category.id}><Link href={pricingHref(category.id)}><strong>{category.label}</strong>
              <span className="faces-row" aria-hidden="true">{catalog.filter((tool) => inCategory(tool, category.id)).slice(0, 5).map((tool) => <Logo key={tool.id} domain={tool.domain} tool={tool.name} size={24} />)}</span>
              <span className="count">{plural(published.get(category.id)!, "tool")} with prices</span></Link></li>
          ))}</ul>
        </section>
      )) : <p className="empty">No prices have been collected yet.</p>}
      <p className="caveat">Prices are copied from each vendor’s own pricing page and checked weekly. <Link href="/method#pricing">How prices are compared</Link></p>
    </>
  );
}
