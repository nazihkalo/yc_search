import assert from "node:assert/strict";
import test from "node:test";

import { keptRates } from "../lib/stack/kept";
import type { ListCopy, ListedTool } from "../lib/stack/switches";
import { buildToolMap, findRivals, MAP_MIN_DATED, placeTools, type ListedStack } from "../lib/stack/tool-map";

const tool = (id: number, name: string, category = "messaging-infrastructure", domain: string | null = null): ListedTool => ({ id, name, slug: null, domain, category });
const many = (count: number, year: number | null, tools: number[], from = 0): ListedStack[] => Array.from({ length: count }, (_, index) => ({ companyId: from + index, year, tools }));

test("a tool is placed by the companies that list it and the share of them that are young", () => {
  const map = buildToolMap([...many(15, 2024, [1]), ...many(10, 2010, [1, 1, 2]), ...many(5, null, [1, 2])], [tool(1, "Resend"), tool(2, "SendGrid")], 2022);
  assert.deepEqual([map.companies, map.dated, map.young], [30, 25, 15]);
  // SendGrid has 15 companies but only 10 with a known year, too few to place it.
  assert.deepEqual(map.tools.map((row) => [row.name, row.companies, row.dated, row.young]), [["Resend", 30, 25, 15]]);
  const edge = (count: number) => buildToolMap(many(count, 2022, [1]), [tool(1, "Resend")], 2022).tools.map((row) => row.young);
  assert.deepEqual([edge(MAP_MIN_DATED - 1), edge(MAP_MIN_DATED)], [[], [MAP_MIN_DATED]]);
});

const years = { youngFrom: 2022, oldUntil: 2015 };
const filler = [11, 12, 13, 14].map((id) => tool(id, `Filler${id}`, `kind-${id}`)), fill = filler.map((item) => item.id);
const [a, b] = [tool(1, "Resend"), tool(2, "SendGrid")];

test("rivals are tools for one job that share a stack far less than chance would have it", () => {
  // 100 companies: half use one, half the other, 5 use both. Independent choices would give 55 * 50 / 100 = 27.5.
  const stacks = [...many(50, 2024, [1, ...fill]), ...many(45, 2024, [2, ...fill]), ...many(5, 2024, [1, 2, ...fill])];
  const [found, ...others] = findRivals(stacks, [a, b, ...filler], years);
  assert.equal(others.length, 0);
  assert.deepEqual([found.tools.map((item) => item.name), found.both, found.expected], [["Resend", "SendGrid"], 5, 27.5]);
  // Different jobs, two names of one vendor, and lists too short to show a choice are not rivalries.
  assert.deepEqual(findRivals(stacks, [a, tool(2, "SendGrid", "crm"), ...filler], years), []);
  assert.deepEqual(findRivals(stacks, [tool(1, "Google"), tool(2, "Google Workspace"), ...filler], years), []);
  assert.deepEqual(findRivals(stacks.map((stack) => ({ ...stack, tools: stack.tools.slice(0, 4) })), [a, b, ...filler], years), []);
});

test("tools of different generations are not rivals for that reason alone", () => {
  // Every young company uses one and every old company the other: nothing says they would not mix.
  assert.deepEqual(findRivals([...many(60, 2024, [1, ...fill]), ...many(60, 2005, [2, ...fill])], [a, b, ...filler], years), []);
});

test("logos keep apart, stay inside the plot, and names never cover one another", () => {
  const tools = Array.from({ length: 40 }, (_, index) => ({ name: `Tool number ${index}`, companies: 30 + (index % 5) * 200, dated: 100, young: 40 + (index % 7) }));
  const size = { width: 900, height: 560 }, spots = placeTools(tools, size, { least: 20, most: 5000 });
  for (const [index, spot] of spots.entries()) {
    assert.ok(spot.x >= 18 && spot.x <= 882 && spot.y >= 18 && spot.y <= 498);
    for (const other of spots.slice(index + 1)) assert.ok(Math.hypot(spot.x - other.x, spot.y - other.y) > 25, "logos overlap");
  }
  assert.ok(spots.some((spot) => spot.name));
  // Alone, a tool sits exactly at its values and higher counts sit higher.
  const [low] = placeTools([{ name: "A", companies: 50, dated: 100, young: 50 }], size, { least: 20, most: 5000 }), [high] = placeTools([{ name: "A", companies: 500, dated: 100, young: 50 }], size, { least: 20, most: 5000 });
  assert.equal(low.x, 450);
  assert.ok(high.y < low.y && low.name === "below");
  // With another logo right under it, the name moves to a free side.
  const stacked = placeTools([{ name: "Upper", companies: 500, dated: 100, young: 50 }, { name: "Lower", companies: 440, dated: 100, young: 50 }], size, { least: 20, most: 5000 });
  assert.deepEqual(stacked.map((spot) => spot.name), ["above", "below"]);
});

const now = new Date("2026-12-27T00:00:00Z");
const crm = tool(1, "HubSpot", "crm"), rest = [2, 3, 4].map((id) => tool(id, `Other${id}`, `kind-${id}`));
const copy = (companyId: number, at: string, tools: ListedTool[], extra: Partial<ListCopy> = {}): ListCopy => ({ companyId, pageUrl: `https://c${companyId}.com/subprocessors`, capturedAt: `${at}T00:00:00.000Z`, vendors: tools.length, tools, ...extra });
const hubspot = (copies: ListCopy[], current: string[] = []) => { const row = keptRates(copies, new Set(current), now).tools.find((item) => item.id === 1); return row ? [row.kept, row.listed] : null; };

test("a tool is kept when the newest list, another page or today's evidence still names it", () => {
  const start = Array.from({ length: 12 }, (_, company) => copy(company, "2024-11-01", [crm, ...rest]));
  const end = (company: number, tools: ListedTool[], extra: Partial<ListCopy> = {}) => copy(company, "2026-11-01", tools, extra);
  const still = Array.from({ length: 8 }, (_, company) => end(company, [crm, ...rest]));
  const gone = [8, 9, 10, 11].map((company) => end(company, rest));
  assert.deepEqual(hubspot([...start, ...still, ...gone]), [8, 12]);
  assert.deepEqual(hubspot([...start, ...still, ...gone], ["8:1"]), [9, 12]);
  assert.deepEqual(hubspot([...start, ...still, ...gone, end(9, [crm], { pageUrl: "https://c9.com/privacy" })]), [9, 12]);
  assert.deepEqual(hubspot([...start, ...still, ...gone.slice(1), end(8, [tool(9, "HubSpot CRM", "crm"), ...rest])]), [9, 12]);
  assert.deepEqual(keptRates([...start, ...still, ...gone], new Set(), now).all, { listed: 48, kept: 44 });
});

test("old, gapped and shrunken lists are left out, and so are tools few companies listed", () => {
  const start = Array.from({ length: 11 }, (_, company) => copy(company, "2024-11-01", [crm, ...rest]));
  const end = Array.from({ length: 10 }, (_, company) => copy(company, "2026-11-01", rest));
  assert.deepEqual(hubspot([...start, ...end]), [0, 10]);
  assert.deepEqual(hubspot([...start, ...end, copy(10, "2025-10-01", rest)]), [0, 10], "newest copy over a year old");
  assert.deepEqual(hubspot([...start, ...end, copy(10, "2026-11-01", rest.slice(0, 1))]), [0, 10], "most of the list vanished");
  assert.deepEqual(hubspot([...start.slice(0, 10), copy(10, "2026-01-01", [crm, ...rest]), ...end, copy(10, "2026-11-01", rest)]), [0, 10], "copies too close together");
  assert.equal(hubspot([...start, ...end.slice(1)]), null);
});
