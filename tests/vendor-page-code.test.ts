import assert from "node:assert/strict";
import { test } from "node:test";
import { looksLikePageCode, withoutPageCode } from "../lib/page-code";
import { extractVendorMentionsFromMarkdown } from "../lib/vendor-intelligence";

// The shape a Mintlify docs site leaves in the crawled text (keys invented).
const SETTINGS = `{"docsConfig":{"theme":"mint","integrations":{"posthog":{"apiKey":"phc_example"}},"contextual":{"options":["copy","chatgpt","claude"]}},` +
  `"flags":[{"name":"support-platform-pylon-zendesk","enabled":true,"variant":{"name":"disabled","enabled":false}},{"name":"agent-mintlify-slack","enabled":true}]}`;
const names = (markdown: string) =>
  extractVendorMentionsFromMarkdown(markdown, "https://docs.acme.com/legal/subprocessors", "test").map((mention) => mention.canonicalName);

test("tools named only in a page's own settings are not claims", () => {
  const list = "# Subprocessors\n\n| Name | Purpose |\n| --- | --- |\n| Stripe | Payments |\n";
  assert(names(`${list}\n${SETTINGS.replaceAll("zendesk", "helpdesk")}`).includes("Stripe"));
  assert.deepEqual(names(`${list}\n${SETTINGS}`), names(list));
  assert.deepEqual(names(`${SETTINGS}\n${list}`), names(list));
});

test("a tool named in both the settings and the page is quoted from the page", () => {
  const [mention] = extractVendorMentionsFromMarkdown(`${SETTINGS}\n\nWe use Zendesk to answer support requests, as a service provider.`, "https://acme.com/privacy", "test");
  assert.equal(mention.canonicalName, "Zendesk");
  assert.equal(mention.evidenceSnippet, "We use Zendesk to answer support requests, as a service provider.");
});

test("settings are cut out of a line without losing the text around them", () => {
  assert.equal(withoutPageCode(`Hosted on AWS. ${SETTINGS} Paid through Stripe.`).replace(/\s+/g, " "), "Hosted on AWS. Paid through Stripe.");
});

test("fragments cut from the middle of page code are recognised", () => {
  for (const fragment of [
    SETTINGS.slice(40, 240),
    `t;,&quot;productType&quot;:&quot;PayAndShip&quot;,&quot;design&quot;:&quot;C0002&quot;}},{&quot;name&quot;:&quot;paypal&quot;`,
    `aGk==","AUTH0_DOMAIN":"aAUIQVwIVgVoTVYHWy54A3xw","AUTH0_CLIENT`,
    `</script><link rel=preconnect href=https://cdnjs.cloudflare.com><link rel=preconnect href=https://fonts.googleapis.com>`,
    `();if(result||performance.now()-currentTime>=timeout){clearInterval(_interval)}}),pollInterval)};window.dataLayer.push(function(){})`,
  ]) assert(looksLikePageCode(fragment), fragment);
});

test("vendor lists, tables, definitions and odd links are left alone", () => {
  for (const prose of [
    "Amazon Web Services (cloud hosting); Hightouch (usage events); Snowflake (data warehousing); Fivetran (pipelines); Stripe (payments); Sentry (errors);",
    "| AWS | Sydney (AUS); Oregon (USA); Frankfurt (EU/UK); Canada | Main cloud provider |",
    `"Data Protection Laws" means: (a) the "GDPR"; (b) the "UK GDPR"; "Controller": the party that decides; "Processor": the party that acts.`,
    "* [Stripe3](https://www.example.com/privacy-policy?&&&&&&&&&&&&&&&&&&&&&&)[Learn more](https://stripe.com/privacy)",
    "We load Google Analytics (_ga) and Segment (ajs_user_id) once you accept cookies.",
  ]) {
    assert(!looksLikePageCode(prose), prose);
    assert.equal(withoutPageCode(prose), prose);
  }
});
