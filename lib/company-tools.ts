import { looksLikePageCode } from "./page-code";
import { displayName, namesLegalEntity, strict } from "./stack/merge";
import { logoDomain } from "./stack/logo-domains";
import { type ToolCategory, categoryInfo, categoryRank } from "./vendor-categories";

// Turns the vendor pipeline's rows into what a company page shows: one entry per
// tool, saying what it is for and where that is published. The pipeline stores a
// fixed-length cut of the page around each name, so a snippet starts and ends
// mid-word and carries table pipes and neighbouring vendors. Nothing here guesses:
// a purpose is taken only where the page's own layout marks it, and is otherwise null.

export type ToolRelationship = "subprocessor" | "disclosed" | "mentioned";

export type ToolSource = { url: string; label: string };

export type CompanyTool = {
  id: number;
  name: string;
  domain: string | null;
  category: ToolCategory;
  relationship: ToolRelationship;
  /** What the company says it uses the tool for, as a short label. */
  purpose: string | null;
  /** Where the tool processes data, when the list says so. */
  location: string | null;
  /** A whole sentence from the page naming the tool, when there is no purpose. */
  quote: string | null;
  sources: ToolSource[];
  lastCheckedAt: string | null;
};

export type CompanyVendorRow = {
  /** The vendor that stands for this one after duplicate spellings are folded. */
  id: number;
  name: string;
  /** Spellings the page may use: as listed there, and as the vendor was first stored. */
  spellings: string[];
  domain: string | null;
  category: string | null;
  relationshipType: string;
  evidenceUrl: string | null;
  evidenceSnippet: string | null;
  lastCheckedAt: string | null;
};

const MAX_PURPOSE = 120;
const MAX_QUOTE = 220;

const PLACE = String.raw`(?:the )?(?:United States(?: of America)?|USA|U\.S\.A?\.?|US|United Kingdom|UK|European Union|European Economic Area|EU|EEA|Europe|Global|Worldwide|Canada|Ireland|Germany|France|Netherlands|Australia|Singapore|India|Japan|Israel|Sweden|Switzerland|Spain|Poland|Brazil|Finland|Denmark|Norway|Belgium|Austria|Italy|Estonia|South Africa|New Zealand|(?:us|eu|ap|ca)-[a-z]+-\d)`;
const PLACES_ONLY = new RegExp(String.raw`^${PLACE}(?:\s*(?:[,/;&]|and|or)?\s*${PLACE})*$`);
const PLACE_START = new RegExp(String.raw`(?:^|\s)(${PLACE}(?:\s*(?:,|/|and)\s*${PLACE})*)(?=[\s,.;|]|$)`);
const PLACE_NAMES: Record<string, string> = { "united states of america": "United States", usa: "United States", "u.s.": "United States", "u.s.a.": "United States", us: "United States", uk: "United Kingdom", eu: "European Union", eea: "European Economic Area", worldwide: "Global" };

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
const named = (name: string) => `(?<![A-Za-z0-9])${escape(name)}(?![A-Za-z0-9])`;

/** Markdown as a reader sees it: link text without addresses, no images or emphasis. */
export function plainText(markdown: string) {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\((?:[^()]|\([^)]*\))*\)/g, "$1")
    .replace(/<br\s*\/?>/gi, ", ")
    .replace(/<?https?:\/\/[^\s>|]+>?/gi, " ")
    .replace(/&amp;/g, "&").replace(/&nbsp;|[\u200b\u00a0]/g, " ").replace(/&#39;|&rsquo;/g, "’").replace(/&quot;/g, "\"")
    .replace(/\\([*_|[\]()#&-])/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/(^|\s)[*_](?=\S)|(?<=\S)[*_](?=[\s.,;:]|$)/g, "$1")
    .replace(/\s+([,.;:])(?=\s|$)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function tidyPlace(value: string) {
  const places = [...value.matchAll(new RegExp(`(?<![A-Za-z])${PLACE}(?![A-Za-z])`, "g"))]
    .map(([place]) => place.replace(/^the /, "")).map((place) => PLACE_NAMES[place.toLowerCase()] ?? place);
  return [...new Set(places)].join(", ");
}

/** A candidate purpose, tidied, or null when it is not one. */
function tidyPurpose(value: string, names: string[]) {
  let text = plainText(value).replace(/^[\s:•·|–—,.;*-]+|[\s:•·|–—,;*-]+$/g, "").replace(/^PII\s+/, "").replace(/^(?:service|purpose)s?:\s*/i, "").replace(/\s+(?:data )?location:?$/i, "").trim();
  if (text.length > MAX_PURPOSE) {
    // A long cell often opens with the purpose and goes on to explain it.
    const first = text.match(/^.{12,120}?(?=[.;](?:\s|$)|\s[–—]\s)/)?.[0];
    if (!first) return null;
    text = first;
  }
  text = text.replace(/\.$/, "");
  if (text.length < 3 || !/[a-z]{2}/i.test(text) || /[|[\]<>{}#]|\.{3}|…/.test(text)) return null;
  if (PLACES_ONLY.test(text) || names.some((name) => squash(name) === squash(text))) return null;
  if (/^(?:n\/?a|none|no fields|yes|no|pii|active|unknown|optional|required|info|link|website|(?:view|read|see|learn)\b.*|.*\b(?:policy|dpa|scc|sccs|terms|agreement)|description|purpose|services?|location|various|customer data|personal data|.*\b(?:inc|llc|ltd|gmbh|corp)\.?)$/i.test(text)) return null;
  if (/^(?:service providers?|sub-?processors?|vendors?|partners?|third[- ]part(?:y|ies)(?: \w+)?|as\b.*)$/i.test(text) || new RegExp(`^${PLACE}(?![A-Za-z])`).test(text)) return null;
  // Company names, web addresses and form labels that share a cell or line with the purpose.
  if (/\b(?:inc|llc|ltd|gmbh)\b|\.com\b|^com\b|legal name|\bfollowing\b|\bHQ\b|^[^A-Za-z0-9]|\s\*\s|deutschland/i.test(text)) return null;
  // Cut off in the middle of a phrase.
  if (/\b(?:in|of|the|and|or|for|to|with|by|from|on|at|a|an|der|die|das|und|de|la)$/i.test(text)) return null;
  // Addresses and web addresses.
  if (/^\d+\s+\w+|\b\d{5}\b|\b(?:street|avenue|suite|floor|blvd)\b/i.test(text) || /^\S+\.[a-z]{2,}(?:\/\S*)?$/i.test(text)) return null;
  // Brackets left open by a cut.
  if ((text.match(/\(/g)?.length ?? 0) !== (text.match(/\)/g)?.length ?? 0)) return null;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

type Facts = { purpose: string | null; location: string | null; website: string | null };

/** A web address in the tool's own entry, kept only when it reads like the tool's name. */
function websiteIn(text: string, names: string[]) {
  for (const match of text.matchAll(/(?:https?:\/\/)?(?:www\.)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?=[\s/)\]|,]|$)/gi)) {
    const host = match[1].toLowerCase(), labels = host.split(".");
    const label = squash(labels[labels.length - 2] ?? "");
    if (label.length >= 3 && names.some((name) => { const key = strict(name).replace(/ /g, ""); return key === label || (label.length >= 5 && key.startsWith(label)) || (key.length >= 4 && label.startsWith(key)); })) {
      return labels.slice(-2).join(".").length > 5 ? labels.slice(-2).join(".") : host;
    }
  }
  return null;
}

/** "| OpenAI | AI support | United States | [Policy](…) |" */
function fromTable(snippet: string, names: string[]): Facts | null {
  if (!snippet.includes("|")) return null;
  // Line breaks are gone from the snippet, so a row ends where two pipes meet.
  const rows = snippet.split(/\|\s+\|/);
  for (const [index, row] of rows.entries()) {
    const cells = row.split("|");
    // The last row is cut short unless its closing pipe made it in.
    const whole = index < rows.length - 1 || /\|\s*$/.test(snippet);
    const usable = whole ? cells : cells.slice(0, -1);
    const filled = usable.map((cell) => cell.trim()).filter(Boolean);
    if (!filled.length || !names.some((name) => startsWithName(plainText(filled[0]), name))) continue;
    // In a cut first row the "first cell" may be any column, so it must open with the pipe.
    if (index === 0 && !/^\s*\|/.test(snippet)) continue;
    const rest = filled.slice(1);
    const place = rest.map(plainText).find((cell) => PLACES_ONLY.test(cell));
    const purpose = rest.map((cell) => tidyPurpose(cell, names)).find(Boolean) ?? null;
    if (purpose || place) return { purpose, location: place ? tidyPlace(place) : null, website: websiteIn(row, names) };
  }
  return null;
}

/** True for a cell that is the name, or the name with its legal form or a bracket after it. */
function startsWithName(cell: string, name: string) {
  return cell.length <= 90 && new RegExp(`^${named(name)}(?:$|[,.(]|\\s+(?:\\(|Inc|LLC|Ltd|Limited|Corp|GmbH|B\\.?V|PBC|SAS|Technologies|Labs|Software))`, "i").test(cell);
}

/**
 * "Anthropic AI model provider United States Auth0 …" and "OpenAI • AI services Daytona …":
 * a list whose rows ran together. The entry ends at a place, a web address or another
 * tool of the same company, and without such an end it is not trusted.
 */
function fromRunOn(text: string, names: string[], others: string[]): Facts | null {
  for (const name of names) {
    for (const match of text.matchAll(new RegExp(named(name), "gi"))) {
      const after = text.slice(match.index + match[0].length)
        .replace(/^,?\s*(?:Inc|LLC|Ltd|Limited|Corp|GmbH|PBC|B\.V)\b\.?,?/i, "");
      const bullet = /^\s*[•·]/.test(after);
      const body = after.replace(/^[\s•·]+/, "");
      const place = PLACE_START.exec(body);
      const site = /(?:^|\s)(?:[a-z0-9-]+\.)+[a-z]{2,}(?=[\s/]|$)/.exec(body);
      const ends = [place?.index, site?.index];
      if (bullet) ends.push(/\s#{1,6}\s/.exec(body)?.index);
      if (bullet) for (const other of others) { const at = new RegExp(named(other)).exec(body); if (at) ends.push(at.index); }
      const end = Math.min(...ends.map((at) => at ?? Infinity));
      if (!Number.isFinite(end) || end > 90) continue;
      const between = body.slice(0, end).trim();
      // Another tool's name inside means the entry ended earlier; a full stop or a small first letter means prose.
      if (/[•·|]|[.!?:]\s|^[a-z(]/.test(between) || (!bullet && others.some((other) => new RegExp(named(other)).test(between)))) continue;
      const location = place && place.index <= end + 1 ? tidyPlace(place[1]) : null;
      const purpose = tidyPurpose(between, names);
      if (!purpose || purpose.split(" ").length > 12 || /\b(?:we|our|you|your|us|is|are|may|will)\b/i.test(purpose)) continue;
      return { purpose, location, website: site ? websiteIn(body.slice(site.index, site.index + 80), names) : null };
    }
  }
  return null;
}

/** "H HubSpot PII Helps manage customer relationships. L Loops PII …": trust centers that mark who sees personal data, each entry led by its initials. */
function fromInitials(text: string, names: string[]): Facts | null {
  for (const name of names) {
    const found = new RegExp(`${named(name)} PII (.+?)(?:\\.(?=\\s)|\\s[A-Z0-9]{1,2}\\s(?=[A-Za-z]))`, "i").exec(text)?.[1];
    if (!found || /^[A-Z0-9]{1,2}\s[A-Z]/.test(found)) continue;
    const purpose = tidyPurpose(found, names);
    if (purpose) return { purpose, location: null, website: null };
  }
  return null;
}

/** "* AI processing: OpenAI, Anthropic" gives the label; "* Mux: video hosting" and "* Mux (video hosting)" give what follows. */
function fromListItem(snippet: string, names: string[]): Facts | null {
  const items = snippet.split(/(?:^|\s)[*•-]\s+(?=[\S])/);
  for (const [index, raw] of items.entries()) {
    if (index === 0) continue;
    const item = plainText(raw), last = index === items.length - 1;
    for (const name of names) {
      const at = new RegExp(named(name), "i").exec(item);
      if (!at) continue;
      const after = item.slice(at.index + at[0].length);
      const bracket = after.match(/^\s*\(([^()]{4,90})\)/)?.[1];
      // Lower case, so "Stripe (payments)" but not "Firecrawl (Mendable, Inc.)".
      const described = bracket && /^(?:[a-z]|AI\b)/.test(bracket) && !/^(?:an?|now|formerly|including|via|e\.g|see|if|or|d\/b\/a|dba)\b/.test(bracket) ? tidyPurpose(bracket, names) : null;
      if (described) return { purpose: described, location: null, website: null };
      if (at.index === 0) {
        const follows = after.match(/^(?:,? (?:Inc|LLC|Ltd)\.?)?\s*(?::|[–—]|\s-\s)\s*([^.]{3,120})(\.|$)/);
        const purpose = follows && (follows[2] || !last) ? tidyPurpose(follows[1], names) : null;
        if (purpose) return { purpose, location: null, website: null };
      }
      const label = item.slice(0, at.index).match(/^([A-Z][^:.]{2,60}):\s*[^.:]*$/)?.[1];
      const purpose = label && !/\b(?:we|you|your|our|examples?|note|disclosures?|servers?|agents?|integrations?)\b/i.test(label) ? tidyPurpose(label, names) : null;
      if (purpose) return { purpose, location: null, website: null };
    }
  }
  return null;
}

const USE = /\b(?:us(?:e|es|ing)|utiliz\w+|host(?:s|ed|ing)?|power(?:s|ed)|process(?:es|ed|ing|or)|provid(?:es|ed|er)|stor(?:es|ed|ing|age)|deliver(?:s|ed)|sen[dt]s?|manag(?:es|ed)|encrypt\w*|rel(?:y|ies)|run(?:s|ning)?|handle[sd]?)\b/i;

/** A whole sentence naming the tool and saying something is done with it. Cut and marked-up text never qualifies. */
function sentenceAbout(snippet: string, names: string[]) {
  if (snippet.includes("|")) return null;
  // Headings and list marks break sentences as surely as full stops do.
  const blocks = snippet.split(/\s(?:#{1,6}|[*•])\s+|\*\*/);
  for (const [blockIndex, block] of blocks.entries()) {
    const text = plainText(block);
    const sentences = text.split(/(?<=[a-z0-9)’”"]{2}[.!?]["”’)]?)\s+(?=["“(]?[A-Z])|(?<=[a-z)]) (?=(?:We|Our|The|This|These|You|Your|If|When|It|They|Used)\s)/);
    for (const [index, sentence] of sentences.entries()) {
      if (blockIndex === 0 && index === 0) continue;
      if (sentence.length < 30 || sentence.length > MAX_QUOTE || !/^["“]?[A-Z]/.test(sentence) || /^(?:Used|Description|Purpose)\b/.test(sentence) || !/[.!?]["”’)]?$/.test(sentence)) continue;
      if (/[[\]{}<>#_]|\b(?:opt[- ]out|cookies?|PII|click here)\b/i.test(sentence) || !USE.test(sentence)) continue;
      // Table cells read as one line: "Monitoring USA Resend Sends …", "Processing Activity: …".
      if (/\b(?:USA|United States|Australia|Ireland|EU) [A-Z]|\b(?:Activity|Mechanism|Details|Location)\b/.test(sentence)) continue;
      if (names.some((name) => new RegExp(named(name), "i").test(sentence))) return sentence.replace(/^[A-Z]{1,2} (?=[A-Z])/, (start) => names.some((name) => sentence.startsWith(start + name)) ? "" : start);
    }
  }
  return null;
}

export function readSnippet(snippet: string, names: string[], others: string[] = []): Facts & { quote: string | null } {
  const empty = { purpose: null, location: null, website: null, quote: null };
  if (looksLikePageCode(snippet)) return empty;
  const facts = fromTable(snippet, names)
    ?? (snippet.includes("|") ? null : fromInitials(snippet, names) ?? fromListItem(snippet, names) ?? fromRunOn(snippet.includes("](") ? plainText(snippet) : snippet, names, others));
  return { ...empty, ...facts, quote: facts?.purpose ? null : sentenceAbout(snippet, names) };
}

/** A vendor's name as people say it. */
export function toolName(name: string) {
  const clean = plainText(name).replace(/^["“'*\s]+|["”'*\s:;,]+$/g, "");
  const bracket = clean.match(/^(.+?)\s*\(([^()]+)\)$/);
  if (!bracket) return displayName(clean.split(/\s+(?:d\/b\/a|dba)\s+/i).pop()!);
  const [, outer, inner] = bracket;
  const brand = inner.match(/^(?:d\/b\/a|dba)\s+(.+)$/i)?.[1];
  if (brand) return displayName(brand);
  // "Sentry (Functional Software, Inc.)", "Auth0 (an Okta company)"
  if (namesLegalEntity(inner) || /^(?:an?|formerly|previously|now|part of|including)\b/i.test(inner)) return displayName(outer);
  return `${displayName(outer)} (${inner})`;
}

/** Headings, sentences and run-on cells that were stored as vendors. Anything with a web address is a real one. */
export function isToolName(name: string, domain: string | null) {
  if (domain) return true;
  if (/\*\*|[[\]|<>{}]|https?:|^(?:to|the|we|our|your|if|when|for|by)\s|:\s/i.test(name) || !/[a-z]/i.test(name)) return false;
  if (/[a-z](?:Services|Cloud infrastructure, services,) and support$|\binfrastructure, services\b/.test(name)) return false;
  return namesLegalEntity(name) || name.trim().split(/\s+/).length <= 5;
}

export function sourceLabelFor(url: string) {
  const value = url.toLowerCase();
  if (/sub-?_?processor/.test(value)) return "Subprocessor list";
  if (/\bdpa\b|data-?processing/.test(value)) return "Data processing agreement";
  if (/cookie/.test(value)) return "Cookie policy";
  if (/privacy|gdpr/.test(value)) return "Privacy policy";
  if (/\btrust\b|safebase|vanta|drata/.test(value)) return "Trust center";
  if (/security/.test(value)) return "Security page";
  if (/terms|legal|\btos\b/.test(value)) return "Legal page";
  return "Company website";
}

const RELATIONSHIP: Record<string, ToolRelationship> = { subprocessor: "subprocessor", disclosed_vendor: "disclosed" };
const RANK: ToolRelationship[] = ["subprocessor", "disclosed", "mentioned"];

/** One entry per tool, in category order, the company's formal list first within each. */
export function buildCompanyTools(rows: CompanyVendorRow[]): CompanyTool[] {
  const spellings = (row: CompanyVendorRow) => [...new Set([...row.spellings, row.name, toolName(row.name)].map((name) => name.trim()).filter((name) => name.length >= 2))]
    .sort((a, b) => b.length - a.length);
  const groups = new Map<number, CompanyVendorRow[]>();
  for (const row of rows) groups.set(row.id, [...(groups.get(row.id) ?? []), row]);
  const namesOf = new Map([...groups].map(([id, group]) => [id, [...new Set(group.flatMap(spellings))]]));

  const tools: CompanyTool[] = [];
  for (const [id, group] of groups) {
    const first = group[0];
    if (!isToolName(first.name, first.domain)) continue;
    const relationOf = (row: CompanyVendorRow) => RELATIONSHIP[row.relationshipType] ?? "mentioned";
    const ranked = [...group].sort((a, b) => RANK.indexOf(relationOf(a)) - RANK.indexOf(relationOf(b)));
    const others = [...namesOf].filter(([other]) => other !== id).flatMap(([, names]) => names).filter((name) => name.length >= 3);
    const read = ranked.filter((row) => row.evidenceSnippet).map((row) => readSnippet(row.evidenceSnippet!, namesOf.get(id)!, others));
    const sources = new Map<string, ToolSource>();
    for (const row of ranked) {
      if (row.evidenceUrl && /^https?:\/\//i.test(row.evidenceUrl)) {
        const key = row.evidenceUrl.replace(/[#?].*$/, "").replace(/\/+$/, "").toLowerCase();
        if (!sources.has(key)) sources.set(key, { url: row.evidenceUrl, label: sourceLabelFor(row.evidenceUrl) });
      }
    }
    const purpose = read.find((facts) => facts.purpose)?.purpose ?? null;
    const name = toolName(first.name);
    tools.push({
      id,
      name,
      domain: logoDomain(name, first.domain) || read.find((facts) => facts.website)?.website || null,
      category: categoryInfo(first.category),
      relationship: relationOf(ranked[0]),
      purpose,
      location: read.find((facts) => facts.location)?.location ?? null,
      quote: purpose ? null : read.find((facts) => facts.quote)?.quote ?? null,
      sources: [...sources.values()],
      lastCheckedAt: group.map((row) => row.lastCheckedAt).filter((date): date is string => Boolean(date)).sort().pop() ?? null,
    });
  }
  return tools.sort((a, b) => categoryRank(a.category.key) - categoryRank(b.category.key)
    || RANK.indexOf(a.relationship) - RANK.indexOf(b.relationship) || a.name.localeCompare(b.name));
}
