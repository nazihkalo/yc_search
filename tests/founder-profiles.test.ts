import assert from "node:assert/strict";
import { test } from "node:test";

import sharp from "sharp";

import {
  buildExtractionMessages,
  estimateCostDollars,
  extractionInputHash,
  hasExtractableText,
  sanitizeExtraction,
  selectLaunchContext,
  toBackgroundJson,
  type FounderExtractionInput,
} from "../lib/founder-background";
import { imageSourcePath, storedImageUrl, transcodeImage } from "../lib/stored-images";
import { parseYcCompanyProfileHtml } from "../lib/yc-company-page";
import { founderImageKey } from "../lib/yc-profile-extras";

const input: FounderExtractionInput = {
  fullName: "Ada Example",
  title: "Founder/CTO",
  companyName: "Acme",
  bio: "CTO @ Acme. Previously Software Engineer at Google. CS @ Stanford '19.",
  launches: [
    { id: 7, title: "Acme launch", tagline: "Robots", body: "Meet the team: Bob was at Stripe. Ada built search at Google." },
  ],
};

test("sanitizeExtraction keeps grounded entries and drops invented ones", () => {
  const raw = {
    current_position: "CTO",
    summary: "Ada worked at Google and studied CS at Stanford.",
    experiences: [
      { kind: "work", organization: "Acme", role: "CTO", field: null, start_year: null, end_year: null, is_current: true, evidence_source: "bio", evidence_quote: "CTO @ Acme" },
      { kind: "work", organization: "Google", role: "Software Engineer", field: null, start_year: null, end_year: null, is_current: false, evidence_source: "bio", evidence_quote: "Previously Software  Engineer at Google" },
      { kind: "education", organization: "Stanford", role: null, field: "CS", start_year: null, end_year: 2019, is_current: false, evidence_source: "bio", evidence_quote: "CS @ Stanford '19" },
      // Not in the text: must be dropped.
      { kind: "work", organization: "Meta", role: "Engineer", field: null, start_year: 2015, end_year: 2016, is_current: false, evidence_source: "bio", evidence_quote: "Engineer at Meta" },
      // Bad kind and bad year: dropped / nulled.
      { kind: "hobby", organization: "Chess", evidence_quote: "CTO @ Acme" },
      { kind: "work", organization: "Google", role: "Software Engineer", field: null, start_year: 1800, end_year: null, is_current: false, evidence_source: "weird", evidence_quote: "Ada built search at Google" },
    ],
    notable: ["", "Built search"],
  };
  const result = sanitizeExtraction(raw, input);
  assert.deepEqual(
    result.experiences.map((entry) => entry.organization),
    ["Acme", "Google", "Stanford"],
  );
  assert.equal(result.experiences[2].end_year, 2019);
  assert.equal(result.current_position, "CTO");
  assert.deepEqual(result.notable, ["Built search"]);
});

test("toBackgroundJson matches the shape the app already reads and leaves out the current company", () => {
  const background = toBackgroundJson(
    {
      current_position: "CTO",
      summary: "s",
      notable: [],
      experiences: [
        { kind: "work", organization: "Acme", role: "CTO", field: null, start_year: 2024, end_year: null, is_current: true, evidence_source: "bio", evidence_quote: "x" },
        { kind: "work", organization: "Google", role: "SWE", field: null, start_year: 2019, end_year: 2023, is_current: false, evidence_source: "bio", evidence_quote: "x" },
        { kind: "education", organization: "Stanford", role: "BS", field: "CS", start_year: null, end_year: 2019, is_current: false, evidence_source: "bio", evidence_quote: "x" },
      ],
    },
    "Acme",
  );
  assert.deepEqual(background.previous_companies, [{ name: "Google", role: "SWE", years: "2019-2023", current: false }]);
  assert.deepEqual(background.education, [{ school: "Stanford", degree: "BS", field: "CS", years: "-2019" }]);
  assert.equal(background.summary, "s");
});

test("launch context prefers launches that name the founder and respects the budget", () => {
  const context = selectLaunchContext({
    ...input,
    launches: [
      { id: 1, title: "Other", tagline: null, body: "x".repeat(5000) },
      { id: 2, title: "Ours", tagline: null, body: "Ada leads engineering." },
    ],
  });
  assert.ok(context.startsWith('<launch id="2">'));
  assert.ok(context.length < 4000);
});

test("input hash is stable and changes with the bio or model", () => {
  const a = extractionInputHash("gpt-6-luna", input);
  assert.equal(a, extractionInputHash("gpt-6-luna", { ...input }));
  assert.notEqual(a, extractionInputHash("gpt-6-luna", { ...input, bio: "New bio" }));
  assert.notEqual(a, extractionInputHash("other-model", input));
  assert.ok(buildExtractionMessages(input).user.includes("<bio>"));
  assert.equal(hasExtractableText({ ...input, bio: null, launches: [] }), false);
});

test("cost estimate uses per-million pricing and cached input", () => {
  assert.equal(estimateCostDollars("gpt-6-luna", { input: 1_000_000, cachedInput: 0, output: 1_000_000 }), 0.6);
  assert.equal(estimateCostDollars("gpt-6-luna", { input: 1_000_000, cachedInput: 1_000_000, output: 0 }), 0.01);
  assert.equal(estimateCostDollars("unknown-model", { input: 1, cachedInput: 0, output: 1 }), null);
});

test("image helpers strip signatures and build app URLs", () => {
  assert.equal(
    imageSourcePath("https://bookface-images.s3.us-west-2.amazonaws.com/avatars/abc.jpg?X-Amz-Expires=3600&X-Amz-Signature=zzz"),
    "bookface-images.s3.us-west-2.amazonaws.com/avatars/abc.jpg",
  );
  assert.equal(imageSourcePath(null), null);
  assert.equal(storedImageUrl("yc/founder/123"), "/api/images/yc/founder/123");
  assert.equal(storedImageUrl(null), null);
  assert.equal(founderImageKey({ ycUserId: 42, fullName: "A B" }, 1), "yc/founder/42");
  assert.equal(founderImageKey({ ycUserId: null, fullName: "Ada O'Neil" }, 9), "yc/founder/c9-ada-o-neil");
});

test("transcodeImage shrinks to WebP within the variant bounds", async () => {
  const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#336699" } }).png().toBuffer();
  const avatar = await transcodeImage(png, "avatar");
  assert.equal(avatar.contentType, "image/webp");
  assert.ok(avatar.width <= 320 && avatar.height <= 320);
  const meta = await sharp(avatar.bytes).metadata();
  assert.equal(meta.format, "webp");
});

test("parseYcCompanyProfileHtml reads founders, partner, photos, answers and launches", () => {
  const payload = {
    props: {
      company: {
        id: 1,
        slug: "acme",
        name: "Acme",
        website: "https://acme.dev",
        founders: [
          { user_id: 10, is_active: true, full_name: "Ada Example", title: "CTO", founder_bio: "bio", avatar_thumb_url: "https://bookface-images.s3.amazonaws.com/avatars/a.jpg?X-Amz-Signature=1", linkedin_url: "", twitter_url: "https://x.com/ada" },
          { user_id: 11, is_active: false, full_name: "Bob Former", title: null, founder_bio: null, avatar_thumb_url: null, linkedin_url: null, twitter_url: null },
        ],
        primary_group_partner: { id: 5, full_name: "Pat Partner", avatar_thumb_url: "https://bookface-images.s3.amazonaws.com/avatars/p.jpg?sig=1" },
        company_photos: [{ id: 99, url: "https://bookface-images.s3.amazonaws.com/attachments/x.png?sig=2", photo_type: "team" }, { id: 100, url: null }],
        free_response_question_answers: [{ id: 6, question: "Why now?", answer: "Because.\r\nReally." }, { id: "7", question: "Empty", answer: "" }],
      },
      newsItems: [],
      launches: [{ id: 3, title: "Launch", tagline: "t", body: "b", url: "https://www.ycombinator.com/launches/x", ycdc_launch_url: null, created_at: "2026-01-01T00:00:00Z", slug: "x", total_vote_count: 12 }],
    },
  };
  const encoded = JSON.stringify(payload).replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const snapshot = parseYcCompanyProfileHtml(`<div id="app" data-page="${encoded}"></div>`, "https://www.ycombinator.com/companies/acme");

  // The markdown snapshot keeps current founders only, so existing hashes and embeddings are unchanged.
  assert.deepEqual(snapshot.founders.map((founder) => founder.fullName), ["Ada Example"]);
  assert.ok(!snapshot.markdown.includes("Pat Partner"));

  const extras = snapshot.extras!;
  assert.deepEqual(extras.founders.map((founder) => [founder.fullName, founder.isActive, founder.ycUserId]), [
    ["Ada Example", true, 10],
    ["Bob Former", false, 11],
  ]);
  assert.equal(extras.partner?.fullName, "Pat Partner");
  assert.deepEqual(extras.photos.map((photo) => photo.id), [99]);
  assert.deepEqual(extras.answers, [{ id: "6", question: "Why now?", answer: "Because.\nReally." }]);
  assert.equal(extras.launches[0].voteCount, 12);
  assert.equal(extras.launches[0].slug, "x");
});
