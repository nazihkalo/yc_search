import assert from "node:assert/strict";
import { test } from "node:test";

import { companyResolver } from "../lib/stack/extract";
import { identityEntries } from "../lib/stack/identity";
import { decideClash, findClashes } from "../lib/stack/name-clashes";
import type { SiteCheck } from "../lib/stack/promote-single";

const site = (status: SiteCheck["status"], finalDomain: string | null, title = ""): SiteCheck => ({ status, finalDomain, title });
const sites = (entries: Record<string, SiteCheck>) => new Map(Object.entries(entries));

test("only held customers whose name an indexed company has are clashes", () => {
  const clashes = findClashes([{ domain: "modal.com", name: "Modal", vendors: 3 }, { domain: "fresh.io", name: "Fresh", vendors: 2 }],
    [{ id: 1, name: "Modal", website: null, status: "Inactive" }, { id: 2, name: "Other", website: "https://other.com", status: null }]);
  assert.deepEqual(clashes.map((clash) => [clash.customer.domain, clash.rivals.map((rival) => rival.id)]), [["modal.com", [1]]]);
});

test("one site landing on the other, or a hand-checked domain group, is the same business", () => {
  const notion = { domain: "notion.so", name: "Notion", vendors: 5 };
  const indexed = [{ id: 7, name: "Notion", website: "https://www.notion.com", status: null }];
  assert.deepEqual(decideClash(notion, site("moved", "notion.com"), indexed, sites({ "notion.com": site("live", "notion.com") })),
    { action: "alias", companyId: 7, reason: "same business as Notion (notion.com)" });
  const thatch = { domain: "thatch.com", name: "Thatch", vendors: 2 };
  assert.equal(decideClash(thatch, site("live", "thatch.com"), [{ id: 8, name: "Thatch", website: "https://thatch.ai", status: null }],
    sites({ "thatch.ai": site("moved", "thatch.com") })).action, "alias");
  assert.equal(decideClash({ domain: "snowflake.com", name: "Snowflake", vendors: 12 }, site("live", "snowflake.com"),
    [{ id: 9, name: "Snowflake", website: "https://www.snowflake.net", status: null }], sites({ "snowflake.net": site("live", "snowflake.net") })).action, "alias");
});

test("a live site of its own against a different live site, or a closed company with no site, is a different business", () => {
  const render = { domain: "render.com", name: "Render", vendors: 4 };
  assert.equal(decideClash(render, site("live", "render.com"), [{ id: 3, name: "Render", website: "https://tryrender.ai/", status: null }],
    sites({ "tryrender.ai": site("live", "tryrender.ai") })).action, "add");
  const modal = { domain: "modal.com", name: "Modal", vendors: 3 };
  assert.equal(decideClash(modal, site("live", "modal.com"), [{ id: 1087, name: "Modal", website: null, status: "Inactive" }], sites({})).action, "add");
});

test("anything less certain stays held", () => {
  const modal = { domain: "modal.com", name: "Modal", vendors: 3 };
  // An active company with no website could be the same business under a missing address.
  assert.equal(decideClash(modal, site("live", "modal.com"), [{ id: 1, name: "Modal", website: null, status: "Active" }], sites({})).action, "hold");
  // The other company's site is down: no way to compare.
  assert.equal(decideClash(modal, site("live", "modal.com"), [{ id: 2, name: "Modal", website: "https://modalup.com", status: null }],
    sites({ "modalup.com": site("error", null) })).action, "hold");
  // The customer's own site is gone or hands off to a third domain.
  assert.equal(decideClash(modal, site("dead", null), [{ id: 1, name: "Modal", website: null, status: "Inactive" }], sites({})).action, "hold");
  assert.equal(decideClash(modal, site("moved", "elsewhere.com"), [{ id: 1, name: "Modal", website: null, status: "Inactive" }], sites({})).action, "hold");
  // The same name on another suffix is often one brand in another country.
  assert.deepEqual(decideClash({ domain: "decathlon.com", name: "Decathlon", vendors: 5 }, site("live", "decathlon.com"),
    [{ id: 4, name: "Decathlon", website: "https://decathlon.fr/", status: null }], sites({ "decathlon.fr": site("live", "decathlon.fr") })),
  { action: "hold", reason: "same name as decathlon.fr on another suffix" });
  // Two indexed companies both claim it.
  assert.equal(decideClash({ domain: "acme.com", name: "Acme", vendors: 2 }, site("live", "acme.com"),
    [{ id: 1, name: "Acme", website: "https://acme.io", status: null }, { id: 2, name: "Acme", website: "https://acme.co", status: null }],
    sites({ "acme.io": site("moved", "acme.com"), "acme.co": site("moved", "acme.com") })).action, "hold");
});

test("evidence on a recorded alias or a grouped domain resolves to the indexed company, unless another company holds that domain", () => {
  const companies = [{ id: 7, name: "Notion", website: "https://www.notion.com" }, { id: 9, name: "Snowflake", website: "https://www.snowflake.net" },
    { id: 11, name: "Taken", website: "https://taken.com" }];
  const resolve = companyResolver(identityEntries(companies, new Map(), new Map(), new Map([[7, ["notion.so"]], [11, []], [9, []]])));
  assert.equal(resolve({ kind: "case_study", key: "notion", domain: "notion.so" }).companyId, 7);
  assert.equal(resolve({ kind: "case_study", key: "snowflake", domain: "snowflake.com" }).companyId, 9);
  const guarded = companyResolver(identityEntries(companies, new Map(), new Map(), new Map([[7, ["taken.com"]]])));
  assert.equal(guarded({ kind: "case_study", key: "taken", domain: "taken.com" }).companyId, 11);
});
