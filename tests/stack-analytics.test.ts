import assert from "node:assert/strict";
import { test } from "node:test";

import { cleanUrl, outboundDomain, pageInfo } from "../sites/stack/analytics";

test("pages are typed by their first path segment", () => {
  assert.deepEqual(pageInfo("/"), { page_type: "home" });
  assert.deepEqual(pageInfo("/vendor/pinecone"), { page_type: "vendor" });
  assert.deepEqual(pageInfo("/company/cognition/databases"), { page_type: "company" });
  assert.deepEqual(pageInfo("/category/vector-db"), { page_type: "category" });
  assert.deepEqual(pageInfo("/method"), { page_type: "method" });
  assert.deepEqual(pageInfo("/sitemaps/1.xml"), { page_type: "other" });
});

test("cohorts are recorded only when they look like an id, and compare counts its companies", () => {
  assert.deepEqual(pageInfo("/", "?cohort=sector%3Afintech"), { page_type: "home", cohort: "sector:fintech" });
  assert.deepEqual(pageInfo("/category/x", "cohort=yc"), { page_type: "category", cohort: "yc" });
  assert.deepEqual(pageInfo("/", "?cohort=someone%40example.com"), { page_type: "home" });
  assert.deepEqual(pageInfo("/compare", "?c=a-1&c=b-2"), { page_type: "compare", compare_count: 2 });
});

test("only links that leave the site count as outbound", () => {
  assert.equal(outboundDomain("https://www.pinecone.io/customers/", "whatcompaniesuse.com"), "pinecone.io");
  assert.equal(outboundDomain("/vendor/pinecone", "whatcompaniesuse.com"), null);
  assert.equal(outboundDomain("https://www.whatcompaniesuse.com/method", "whatcompaniesuse.com"), null);
  assert.equal(outboundDomain("mailto:hi@example.com", "whatcompaniesuse.com"), null);
});

test("URLs keep origin and path only", () => {
  assert.equal(cleanUrl("https://whatcompaniesuse.com/compare?c=a-1#top"), "https://whatcompaniesuse.com/compare");
  assert.equal(cleanUrl("not a url"), "");
});
