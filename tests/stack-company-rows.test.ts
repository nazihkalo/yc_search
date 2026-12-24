import assert from "node:assert/strict";
import test from "node:test";

import { COMPANY_PAGE, companyRows, filterCompanies, pageOf, strongestPerKind, type CompanyRow } from "../lib/stack/company-rows";

const NONE = { text: "", sector: "", list: "" };
const row = (id: number, name: string, tags: string[] = []): CompanyRow => ({ id, name, slug: null, website: null, one_liner: null, tags, evidence: [] });

test("a filter reaches companies past the first page, and further pages neither repeat nor skip", () => {
  const many = Array.from({ length: COMPANY_PAGE * 2 + 5 }, (_, index) => row(index + 1, `Company ${index + 1}`, index % 2 ? ["yc"] : []));
  const last = COMPANY_PAGE * 2 + 5;
  assert.deepEqual(pageOf(many, { ...NONE, text: `company ${last}` }, 0), { total: 1, rows: [many[last - 1]] });
  const pages = [0, COMPANY_PAGE, COMPANY_PAGE * 2].map((offset) => pageOf(many, NONE, offset));
  assert.deepEqual(pages.map((page) => [page.total, page.rows.length]), [[last, COMPANY_PAGE], [last, COMPANY_PAGE], [last, 5]]);
  assert.deepEqual(pages.flatMap((page) => page.rows), many);
  // The total counts every match, not the page.
  assert.deepEqual([pageOf(many, { ...NONE, list: "yc" }, COMPANY_PAGE).total, pageOf(many, { ...NONE, list: "yc" }, COMPANY_PAGE).rows.length], [COMPANY_PAGE + 2, 2]);
});

test("name, sector and list narrow together, ignoring case and outer spaces", () => {
  const rows = [row(1, "Harvey", ["sector:legal", "a16z"]), row(2, "Harbor", ["sector:legal"]), row(3, "Shard", ["sector:ai", "a16z"])];
  const ids = (query: Partial<typeof NONE>) => filterCompanies(rows, { ...NONE, ...query }).map((item) => item.id);
  assert.deepEqual(ids({ text: " HAR " }), [1, 2, 3]);
  assert.deepEqual(ids({ text: "har", sector: "sector:legal" }), [1, 2]);
  assert.deepEqual(ids({ text: "har", sector: "sector:legal", list: "a16z" }), [1]);
  assert.deepEqual(ids({ sector: "legal" }), []);
});

test("a row carries the strongest evidence of each kind and nothing the table does not use", () => {
  const evidence = [{ kind: "case_study" as const, url: "a", text: "first" }, { kind: "logo" as const, url: "b", text: null }, { kind: "case_study" as const, url: "c", text: "weaker" }];
  assert.deepEqual(strongestPerKind(evidence).map((item) => item.url), ["a", "b"]);
  const stored = { id: 1, name: "Harvey", slug: "harvey", website: "harvey.ai", one_liner: "Legal AI", prominence: 7, evidence: evidence.map((item) => ({ ...item, confidence: 0.9, seenAt: "2026-12-22" })) };
  assert.deepEqual(companyRows([stored], new Map([[1, ["sector:legal"]]])), [{ id: 1, name: "Harvey", slug: "harvey", website: "harvey.ai", one_liner: "Legal AI", tags: ["sector:legal"],
    evidence: [{ kind: "case_study", url: "a", text: "first", seenAt: "2026-12-22" }, { kind: "logo", url: "b", text: null, seenAt: "2026-12-22" }] }]);
});
