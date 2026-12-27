import assert from "node:assert/strict";
import { test } from "node:test";

import { choicesFor, measuresFor, needFrom, oneMeasure, sharedUnit, startingNeed, unitPrices } from "../lib/stack/pricing/compare";
import { inDollars, money } from "../lib/stack/pricing/currency";
import { estimate, headline } from "../lib/stack/pricing/estimate";
import { statesNumber, verify, type RawExtraction, type RawPlan, type RawRate } from "../lib/stack/pricing/extract";
import { bandStart, factsOf, normalize, offerStatus, planPrices, ratePrice } from "../lib/stack/pricing/normalize";
import { metricById, quoted } from "../lib/stack/pricing/metrics";
import { MONEY, isFuller, looksLikePricing, pageLines, plainLines, priceHash, pricingLinks } from "../lib/stack/pricing/page";

const plan = (over: Partial<RawPlan>): RawPlan => ({ product: null, name: "Pro", kind: "paid", charged_per: "account", charged_per_label: null, starting_at: false, minimum_units: null, maximum_units: null, minimum_spend: false, prices: [], included: [], highlights: [], quote: "", ...over });
const rate = (over: Partial<RawRate>): RawRate => ({ product: null, plan: null, metric: "emails", label: "Extra emails", item: null, amount: 0.9, quantity: 1000, size_unit: "none", interval: "none", billed: "unstated", main: true, over_quantity: null, quote: "$0.90 per 1,000 emails", ...over } as RawRate);
const month = (amount: number, billed: "monthly" | "yearly" | "unstated" = "monthly") => ({ amount, interval: "month" as const, billed, quote: `$${amount}/mo` });
const raw = (over: Partial<RawExtraction>): RawExtraction => ({ is_pricing_of_vendor: true, currency: "USD", plans: [], rates: [], credit_costs: [], ...over });
const offerOf = (over: Partial<RawExtraction>) => normalize([{ url: "https://x.test/pricing", raw: raw(over) }]);
const MONTHLY = { billing: "monthly" as const, free: false };

test("a number counts as printed only when it stands by itself", () => {
  for (const [quote, value] of [["$20/mo", 20], ["1.500 €", 1500], ["99,90 €", 99.9], ["10K emails", 10_000], ["5¢ per call", 0.05], ["$0.000020", 0.00002], ["$.40/GB", 0.4]] as const) assert.ok(statesNumber(quote, value), quote);
  for (const [quote, value] of [["$200", 20], ["$1.20", 20], ["$10", 1], ["5 min", 5e6]] as const) assert.ok(!statesNumber(quote, value), quote);
});

test("a price the page does not print is dropped", () => {
  const page = "Pro\n$20\nper month\n50,000 emails a month\nScale\nTalk to us";
  const { kept, dropped } = verify(raw({ plans: [
    plan({ name: "Pro", quote: "Pro $20 per month", prices: [{ ...month(20), quote: "$20 per month" }] }),
    plan({ name: "Scale", quote: "Scale $90 per month", prices: [{ ...month(90), quote: "$90 per month" }] }),
  ] }), page);
  assert.deepEqual(kept.plans.map((item) => item.name), ["Pro"]);
  assert.ok(dropped.length > 0);
});

test("plan prices become a price a month", () => {
  assert.deepEqual(planPrices({ prices: [month(10), { amount: 96, interval: "year", billed: "yearly", quote: "" }] }), { monthly: 10, yearly: 8 });
  // "$8 billed yearly" is a monthly figure; a yearly total misread as one is repaired.
  assert.deepEqual(planPrices({ prices: [month(10), month(8, "yearly")] }), { monthly: 10, yearly: 8 });
  assert.deepEqual(planPrices({ prices: [month(10), month(96, "yearly")] }), { monthly: 10, yearly: 8 });
});

test("usage prices are converted to one unit, or not at all", () => {
  assert.equal(ratePrice(rate({ amount: 0.0009, quantity: 1 })), 0.9);
  assert.equal(ratePrice(rate({ metric: "input_tokens", amount: 0.003, quantity: 1000, label: "Input tokens", quote: "$0.003 / 1K input tokens" })), 3);
  // Misread by a thousand, so out of all proportion.
  assert.equal(ratePrice(rate({ metric: "input_tokens", amount: 3, quantity: 1000, label: "Input tokens", quote: "$3 / 1K input tokens" })), null);
  // Storage billed by the hour, for a month of 730 hours.
  assert.equal(ratePrice(rate({ metric: "storage_gb", amount: 0.001, quantity: 1, size_unit: "gb", label: "Storage", quote: "$0.001/GBhr" })), 0.73);
  assert.equal(ratePrice(rate({ label: "Dedicated IP", quote: "$30 each", item: null })), null);
});

test("a tier's price is not multiplied by its contacts", () => {
  const offer = offerOf({ plans: [plan({ name: "Growth", charged_per: "contacts", minimum_units: 5000, prices: [month(49)] })] });
  assert.equal(offer.plans[0].per, "account");
  assert.equal(estimate(offer, { contacts: 5000 }, MONTHLY).best?.cost, 49);
  assert.equal(estimate(offer, { contacts: 6000 }, MONTHLY).best, null);
  assert.match(estimate(offer, { seats: 1 }, MONTHLY).best!.notes.join(), /Covers 5,000 contacts/);
});

test("the calculator adds use beyond the allowance and picks the cheapest plan", () => {
  const emails = (quantity: number) => [{ metric: "emails", item: null, quantity, unlimited: false, size_unit: "none", quote: "" }];
  const offer = offerOf({ plans: [plan({ name: "Free", kind: "free", included: emails(3000) }), plan({ name: "Pro", prices: [month(20)], included: emails(50_000) }), plan({ name: "Scale", prices: [month(90)], included: emails(100_000) })],
    rates: [rate({ plan: "Pro", over_quantity: 50_000 }), rate({ plan: "Scale", over_quantity: 100_000 })] });
  assert.equal(estimate(offer, { emails: 50_000 }, MONTHLY).best?.cost, 20);
  assert.equal(estimate(offer, { emails: 100_000 }, MONTHLY).best?.cost, 65);
  assert.equal(estimate(offer, { emails: 1000 }, { ...MONTHLY, free: true }).best?.cost, 0);
  // A free plan does not stretch.
  assert.equal(estimate(offer, { emails: 4000 }, { ...MONTHLY, free: true }).best?.plan, "Pro");
  // Nothing on the page covers this, so there is no figure rather than a wrong one.
  assert.deepEqual(estimate(offer, { emails: 1000, sms: 10 }, MONTHLY), { best: null, gap: "need", missing: ["sms"] });
});

test("seats follow the billing chosen and the plan's minimum", () => {
  const offer = offerOf({ plans: [plan({ name: "Team", charged_per: "seats", minimum_units: 5, prices: [month(10), month(8, "yearly")] })] });
  assert.equal(estimate(offer, { seats: 10 }, MONTHLY).best?.cost, 100);
  assert.equal(estimate(offer, { seats: 10 }, { billing: "yearly", free: false }).best?.cost, 80);
  assert.equal(estimate(offer, { seats: 2 }, MONTHLY).best?.cost, 50);
});

test("work priced in credits is turned into money and says how", () => {
  const offer = offerOf({ plans: [plan({ name: "Hobby", prices: [month(10)], included: [{ metric: "credits", item: null, quantity: 1000, unlimited: false, size_unit: "none", quote: "" }] })],
    credit_costs: [{ action: "Scrape a page", metric: "pages", item: null, quantity: 1, size_unit: "none", credits: 2, quote: "2 credits per page" }] });
  const { rows } = unitPrices(offer, "pages");
  assert.equal(rows.length, 1);
  assert.equal(offer.rates[0].amount, 0.02);
  assert.match(rows[0].derived!, /2 credits, at the Hobby plan’s \$10 for 1,000 credits/);
});

test("quote-only and empty pages are told apart, and unchanged prices look unchanged", () => {
  assert.equal(offerStatus(offerOf({ plans: [plan({ name: "Enterprise", kind: "custom" })] })), "contact");
  assert.equal(offerStatus(offerOf({})), "none");
  assert.equal(headline(offerOf({ plans: [plan({ name: "Enterprise", kind: "custom" })] })).quoteOnly, true);
  const before = offerOf({ plans: [plan({ prices: [month(20)], highlights: ["Support"] })] }), reworded = offerOf({ plans: [plan({ prices: [month(20)], highlights: ["Email support"] })] }), raised = offerOf({ plans: [plan({ prices: [month(25)] })] });
  assert.deepEqual(factsOf(before), factsOf(reworded));
  assert.notDeepEqual(factsOf(before), factsOf(raised));
});

test("other currencies are converted for ranking, unknown ones are not", () => {
  const offer = offerOf({ currency: "EUR", plans: [plan({ prices: [month(100)] })] });
  const cost = estimate(inDollars(offer)!, { seats: 1 }, MONTHLY).best!.cost;
  assert.ok(cost > 100 && cost < 130);
  assert.equal(inDollars({ ...offer, currency: "other" }), null);
  assert.deepEqual([0, 0.9, 0.0036, 19.95, 1250].map((value) => money(value)), ["$0", "$0.90", "$0.0036", "$19.95", "$1,250"]);
});

test("a comparison opens on the category's own measure, and reads amounts from the address", () => {
  const email = offerOf({ rates: [rate({})] }), seats = offerOf({ plans: [plan({ charged_per: "seats", prices: [month(10)] })] });
  assert.deepEqual(Object.keys(startingNeed([email, email, seats, seats, seats], "messaging-infrastructure")), ["emails"]);
  assert.deepEqual(Object.keys(startingNeed([seats, seats, email], null)), ["seats"]);
  assert.deepEqual(needFrom({ emails: "5000", billing: "yearly", nonsense: "4", seats: "-3" }), { emails: 5000 });
  assert.equal(needFrom({}), null);
});

test("only changes to prices make a page worth reading again", () => {
  const page = (note: string, price: string) => pageLines(`<main><p>${note}</p><h3>Pro</h3><p>${price} per month</p></main>`);
  assert.equal(priceHash(page("Loved by teams", "$20")), priceHash(page("Now with a new logo", "$20")));
  assert.notEqual(priceHash(page("Loved by teams", "$20")), priceHash(page("Loved by teams", "$25")));
  assert.deepEqual(pageLines("<p>$<span>12</span><span>9</span> per member</p>"), ["$12 9 per member"]);
  assert.ok(looksLikePricing("https://x.test/pricing") && !looksLikePricing("https://x.test/blog/pricing"));
  assert.deepEqual(pricingLinks('<a href="/pricing/api">API pricing</a><a href="https://other.test/pricing">Other</a>', "https://x.test/", ["x.test"]), ["https://x.test/pricing/api"]);
});

test("a price whose sign, figure and period sit in boxes of their own is one price", () => {
  const boxes = (...parts: string[]) => pageLines(parts.map((part) => `<div>${part}</div>`).join(""));
  assert.deepEqual(boxes("Basic", "$", "15", "/mo", "billed yearly"), ["Basic", "$15/mo", "billed yearly"]);
  assert.deepEqual(boxes("€", "19", ".99", "/ user", "Add plan"), ["€19.99/ user", "Add plan"]);
  // Storage beside a stray sign, a digit rolling from 2 to 3, and code are no prices.
  for (const figure of ["100GB", "2 3", "1{"]) assert.deepEqual(boxes("$", figure), ["$", figure]);
  assert.deepEqual(boxes("$", "Contact us", "15", "/docs"), ["$", "Contact us", "15", "/docs"]);
});

test("volume bands are steps of one price, not different things", () => {
  assert.deepEqual(["50k - 100k", ">500k-10M", "First 50K", "10M+", "7-day retention", "GPT-5", "H100", "Next 50k", null].map(bandStart), [50_000, 500_000, 0, 10_000_000, null, null, null, null, null]);
  const offer = offerOf({ rates: [rate({ amount: 1, item: "First 10k" }), rate({ amount: 0.5, item: "10k - 100k" })] });
  assert.equal(estimate(offer, { emails: 20_000 }, MONTHLY).best?.cost, 15);
});

test("a price by the host needs hosts, and a side product does not stand in for the main one", () => {
  const offer = offerOf({ plans: [plan({ product: "Infrastructure", name: "Pro", charged_per: "hosts", prices: [month(18)] }), plan({ product: "On-Call", name: "On-Call", charged_per: "seats", prices: [month(20)] })] });
  assert.deepEqual(estimate(offer, { seats: 10 }, MONTHLY), { best: null, gap: "unit", missing: ["hosts"] });
  assert.equal(estimate(offer, { hosts: 10 }, MONTHLY).best?.cost, 180);
});

test("a model's input and output prices stay together, and one model can be compared alone", () => {
  const tokens = (metric: string, item: string, amount: number) => rate({ metric, item, amount, quantity: 1e6, product: "API", label: metric.replace("_", " "), quote: `$${amount} / MTok ${metric.replace("_", " ")}` });
  const offer = offerOf({ plans: [plan({ product: "Chat", name: "Pro", charged_per: "seats", prices: [month(20)] })], rates: [tokens("input_tokens", "Opus", 5), tokens("input_tokens", "Haiku", 1), tokens("output_tokens", "Opus", 25), tokens("output_tokens", "Haiku", 5)] });
  assert.ok(offer.rates.every((item) => item.price !== null));
  const need = { input_tokens: 1e6, output_tokens: 1e6 };
  assert.equal(estimate(offer, need, MONTHLY).best?.cost, 6);
  assert.equal(estimate(offer, need, { ...MONTHLY, item: "claude/opus" }).best?.cost, 30);
  assert.equal(estimate(offer, need, { ...MONTHLY, item: "gpt" }).best, null);
});

test("a price that leaves out what was asked for does not win", () => {
  const unlimited = [{ metric: "storage_gb", item: null, quantity: null, unlimited: true, size_unit: "gb", quote: "" }];
  const byUse = offerOf({ plans: [plan({ name: "Pay as you go", kind: "usage", included: unlimited })] });
  assert.equal(estimate(byUse, { storage_gb: 100 }, MONTHLY).best, null);
  const gpu = offerOf({ plans: [plan({ name: "On-Demand", kind: "usage", charged_per: "gpu_hours" })], rates: [rate({ metric: "gpu_hours", item: "H100", amount: 2, quantity: 1, interval: "none", label: "GPU rental", quote: "$2.00 per GPU hour" })] });
  assert.equal(estimate(gpu, { gpu_hours: 100 }, MONTHLY).best?.cost, 200);
  const vague = offerOf({ plans: [plan({ name: "Solo", prices: [month(12)] }), plan({ name: "Team", prices: [month(50)], included: [{ metric: "seats", item: null, quantity: 10, unlimited: false, size_unit: "none", quote: "" }] })] });
  assert.equal(estimate(vague, { seats: 10 }, MONTHLY).best?.plan, "Team");
  const fee = (product: string, amount: number) => rate({ metric: "payment_percent", product, amount, quantity: 1, label: `${product} fee`, quote: `${amount}% of each payment` });
  const cards = offerOf({ plans: [plan({ product: "Tax", name: "Tax Basic", kind: "usage" })], rates: [fee("Payments", 2.9), fee("Tax", 0.5)] });
  assert.equal(Math.round(estimate(cards, { payment_percent: 1000 }, MONTHLY).best!.cost), 29);
});

test("a tool sold by use leads with its rate, not its subscription for large customers", () => {
  const searches = (item: string, amount: number) => rate({ metric: "requests", product: "Search", item, amount, quantity: 1000, label: "Base price", quote: `(per 1k requests) $${amount}` });
  const free = plan({ name: "Starter", kind: "free" }), use = plan({ name: "Developer", kind: "usage" }), growth = plan({ name: "Growth", prices: [month(1000)] });
  const api = offerOf({ plans: [free, use, growth], rates: [searches("Lite", 4), searches("Auto", 7)] });
  // Calls to a search API are searches, priced per 1,000 like everybody else's.
  assert.deepEqual(headline(api).use, { metric: "searches", price: 4, from: true });
  assert.equal(headline(api).from?.amount, 1000);
  assert.deepEqual(estimate(api, { seats: 10 }, MONTHLY), { best: null, missing: [], gap: "use" });
  assert.equal(estimate(api, { searches: 10_000 }, MONTHLY).best?.cost, 40);
  // A rate for a tier the plan list leaves out can still be bought.
  const actions = offerOf({ plans: [use, growth], rates: [rate({ metric: "runs", plan: "Basic", product: "Cloud", amount: 50, quantity: 1e6, label: "Actions", quote: "$50 per million actions" })] });
  assert.equal(estimate(actions, { runs: 100_000 }, MONTHLY).best?.cost, 5);
  const own = { metric: "runs", quantity: 1000, label: "Runs" } as const;
  const surcharge = offerOf({ plans: [use, growth], rates: [rate({ ...own, plan: "Developer", amount: 2, quote: "$2 per 1,000 runs" }), rate({ ...own, label: "Large runs", amount: 0.5, quote: "$0.50 per 1,000 runs" })] });
  assert.equal(estimate(surcharge, { runs: 10_000 }, MONTHLY).best?.cost, 20);
  // The same prices with the subscription first: use is a side product, and the plan still leads.
  const suite = offerOf({ plans: [growth, use], rates: [searches("Lite", 4)] });
  assert.equal(headline(suite).use, null);
  assert.equal(estimate(suite, { seats: 1 }, MONTHLY).best?.cost, 1000);
});

test("calls that cost cents are quoted by the thousand", () => {
  const requests = metricById("requests")!;
  assert.deepEqual(quoted(requests, 5000), { price: 5, unit: "per 1,000 requests" });
  const calls = (amount: number, quantity: number) => offerOf({ rates: [rate({ metric: "requests", amount, quantity, label: "API calls", quote: `$${amount} per API request` })] });
  assert.deepEqual(sharedUnit([calls(5, 1000), calls(1, 1000)], "requests"), { unit: "per 1,000 requests", divide: 1000 });
  assert.equal(sharedUnit([calls(5, 1000), calls(0.3, 1e6)], "requests").divide, 1);
  assert.deepEqual(quoted(metricById("runs")!, 3000), { price: 3, unit: "per run" });
  assert.deepEqual(quoted(metricById("searches")!, 2000), { price: 2, unit: "per search" });
  assert.deepEqual(quoted(requests, 0.3), { price: 0.3, unit: "per 1M requests" });
});

test("each volume of a plan keeps its own price", () => {
  const emails = (quantity: number) => ({ metric: "emails", item: null, quantity, unlimited: false, size_unit: "none", quote: "" });
  const offer = offerOf({ plans: [plan({ prices: [month(20)], included: [emails(50_000)] }), plan({ prices: [month(35)], included: [emails(100_000)] }), plan({ prices: [month(20)], included: [emails(50_000)] })], rates: [rate({ plan: "Pro", over_quantity: 50_000 })] });
  assert.equal(offer.plans.length, 2);
  assert.equal(estimate(offer, { emails: 100_000 }, MONTHLY).best?.cost, 35);
  assert.equal(estimate(offer, { emails: 60_000 }, MONTHLY).best?.cost, 29);
});

test("a price covers only the size it is printed for", () => {
  const contacts = (item: string, quantity: number | null) => ({ metric: "contacts", item, quantity, unlimited: quantity === null, size_unit: "none", quote: "" });
  const sends = { metric: "emails", item: null, quantity: null, unlimited: true, size_unit: "none", quote: "" };
  const list = offerOf({ plans: [plan({ prices: [month(49)], included: [contacts("Stored contacts", null), contacts("Subscribed contacts", 5000), sends] })] });
  assert.equal(estimate(list, { contacts: 5000 }, MONTHLY).best?.cost, 49);
  assert.equal(estimate(list, { contacts: 10_000 }, MONTHLY).best, null);
  const sent = estimate(list, { emails: 100_000 }, MONTHLY).best!;
  assert.equal(sent.loose, true);
  assert.ok(sent.notes.includes("Covers 5,000 contacts"));
});

test("a monthly figure beside a yearly total is the yearly rate", () => {
  const yearly = (amount: number) => ({ amount, interval: "year" as const, billed: "yearly" as const, quote: `$${amount} billed annually` });
  assert.deepEqual(planPrices({ prices: [month(33), yearly(390)] }), { monthly: null, yearly: 32.5 });
  assert.deepEqual(planPrices({ prices: [month(39), yearly(390)] }), { monthly: 39, yearly: 32.5 });
});

test("a plain-text price list reads as lines, with every amount", () => {
  const lines = plainLines("# Pricing\n\n| Plan | Price |\n| --- | --- |\n| **Pro** | $20/mo |\n| Pro | $35/mo |\n\n[Contact](https://x.test/a) us\nprice_usd_monthly = 49");
  assert.deepEqual(lines, ["# Pricing", "Plan | Price", "Pro | $20/mo", "Pro | $35/mo", "[Contact] us", "price_usd_monthly = 49"]);
  assert.equal(isFuller(lines, ["Pro", "$20 /mo"]), true);
  assert.equal(isFuller(lines, ["Pro", "$20 /mo", "Team", "$80 /mo"]), false, "leaves a price out");
  assert.equal(isFuller(lines, ["$20 $35 $49"]), false, "adds nothing");
});

test("a step of a plan keeps only the price printed beside its volume", () => {
  const printed = [["$20/mo", 20, "50,000"], ["$35/mo", 35, "100,000"]] as const;
  const prices = printed.map(([text, amount, size]) => ({ ...month(amount), quote: `Pro | ${text} | ${size}` }));
  const holds = (metric: string, quantity: number) => ({ metric, item: null, quantity, unlimited: false, size_unit: "none", quote: "" });
  // The 50,000 runs in every step must not claim the 50,000 row.
  const step = (quantity: number) => plan({ prices, included: [holds("emails", quantity), holds("runs", 50_000)] });
  assert.deepEqual(offerOf({ plans: [step(50_000), step(100_000)] }).plans.map((item) => item.monthly), [20, 35]);
});

test("unlimited seats stay unlimited beside a cap on one kind of seat", () => {
  const seats = (item: string | null, quantity: number | null) => ({ metric: "seats", item, quantity, unlimited: quantity === null, size_unit: "none", quote: "" });
  const offer = offerOf({ plans: [plan({ prices: [month(50)], included: [seats("Admins", 3), seats(null, null)] })] });
  assert.equal(estimate(offer, { seats: 20 }, MONTHLY).best?.cost, 50);
});

test("a search paid in credits is a search, also with its mode in brackets", () => {
  const offer = offerOf({ rates: [rate({ metric: "credits", label: "credit", amount: 0.008, quantity: 1, quote: "$0.008 per credit" })], credit_costs: [{ action: "Basic Search (basic)", metric: "requests", item: null, quantity: 1, size_unit: "none", credits: 1, quote: "" }] });
  assert.equal(offer.rates.find((item) => item.metric === "searches")?.price, 8);
});

test("top-ups are no plans, and a price for ten seats is not a price per seat", () => {
  const seats = [{ metric: "seats", item: null, quantity: 10, unlimited: false, size_unit: "none", quote: "" }];
  const topUp = plan({ prices: [{ ...month(4), quote: "4,000 credits · +$48/year" }] });
  assert.equal(offerOf({ plans: [plan({ prices: [month(12)] }), topUp] }).plans.length, 1);
  assert.equal(offerOf({ plans: [plan({ prices: [{ ...month(250), quote: "$250 + $100 of credits" }] })] }).plans.length, 1, "a plan with credits on top");
  const flat = plan({ charged_per: "seats", prices: [month(180)], included: seats });
  assert.equal(estimate(offerOf({ plans: [flat] }), { seats: 10 }, MONTHLY).best?.cost, 180);
  const each = { ...flat, charged_per_label: "per user" };
  assert.equal(estimate(offerOf({ plans: [each] }), { seats: 10 }, MONTHLY).best?.cost, 1800);
});

test("pages in other languages are not read as more products", () => {
  const links = ["/fil/pricing", "/zh-hant/pricing", "/de/pricing", "/api/pricing"].map((path) => `<a href="${path}">x</a>`).join("");
  assert.deepEqual(pricingLinks(links, "https://x.test.com/pricing", ["test.com"]), ["https://x.test.com/api/pricing"]);
});

test("one model is one choice, however each page writes its name", () => {
  const sells = (item: string, price: number) => ["input_tokens", "output_tokens"].map((metric) => rate({ metric, item, quantity: 1e6, amount: price, label: `${item} ${metric.replace("_", " ")}`, quote: `$${price} / 1M ${metric.replace("_", " ")}` }));
  const maker = offerOf({ rates: [...sells("gpt-6.3-astra Short", 2), ...sells("gpt-6.3-astra Long", 4), ...sells("gpt-6-luna Short", 1)] });
  const router = offerOf({ rates: [...sells("GPT-6.3 Astra", 3), ...sells("Claude Opus 5.6", 5), ...sells("Tiny 1", 0.1)] }), other = offerOf({ rates: sells("Opus 5.6", 5) });
  const need = { input_tokens: 1e6, output_tokens: 1e6 }, choices = choicesFor([maker, router, other], need);
  assert.deepEqual(choices.map(({ id, tools }) => [id, tools]), [["claude", 2], ["gpt", 2], ["other", 1]]);
  assert.deepEqual(choices[1].models.map(({ id, tools }) => [id, tools]), [["gpt/gpt-6.3-astra", 2], ["gpt/gpt-6-luna", 1]]);
  // Picking a model prices that model, not a cheaper one with a name that looks like it.
  assert.equal(estimate(maker, need, { ...MONTHLY, item: "gpt/gpt-6.3-astra" }).best?.cost, 4);
  assert.equal(estimate(maker, need, { ...MONTHLY, item: "gpt" }).best?.cost, 2);
  assert.equal(estimate(maker, need, { ...MONTHLY, item: "claude" }).best, null);
});

test("machines are told apart when one name starts another", () => {
  const offer = offerOf({ rates: [["NVIDIA GB200 NVL72", 9], ["NVIDIA B200 SXM6, 8x", 4], ["L4, A5000, 3090", 0.5], ["L40S", 1]].map(([item, amount]) => [String(item), Number(amount)] as const).map(([item, amount]) => rate({ metric: "gpu_hours", item, quantity: 1, amount, label: "GPU rental", quote: `$${amount} per GPU hour` })) });
  assert.deepEqual(choicesFor([offer], { gpu_hours: 10 }).map((choice) => choice.id).sort(), ["b200", "gb200", "l4", "l40s", "rtx-3090", "rtx-a5000"]);
  assert.equal(estimate(offer, { gpu_hours: 10 }, { ...MONTHLY, item: "b200" }).best?.cost, 40);
  assert.equal(estimate(offer, { gpu_hours: 10 }, { ...MONTHLY, item: "l4" }).best?.cost, 5);
});

test("a comparison is by one measure at a time, and only by those that price something", () => {
  const email = offerOf({ rates: [rate({})] }), seats = offerOf({ plans: [plan({ charged_per: "seats", prices: [month(10)] })] });
  assert.deepEqual(measuresFor([email, seats, seats], { emails: 100_000 }).map((measure) => measure.id), ["emails", "seats"]);
  assert.deepEqual(oneMeasure({ emails: 5000, sms: 10, seats: 3 }), { emails: 5000, seats: 3 });
  assert.deepEqual(oneMeasure({ seats: 3, input_tokens: 5, output_tokens: 1, gpu_hours: 9 }), { seats: 3, input_tokens: 5, output_tokens: 1 });
});

test("a vendor's own name before Search still means a web search", () => {
  const metricOf = (action: string, url: string) => normalize([{ url, raw: raw({ rates: [rate({ metric: "credits", label: "Credit", amount: 0.008, quantity: 1, quote: "$0.008 per credit" })], credit_costs: [{ action, metric: "requests", item: null, quantity: 1, size_unit: "none", credits: 1, quote: "Each request costs 1 credit" }] }) }]).rates.find((item) => item.derived)?.metric;
  assert.equal(metricOf("Tavily Search", "https://docs.tavily.com/credits"), "searches");
  assert.equal(metricOf("Vector Search", "https://db.test/pricing"), "requests");
});

test("a discount is not a price", () => {
  for (const line of ["Up to 50% Off", "50%+ cheaper. Best for batch training.", "Save 20% today"]) assert.equal(MONEY.test(line), false, line);
  for (const line of ["2.9% + 30¢", "0.5% of each payment", "1% per transfer", "$5", "price: 49"]) assert.equal(MONEY.test(line), true, line);
});

test("a $0 base with charges for use is pay as you go, beside optional packages", () => {
  const steps = [[1_000_001, 0.00005], [2_000_001, 0.00003]].map(([over_quantity, amount]) => rate({ product: "Product analytics", metric: "events", label: "event", amount, quantity: 1, over_quantity, quote: `$${amount}` }));
  const flags = rate({ product: "Feature flags & Experiments", metric: "requests", label: "request", amount: 0.0001, quantity: 1, over_quantity: 1_000_001, quote: "$0.0001" });
  const printed = raw({ plans: [plan({ name: "Free", kind: "free" }), plan({ name: "Paid", prices: [{ amount: 0, interval: "month", billed: "monthly", quote: "$0/mo" }] }), plan({ name: "Boost", prices: [month(250)] })], rates: [...steps, flags] });
  const page = ["Free", "Paid $0/mo", "Boost $250/mo $250", ...printed.plans.map((item) => item.quote), ...printed.plans.flatMap((item) => item.prices.map((price) => price.quote)), "$0.00005 $0.00003 $0.0001"].join("\n");
  const offer = normalize([{ url: "https://x.test/pricing", raw: verify(printed, page).kept }]);
  assert.equal(offer.plans.find((item) => item.name === "Paid")?.kind, "usage");
  // The first million is free, the second costs $50, and the rest $30 a million.
  assert.equal(estimate(offer, { events: 4e6 }, MONTHLY).best?.cost, 110);
  assert.equal(offer.rates.at(-1)?.metric, "feature_flag_requests");
});

test("seats a plan includes are kept when only a second page states them", () => {
  const seats = (item: string | null, quantity: number | null) => ({ metric: "seats", item, quantity, unlimited: quantity === null, size_unit: "none", quote: "" });
  const extra = rate({ metric: "seats", plan: "Pro", label: "Additional seat", amount: 20, quantity: 1, interval: "month", quote: "$20 / month" });
  const cost = (first: RawPlan["included"], fee = 20, product: string | null = null) => estimate(normalize([
    { url: "https://x.test/pricing", raw: raw({ plans: [plan({ prices: [month(20)], included: first })], rates: [extra] }) },
    { url: "https://x.test/docs/pro", raw: raw({ plans: [plan({ product, prices: [month(fee)], included: [seats("deploying seat", 1)] })] }) },
  ]), { seats: 10 }, MONTHLY).best?.cost;
  // Free viewers on the first page are not the seats that are paid for.
  assert.equal(cost([seats("Viewer seats", null)]), 200);
  // What the first page states itself stands, and a page with another price is not describing the same plan.
  assert.equal(cost([seats(null, 3)]), 160);
  assert.equal(cost([seats("Viewer seats", null)], 25), 220);
  assert.equal(cost([seats("Viewer seats", null)], 20, "Assistant"), 220);
});
