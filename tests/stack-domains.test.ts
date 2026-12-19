import assert from "node:assert/strict";
import test from "node:test";

import { bareHost, sameBusinessDomains } from "../lib/stack/domains";

test("a website reduces to the bare host vendors.domain stores", () => {
  assert.equal(bareHost("https://www.Zoom.us/pricing?x=1"), "zoom.us");
  assert.equal(bareHost("http://neon.tech:443"), "neon.tech");
  assert.equal(bareHost("snowflake.com"), "snowflake.com");
});

test("an aliased domain answers with its whole group, its own host first", () => {
  assert.deepEqual(sameBusinessDomains("https://www.zoom.us"), ["zoom.us", "zoom.com"]);
  assert.deepEqual(sameBusinessDomains("zoom.com"), ["zoom.com", "zoom.us"]);
  assert.deepEqual(sameBusinessDomains("https://fathom.ai/"), ["fathom.ai", "fathom.video"]);
});

test("unlisted domains, including same-name look-alikes, match only themselves", () => {
  assert.deepEqual(sameBusinessDomains("https://www.notion.com"), ["notion.com"]);
  assert.deepEqual(sameBusinessDomains("https://axiom.trade"), ["axiom.trade"]);
});
