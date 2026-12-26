import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { Pool } from "pg";

import { closeDb, getDb, initializeDatabase, query, queryOne } from "../lib/db";
import { defaultKinds } from "../lib/stack/jobs";
import type { Offer, Plan } from "../lib/stack/pricing/normalize";
import { getPricing, getPricingCounts } from "../lib/stack/pricing/queries";
import { saveOffer, schedulePricing } from "../lib/stack/pricing/store";

const databaseUrl = process.env.STACK_TEST_DATABASE_URL, dbTest = databaseUrl ? test : test.skip;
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
// Same cleanup as stack-graph.test.ts: only the schema this run created.
after(async () => { if (!databaseUrl) return; await closeDb(); await admin!.query(`DROP SCHEMA ${schema} CASCADE`); await admin!.end(); });

const pro = (monthly: number, highlights: string[] = []): Plan => ({ product: null, name: "Pro", kind: "paid", per: "seats", perLabel: "per user", monthly, yearly: null, startingAt: false, minimum: null, maximum: null, floor: false, included: [{ metric: "storage_gb", item: null, quantity: 5 }], highlights, quote: `$${monthly}`, url: "https://acme.test/pricing" });
const offer = (plan: Plan): Offer => ({ currency: "USD", plans: [plan], rates: [{ product: null, plan: "Pro", metric: "storage_gb", label: "Storage", item: null, price: 0.1, amount: 0.1, quantity: 1, unit: "gb", interval: "month", over: 5, main: true, derived: null, quote: "$0.10/GB", url: "https://acme.test/pricing" }] });

dbTest("prices are stored, read back, and kept in history only when they change", async () => {
  const { rows: [{ id: raw }] } = await getDb().query("INSERT INTO vendors (canonical_name, normalized_name, domain, stack_category) VALUES ('Acme', 'acme', 'acme.test', 'observability') RETURNING id");
  const id = Number(raw), url = "https://acme.test/pricing";
  assert.equal(await saveOffer(id, "public", url, offer(pro(20, ["Support"]))), true);
  assert.equal(await saveOffer(id, "public", url, offer(pro(20, ["Email support"]))), false);
  assert.equal(await saveOffer(id, "public", url, offer(pro(25))), true);
  assert.deepEqual((await query<{ price: string }>("SELECT offer->'plans'->0->>'monthly' AS price FROM stack_pricing_versions WHERE vendor_id = @id ORDER BY id", { id })).map((row) => row.price), ["20", "25"]);
  const [stored] = await getPricing([id]);
  assert.deepEqual(stored.offer, offer(pro(25)));
  assert.deepEqual(await getPricing([]), []);
  assert.deepEqual(await getPricingCounts(), [{ category: "observability", published: 1, looked: 1 }]);
});

dbTest("only tools with a public user are read, and only by the pricing worker", async () => {
  // Acme has no company behind it here, so nobody would see its prices.
  assert.equal(await schedulePricing(), 0);
  assert.equal((await queryOne<{ n: number }>("SELECT COUNT(*)::int AS n FROM stack_jobs WHERE kind = 'pricing'"))!.n, 0);
  assert.ok(!defaultKinds().includes("pricing"));
});
