// Crawled pages can carry raw page code in their text: a docs platform's JSON
// settings, inline scripts, unrendered HTML. Tool names in there are not claims
// by the company (Mintlify ships a "support-platform-pylon-zendesk" feature
// flag on every docs site it hosts), and the text is not fit to show anyone.
const JSON_KEY = /(?:"|&quot;)[\w$-]+(?:"|&quot;)\s*:/g;
// One value running straight into the next key: `","KEY":"`. Never prose.
const JSON_PAIR = /["}\]],"[\w$-]+":["{[]/;
const HTML_TAG = /<\/?(?:div|span|script|style|svg|html|head|body|meta|button|iframe|link rel)\b/gi;
// Only marks that prose and links never use: "(hosting); Stripe (payments);" is
// an ordinary vendor list, and "?a&&&&" is an ordinary, if odd, link.
const SCRIPT_TOKEN = /\bfunction\b[\w\s]*\(|\w\)?\s?=>|\b(?:var|const|let) \w+\s*=|\b(?:window|document)\.[a-z]\w*|[\w)](?:&&|\|\|)[\w!(]|[\w)"']\s?[!=]==?\s?[\w"'!]|\)\{|\}\)?[;)]/g;

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;

/** True when a passage is page code, or a fragment cut out of the middle of it. */
export function looksLikePageCode(text: string) {
  return JSON_PAIR.test(text) || count(text, JSON_KEY) >= 3 || count(text, HTML_TAG) >= 2 ||
    count(text, SCRIPT_TOKEN) >= Math.max(4, text.length / 150);
}

/** Drops page code from crawled markdown, keeping the prose, lists and tables. */
export function withoutPageCode(markdown: string) {
  return markdown.split("\n").map((line) => {
    if (!looksLikePageCode(line)) return line;
    // JSON often follows real text on the same line, so cut out only the JSON.
    const start = line.search(/[[{]+\s*"/);
    if (start < 0) return "";
    const end = Math.max(line.lastIndexOf("}"), line.lastIndexOf("]"));
    const rest = `${line.slice(0, start)} ${end > start ? line.slice(end + 1) : ""}`;
    return looksLikePageCode(rest) ? "" : rest;
  }).join("\n");
}
