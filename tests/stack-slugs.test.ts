import assert from "node:assert/strict";
import { test } from "node:test";

import { planSlugs, slugify, type SlugRow } from "../lib/stack/slugs";

const company = (id: number, name: string, website: string | null = null) => ({ id, name, website });
/** Applies a plan the way assignSlugs does, to test what a later run sees. */
function apply(rows: SlugRow[], changes: { id: number; slug: string }[]) {
  const next = rows.map((row) => ({ ...row }));
  for (const change of changes) {
    for (const row of next) if (row.entity_id === change.id) row.current = false;
    const existing = next.find((row) => row.slug === change.slug);
    if (existing) existing.current = true; else next.push({ slug: change.slug, entity_id: change.id, current: true });
  }
  return next;
}

test("names become plain, stable slugs", () => {
  assert.equal(slugify("Cognition", "company"), "cognition");
  assert.equal(slugify("Weights & Biases", "company"), "weights-biases");
  assert.equal(slugify("Café Société", "company"), "cafe-societe");
  assert.equal(slugify("株式会社", "company"), "company");
});

test("the first company keeps the bare name; a later namesake is told apart by its domain, then a number", () => {
  const first = planSlugs("company", [company(-638, "Cognition", "https://cognition.ai"), company(9, "Mercury", "https://mercury.com"), company(10, "Mercury", "https://mercury.ai")], []);
  assert.deepEqual(first, [{ id: -638, slug: "cognition" }, { id: 9, slug: "mercury" }, { id: 10, slug: "mercury-ai" }]);
  const rows = apply([], first);
  // Nothing changes on the next run.
  assert.deepEqual(planSlugs("company", [company(-638, "Cognition", "https://cognition.ai"), company(9, "Mercury", "https://mercury.com"), company(10, "Mercury", "https://mercury.ai")], rows), []);
  // A newcomer never takes an address already given out, even if it is listed first.
  assert.deepEqual(planSlugs("company", [company(11, "Cognition", "https://cognition.com"), company(-638, "Cognition", "https://cognition.ai")], rows),
    [{ id: 11, slug: "cognition-com" }]);
  assert.deepEqual(planSlugs("company", [company(12, "Mercury", null)], rows), [{ id: 12, slug: "mercury-2" }]);
});

test("an address leaves its company never; a renamed company moves and keeps its old address for redirects", () => {
  let rows = apply([], planSlugs("company", [company(1, "Facebook", "https://facebook.com")], []));
  const renamed = planSlugs("company", [company(1, "Meta", "https://facebook.com")], rows);
  assert.deepEqual(renamed, [{ id: 1, slug: "meta" }]);
  rows = apply(rows, renamed);
  assert.deepEqual(rows, [{ slug: "facebook", entity_id: 1, current: false }, { slug: "meta", entity_id: 1, current: true }]);
  // The old name stays reserved for its company: another "Facebook" is suffixed.
  assert.deepEqual(planSlugs("company", [company(2, "Facebook", null)], rows), [{ id: 2, slug: "facebook-2" }]);
  // Renamed back, it reclaims its own old address.
  assert.deepEqual(planSlugs("company", [company(1, "Facebook", "https://facebook.com")], rows), [{ id: 1, slug: "facebook" }]);
});

test("a suffixed address stays put when the company only gains a website", () => {
  const rows = apply([], [{ id: 1, slug: "mercury" }, { id: 2, slug: "mercury-2" }]);
  assert.deepEqual(planSlugs("company", [company(2, "Mercury", "https://mercury.ai")], rows), []);
});
