import assert from "node:assert/strict";
import { test } from "node:test";

import { LOGO_DOMAIN_ENTRIES, logoDomain } from "../lib/stack/logo-domains";

test("a well-known tool with no domain on record still has a logo", () => {
  assert.equal(logoDomain("Google", null), "google.com");
  assert.equal(logoDomain(" google workspace ", ""), "workspace.google.com");
});

test("a tool's own domain always wins, and an unknown name is not guessed", () => {
  assert.equal(logoDomain("Google", "example.com"), "example.com");
  assert.equal(logoDomain("Google Maps Platform", null), null);
  assert.equal(logoDomain("constructor", null), null);
});

test("every entry can be matched and is a bare host", () => {
  for (const [name, domain] of LOGO_DOMAIN_ENTRIES) {
    assert.equal(name, name.trim().toLowerCase());
    assert.match(domain, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/, name);
  }
});
