import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { aliasesFor, planDecisions, type MergeVendor, type Override } from "../lib/stack/merge";

type Fixture = { vendors: { id: number; name: string; links: number; domain?: string; registry?: boolean; pages?: number[] }[]; labels: Record<string, number | null> };
const fixture: Fixture = JSON.parse(readFileSync(new URL("./fixtures/stack-entities.json", import.meta.url), "utf8"));
const universe = fixture.vendors.map((vendor): MergeVendor => ({ ...vendor, domain: vendor.domain ?? null, registry: vendor.registry ?? false, aliases: aliasesFor(vendor.domain ?? null) }));

test("entity resolution stays accurate on names labelled from production", () => {
  const plan = planDecisions(universe);
  const name = new Map(universe.map((vendor) => [vendor.id, vendor.name]));
  const truth = (id: number) => fixture.labels[id] ?? id;
  const labelled = Object.keys(fixture.labels).map(Number);
  const folded = labelled.filter((id) => plan.has(id));
  // A merge is right when the vendor it lands on is the same entity, whichever spelling stands for the group.
  const right = (id: number) => truth(plan.get(id)!.target) === truth(id);
  const wrong = folded.filter((id) => !right(id)).map((id) => `${name.get(id)} => ${name.get(plan.get(id)!.target)}`);
  const expected = labelled.filter((id) => fixture.labels[id] !== null);
  const missed = expected.filter((id) => !plan.has(id) || !right(id));
  const precision = (folded.length - wrong.length) / folded.length, recall = (expected.length - missed.length) / expected.length;
  if (process.env.STACK_ENTITY_REPORT) console.log(`precision ${precision.toFixed(4)} (${folded.length - wrong.length}/${folded.length}), recall ${recall.toFixed(4)} (${expected.length - missed.length}/${expected.length})\nmissed: ${missed.map((id) => name.get(id)).join("; ")}`);
  // Raise these floors as the rules improve; never lower them to make a change pass.
  assert.ok(precision >= 0.99, `precision ${precision.toFixed(4)}: wrong merges\n${wrong.join("\n")}`);
  assert.ok(recall >= 0.88, `recall ${recall.toFixed(4)}: missed\n${missed.map((id) => name.get(id)).join("\n")}`);
  // The known wrong merges are listed so a new one is noticed, not averaged away.
  assert.deepEqual(wrong.sort(), ["Sigma AI Group LLC => Sigma", "X (formerly Twitter) => X.AI LLC"]);
});

test("legal forms, places, legal names and same-page branches resolve to one entity", () => {
  let next = 1;
  const vendor = (name: string, extra: Partial<MergeVendor> = {}): MergeVendor => ({ id: next++, name, domain: null, links: 1, registry: false, ...extra });
  const anchors = [vendor("Sentry", { domain: "sentry.io", registry: true }), vendor("Stripe", { domain: "stripe.com", registry: true, pages: ["p1"] }),
    vendor("China Mobile", { domain: "chinamobile.com" }), vendor("Mobile", { domain: "mobile.example" }), vendor("Mailgun", { domain: "mailgun.com" })];
  const cases: [MergeVendor, string | null, string?][] = [
    [vendor("Grammarly Inc.", { links: 2 }), null],
    [vendor("Grammarly Poland Sp z.o.o."), "Grammarly Inc.", "subsidiary"],
    [vendor("Limited Liability Company “Grammarly Ukraine”"), "Grammarly Inc.", "subsidiary"],
    [vendor("Grammarly Germany GmbH"), "Grammarly Inc.", "subsidiary"],
    [vendor("Klarna Bank AB", { links: 3 }), null], [vendor("Klarna Bank"), "Klarna Bank AB", "same"],
    // A legal form is only read at the end of a name: "AB Tasty" is a brand.
    [vendor("AB Tasty"), null],
    // A place is never the brand.
    [vendor("China Mobile Ltd."), "China Mobile", "same"],
    // A page that names the legal entity beside the product teaches the legal name; a parent company in brackets teaches nothing.
    [vendor("Functional Software, Inc. (Sentry)"), "Sentry", "same"], [vendor("Functional Software"), "Sentry", "same"],
    [vendor("Mailgun (Sinch)"), "Mailgun", "same"], [vendor("Sinch"), null],
    // Naming a company beside one of its own products does not make the company that product.
    [vendor("Sentry Inc. (Sentry Replay Tools)"), "Sentry", "same"], [vendor("Acme LLC (Acme Sentry)"), "Acme", "same"], [vendor("Acme"), null],
    // A legal entity listed on the same page as its brand is a branch of it; elsewhere, or without a legal form, it is left alone.
    [vendor("Stripe Payments Europe, Ltd.", { pages: ["p1"] }), "Stripe", "subsidiary"],
    [vendor("Stripe Climate Orders LLC", { pages: ["p2"] }), null], [vendor("Stripe Radar", { pages: ["p1"] }), null],
  ];
  const all = [...anchors, ...cases.map(([item]) => item)];
  const plan = planDecisions(all);
  const nameOf = (id: number | undefined) => all.find((item) => item.id === id)?.name ?? null;
  assert.deepEqual(cases.map(([item]) => [item.name, nameOf(plan.get(item.id)?.target), plan.get(item.id)?.relation]), cases.map(([item, target, relation]) => [item.name, target, relation]));
  assert.equal(plan.get(cases[9][0].id)!.method, "legal_name");
  assert.equal(plan.get(cases[15][0].id)!.method, "same_page");

  // A person's decision beats every rule: keep one apart, fold another in, and fold even a tracked vendor.
  const [poland, sinch, mailgun] = [cases[1][0], cases[11][0], anchors[4]];
  const overrides = new Map<number, Override>([[poland.id, { target: null, relation: "same" }], [sinch.id, { target: mailgun.id, relation: "product_of" }], [mailgun.id, { target: anchors[0].id, relation: "same" }]]);
  const decided = planDecisions(all, overrides);
  assert.equal(decided.has(poland.id), false);
  assert.deepEqual(decided.get(mailgun.id), { target: anchors[0].id, relation: "same", method: "manual", confidence: 1 });
  // Chains are followed to the end, so the view never needs two steps.
  assert.deepEqual(decided.get(sinch.id), { target: anchors[0].id, relation: "product_of", method: "manual", confidence: 1 });
  assert.equal(nameOf(decided.get(cases[2][0].id)?.target), "Grammarly Inc.");
});
