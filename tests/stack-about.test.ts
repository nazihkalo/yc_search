import assert from "node:assert/strict";
import test from "node:test";

import { aboutOf, clip, describe, makerOf, type AboutRow } from "../lib/stack/about";

const empty: AboutRow = { name: "Acme", one_liner: null, long_description: null, site_description: null, founded_year: null, founded_year_estimate: null, founded_year_estimate_source: null, site_founded_year: null,
  location: null, team_size: null, funding: null, site_funding_total_usd: null, linkedin_url: null, x_url: null, github_url: null, youtube_url: null, careers_url: null };

test("a tool takes details only from a company with its name as well as its domain", () => {
  assert.equal(makerOf("Twilio", [{ name: "Ionic Security" }]), null);
  assert.equal(makerOf("Crunchbase", [{ name: "OrderAhead" }, { name: "Crunchbase" }])?.name, "Crunchbase");
  assert.equal(makerOf("Northbeam", [{ name: "North Beam, Inc." }])?.name, "North Beam, Inc.");
  assert.equal(makerOf("Palantir Federal Cloud Service", [{ name: "Palantir" }])?.name, "Palantir");
  assert.equal(makerOf("Acme", [{ name: "!!!" }]), null);
});

test("a description never repeats itself and stops at a sentence", () => {
  assert.equal(describe({ ...empty, one_liner: "Productivity software", site_description: "Notion is where knowledge lives." }), "Productivity software. Notion is where knowledge lives.");
  assert.equal(describe({ ...empty, one_liner: "The stack for every app.", site_description: "The stack for every app" }), "The stack for every app.");
  assert.equal(describe({ ...empty, one_liner: "Payments", long_description: "Payments for the internet" }), "Payments for the internet.");
  const old = "Acme is monitoring for developers and their agents. Errors, traces, logs, replays, profiles and metrics share one ID.";
  assert.equal(describe({ ...empty, one_liner: old, site_description: "Acme is monitoring for developers. Fix errors faster." }), "Acme is monitoring for developers. Fix errors faster.");
  assert.equal(describe({ ...empty, one_liner: "Build!" }), "Build!");
  assert.equal(describe({ ...empty, site_description: '<div><span class="x">hi</span></div>' }), null);
  assert.equal(describe(empty), null);
  const first = "This first sentence is long enough to stand by itself.";
  assert.equal(clip(`${first}\r\n\r\n${"word ".repeat(80)}`), first);
  assert.match(clip("word ".repeat(80)), /word…$/);
});

test("missing facts are left out and guessed years are marked", () => {
  assert.deepEqual(aboutOf(empty), { description: null, foundedYear: null, facts: [], links: [] });
  const about = aboutOf({ ...empty, founded_year_estimate: 2011, founded_year_estimate_source: "domain_age", location: "Paris; Rome; Oslo; Remote", team_size: 1200, x_url: "https://x.com/acme", github_url: "javascript:alert(1)" });
  assert.deepEqual(about.facts.map((fact) => fact.value), ["Around 2011", "Paris; Rome and 2 more", "1,200 people"]);
  assert.equal(about.foundedYear, null);
  assert.deepEqual(about.links, [{ label: "X", url: "https://x.com/acme" }]);
  assert.equal(aboutOf({ ...empty, founded_year_estimate: 2011, founded_year_estimate_source: "wikidata" }).foundedYear, 2011);
});
