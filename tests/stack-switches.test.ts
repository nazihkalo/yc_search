import assert from "node:assert/strict";
import test from "node:test";

import { archiveUrl, findSwitches, sameVendor, type ListCopy, type ListedTool } from "../lib/stack/switches";

const tool = (id: number, name: string, category = "identity-providers", domain: string | null = null): ListedTool => ({ id, name, slug: null, domain, category });
const auth0 = tool(1, "Auth0"), workos = tool(2, "WorkOS"), clerk = tool(3, "Clerk"), stripe = tool(4, "Stripe", "payments"), datadog = tool(5, "Datadog", "observability"), aws = tool(6, "Amazon Web Services", "cloud");
const rest = [stripe, datadog, aws];
const copy = (at: string, tools: ListedTool[], extra: Partial<ListCopy> = {}): ListCopy => ({ companyId: 7, pageUrl: "https://acme.com/subprocessors", capturedAt: `${at}T00:00:00.000Z`, vendors: tools.length, tools, ...extra });
const names = (copies: ListCopy[], current: string[] = []) => findSwitches(copies, new Set(current)).map((change) => [change.dropped.map((item) => item.name), change.added.map((item) => item.name)]);

const moved = [copy("2023-01-01", [auth0, ...rest]), copy("2023-04-01", [workos, ...rest]), copy("2023-07-01", [workos, ...rest])];

test("one tool leaving as another of its kind arrives is a change, with the copies on either side", () => {
  const [change, ...others] = findSwitches([...moved].reverse(), new Set());
  assert.equal(others.length, 0);
  assert.deepEqual([change.category, change.dropped[0].name, change.added[0].name, change.from.slice(0, 10), change.to.slice(0, 10)], ["identity-providers", "Auth0", "WorkOS", "2023-01-01", "2023-04-01"]);
  assert.equal(change.fromUrl, "https://web.archive.org/web/20230101000000/https://acme.com/subprocessors");
  assert.equal(archiveUrl("https://a.com", "2023-04-05T06:07:08.000Z"), "https://web.archive.org/web/20230405060708/https://a.com");
});

test("a tool that comes back, or is still in use today, was not dropped", () => {
  assert.deepEqual(names([...moved, copy("2023-10-01", [auth0, workos, ...rest])]), []);
  assert.deepEqual(names(moved, ["7:1"]), []);
  // Still listed on another of the company's pages.
  assert.deepEqual(names([...moved, copy("2023-12-01", [auth0, stripe, aws], { pageUrl: "https://acme.com/privacy" })]), []);
  // Another company's use changes nothing.
  assert.deepEqual(names(moved, ["8:1"]), [[["Auth0"], ["WorkOS"]]]);
});

test("an added tool must be repeated later or be in use today", () => {
  const once = moved.slice(0, 2);
  assert.deepEqual(names(once), []);
  assert.deepEqual(names(once, ["7:2"]), [[["Auth0"], ["WorkOS"]]]);
  // Known before from another page, so not new.
  assert.deepEqual(names([...moved, copy("2022-06-01", [workos, stripe, aws], { pageUrl: "https://acme.com/privacy" })]), []);
});

test("different kinds of tools do not make a change", () => {
  assert.deepEqual(names([copy("2023-01-01", [auth0, ...rest]), copy("2023-04-01", [tool(9, "Sentry", "observability"), ...rest]), copy("2023-07-01", [tool(9, "Sentry", "observability"), ...rest])]), []);
});

test("a list that shrank sharply or copies far apart are not trusted", () => {
  const many = Array.from({ length: 10 }, (_, index) => tool(20 + index, `Vendor${index}`, "crm"));
  assert.deepEqual(names([copy("2023-01-01", [auth0, ...rest, ...many]), ...moved.slice(1)]), []);
  assert.deepEqual(names([copy("2020-01-01", [auth0, ...rest]), ...moved.slice(1)]), []);
});

test("a vendor written another way is the same vendor", () => {
  assert.ok(sameVendor(tool(1, "Google"), tool(2, "Google Cloud")));
  assert.ok(sameVendor(tool(1, "Fin", "a", "intercom.com"), tool(2, "Intercom", "a", "intercom.com")));
  assert.ok(!sameVendor(auth0, clerk));
  const google = tool(30, "Google", "cloud"), cloud = tool(31, "Google Cloud", "cloud");
  assert.deepEqual(names([copy("2023-01-01", [google, ...rest]), copy("2023-04-01", [cloud, ...rest]), copy("2023-07-01", [cloud, ...rest])]), []);
});
