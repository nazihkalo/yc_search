import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { companyResolver, nameKey } from "../lib/stack/extract";
import { identityEntries, planCompanyLinks, printsLegalName, type CompanySite, type IdentityCompany } from "../lib/stack/identity";
import { aliasesFor, displayName, planDecisions, planNames, planSiteChecks, type MergeVendor, type Override } from "../lib/stack/merge";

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

test("a look-alike name folds into a brand only when the brand's own site prints it as its legal entity", () => {
  let next = 1;
  const vendor = (name: string, extra: Partial<MergeVendor> = {}): MergeVendor => ({ id: next++, name, domain: null, links: 1, registry: false, ...extra });
  const uber = vendor("Uber", { domain: "uber.com", registry: true }), hetzner = vendor("Hetzner", { links: 9 }), bank = vendor("Bank of Ireland"), other = vendor("Bank of America");
  const online = vendor("Hetzner Online GmbH"), freight = vendor("Uber Freight"), data = vendor("Data Mining Inc."), dataBrand = vendor("Data", { links: 5 });
  const all = [uber, hetzner, bank, other, online, freight, data, dataBrand];
  // Names worth a look: each starts with the whole name of a vendor that stands on its own. A word as common as "Data" is nobody's brand.
  assert.deepEqual([...planSiteChecks(all)].sort((a, b) => a[0] - b[0]), [[uber.id, [freight.id]], [hetzner.id, [online.id]]]);
  // Until a site confirms it, nothing folds; and a place after "of" is part of the name.
  assert.equal(planDecisions(all).size, 0);
  const decided = planDecisions(all, new Map(), new Map([[online.id, hetzner.id], [uber.id, hetzner.id], [freight.id, 999]]));
  assert.deepEqual([...decided], [[online.id, { target: hetzner.id, relation: "same", method: "site", confidence: 0.96 }]]);
  // A person's decision to keep it apart still wins, and a confirmed name is not asked about again.
  assert.equal(planDecisions(all, new Map([[online.id, { target: null, relation: "same" }]]), new Map([[online.id, hetzner.id]])).size, 0);
  assert.deepEqual([...planSiteChecks(all, new Map(), new Map([[online.id, hetzner.id]]))], [[uber.id, [freight.id]]]);

  const footer = "Products Pricing © 2026 Hetzner Online GmbH. All rights reserved. Imprint";
  assert.equal(printsLegalName(footer, "Hetzner Online GmbH"), true);
  assert.equal(printsLegalName("Welcome to Hetzner. Online shop for servers.", "Hetzner Online GmbH"), false);
  // A bare name needs a legal form after it or a copyright mark before it: a product is named on its maker's site too.
  assert.equal(printsLegalName("Copyright ©2012-2026 Zoom Video Communications, Inc. All rights reserved.", "Zoom Video Communications"), true);
  assert.equal(printsLegalName("© 2026 Hevo Data Inc.", "Hevo Data"), true);
  assert.equal(printsLegalName("Move freight with Uber Freight. © 2026 Uber Technologies Inc.", "Uber Freight"), false);
  assert.equal(printsLegalName("© 2026 Uber Technologies Inc.", "Uber"), false);
});

test("a company whose site now leads to another company counts as that company", () => {
  const company = (id: number, name: string, domain: string | null, tools = 1, status: string | null = "Active"): IdentityCompany => ({ id, name, domain, status, tools });
  const companies = [company(1, "Figma", "figma.com", 24), company(2, "Visly", "visly.app", 52, "Acquired"), company(3, "Replit", "replit.com", 30), company(-4, "Replit", "replit.com", 2),
    company(5, "Evie", "apple.com"), company(6, "TypeLess", "apple.com"), company(7, "Nophin", "nophin.com", 1, "Inactive"), company(8, "Y Combinator", "ycombinator.com"),
    company(9, "Fond", "fond.co", 5, "Acquired"), company(10, "Reward Gateway", "rewardgateway.com", 3), company(11, "Thatch Health", "thatch.ai"), company(12, "Thatch", "thatch.com", 4),
    company(13, "Storyline", "shared.com"), company(14, "Other", "shared.com"), company(15, "Mover", "mover.io"), company(16, "Blogger", "blogger.dev"), company(17, "Host", "host.com", 9)];
  const site = (url: string): CompanySite => ({ finalUrl: url, finalDomain: new URL(url).hostname.replace(/^www\./, "") });
  const sites = new Map<number, CompanySite>([[2, site("https://www.figma.com/")], [1, site("https://www.figma.com/")], [7, site("https://www.ycombinator.com/companies/nophin")],
    [9, site("https://www.rewardgateway.com/blog/fond-joins")], [11, site("https://thatch.com/")], [15, site("https://shared.com/")], [16, site("https://host.com/customers/blogger")], [3, site("https://replit.com/")]]);
  const plan = planCompanyLinks(companies, sites);
  assert.deepEqual([...plan].map(([id, link]) => [id, link.target, link.relation, link.method]).sort((a, b) => Number(a[0]) - Number(b[0])), [
    // The same company indexed twice: one name, one domain. Different companies on one domain (an app store page) are left alone.
    [-4, 3, "same", "domain"],
    // Bought: the site lands on the buyer's front page.
    [2, 1, "acquired", "redirect"],
    // A deep link is trusted only for a company known to have been bought; a profile on a platform or a customer page is not a move.
    [9, 10, "acquired", "redirect"],
    // Renamed: the old name is the start of the new one, or the reverse.
    [11, 12, "same", "redirect"],
  ]);
  assert.equal(plan.get(2)!.evidence, "https://www.figma.com/");
  // A person's decision wins both ways, and chains end at the last company.
  const decided = planCompanyLinks(companies, sites, new Map([[2, { target: null, relation: "same" }], [1, { target: 12, relation: "acquired" }], [15, { target: 1, relation: "same" }]]));
  assert.equal(decided.has(2), false);
  assert.deepEqual([decided.get(1)!.target, decided.get(1)!.method, decided.get(15)!.target], [12, "manual", 12]);
});

test("vendors are shown under their plain name, and never under a name another vendor shows", () => {
  assert.deepEqual(["Grammarly Inc.", "Kling AI Pte. Ltd.", "Fireworks AI, Inc.", "DeepL SE", "Google LLC", "X.AI LLC", "Bull GmbH", "AB Tasty", "Close", "Castle Global, Inc. (Hive)", "Parse", "Inc.", "Tease"].map(displayName),
    ["Grammarly", "Kling AI", "Fireworks AI", "DeepL", "Google", "X.AI", "Bull", "AB Tasty", "Close", "Castle Global, Inc. (Hive)", "Parse", "Inc.", "Tease"]);
  let next = 1;
  const vendor = (name: string, extra: Partial<MergeVendor> = {}): MergeVendor => ({ id: next++, name, domain: null, links: 1, registry: false, ...extra });
  const bird = vendor("MessageBird UK Limited", { links: 9 }), plainBird = vendor("MessageBird"), birdBv = vendor("MessageBird B.V");
  const fireworks = vendor("Fireworks AI, Inc.", { domain: "fireworks.ai" }), short = vendor("Fireworks"), stripe = vendor("Stripe", { domain: "stripe.com", registry: true });
  const meta = vendor("Meta", { links: 5 }), metaInc = vendor("Meta, Inc.", { domain: "meta.com" });
  const zf = vendor("ZF Digital Solutions France SARL", { links: 4 }), zfItaly = vendor("ZF Digital Solutions Italy S.R.L"), xai = vendor("X.AI LLC", { links: 3 }), x = vendor("X");
  const lone = vendor("Acme Robotics Germany GmbH"), kern = vendor("Kern Data France SAS", { links: 2 }), kernSpain = vendor("Kern Data Spain S.L"), kernOwner = vendor("Kern Data", { domain: "kerndata.com", registry: true });
  const all = [bird, plainBird, birdBv, fireworks, short, stripe, meta, metaInc, zf, zfItaly, xai, x, lone, kern, kernSpain, kernOwner];
  const decisions = planDecisions(all);
  assert.deepEqual([...planNames(all, decisions)].sort((a, b) => a[0] - b[0]), [
    // A group nobody tracks takes its plainest spelling; a tracked vendor only loses its legal form.
    [bird.id, "MessageBird"], [fireworks.id, "Fireworks AI"],
    // The short spelling folded into "Meta, Inc.", so the name Meta is free for it.
    [metaInc.id, "Meta"],
    // Country entities show under the name they share, never under a sibling's country, and one shared letter does not make "X" and "X.AI" one vendor.
    [zf.id, "ZF Digital Solutions"], [xai.id, "X.AI"],
    // One country entity on its own keeps its country.
    [lone.id, "Acme Robotics Germany"],
  ]);
  assert.equal(decisions.get(zfItaly.id)?.target, zf.id);
  assert.equal(decisions.has(x.id), false);
  // Kept apart by a person, a vendor called Meta already stands, and the name is not taken twice.
  assert.equal(decisions.get(meta.id)?.target, metaInc.id);
  const apart = planNames(all, planDecisions(all, new Map([[meta.id, { target: null, relation: "same" }]])));
  assert.equal(apart.has(metaInc.id), false);
  // Members folded by hand count toward the shared name; a product folded into its maker does not.
  const nord = vendor("Nordwind Pay UK", { links: 3 }), nordIreland = vendor("Nordwind Pay Eire"), reach = vendor("Farreach Media Canada", { links: 3 }), reachApp = vendor("Farreach Media Studio France");
  const hand = [nord, nordIreland, reach, reachApp];
  const byHand = planDecisions(hand, new Map<number, Override>([[nordIreland.id, { target: nord.id, relation: "subsidiary" }], [reachApp.id, { target: reach.id, relation: "product_of" }]]));
  assert.deepEqual([...planNames(hand, byHand)], []);
  const nordSpain = vendor("Nordwind Pay Spain");
  const spain = [...hand, nordSpain];
  assert.deepEqual([...planNames(spain, planDecisions(spain, new Map<number, Override>([[nordSpain.id, { target: nord.id, relation: "subsidiary" }], [nordIreland.id, { target: nord.id, relation: "subsidiary" }]])))], [[nord.id, "Nordwind Pay"]]);
});

test("the customer matcher sees one company where the index holds a duplicate, an old name or a new address", () => {
  const companies = [{ id: 1, name: "Replit", website: "https://replit.com" }, { id: 2, name: "Replit", website: "https://replit.com" }, { id: 3, name: "Figma", website: "https://figma.com" },
    { id: 4, name: "Visly", website: "https://visly.app" }, { id: 5, name: "Thatch Health", website: "https://thatch.ai" }, { id: 6, name: "Sold", website: "https://sold.io" }, { id: 7, name: "Deep", website: "https://deep.io" }];
  const site = (url: string): CompanySite => ({ finalUrl: url, finalDomain: new URL(url).hostname.replace(/^www\./, "") });
  const sites = new Map([[5, site("https://thatch.com/")], [6, site("https://stranger.com/")], [7, site("https://deeper.com/blog/deep")], [4, site("https://www.figma.com/")]]);
  const plainIndex = companyResolver(companies), aware = companyResolver(identityEntries(companies, new Map([[2, 1], [4, 3]]), sites));
  const at = (resolve: typeof aware, domain: string) => resolve({ kind: "logo", key: "", domain });
  const named = (resolve: typeof aware, name: string) => resolve({ kind: "case_study", key: nameKey(name), domain: null });
  // Indexed twice, Replit was nobody's; now it is one company.
  assert.equal(at(plainIndex, "replit.com").resolution, "ambiguous_domain");
  assert.deepEqual([at(aware, "replit.com").companyId, named(aware, "Replit").companyId], [1, 1]);
  // A story about Visly, or its old address, is evidence about Figma.
  assert.deepEqual([at(aware, "visly.app").companyId, named(aware, "Visly").companyId, at(aware, "figma.com").companyId], [3, 3, 3]);
  // A move that keeps the name is the same company; a site sold to a stranger, or a deep link, is not.
  assert.deepEqual([at(aware, "thatch.com").companyId, at(aware, "thatch.ai").companyId, at(aware, "stranger.com").companyId, at(aware, "deeper.com").companyId], [5, 5, null, null]);
});
