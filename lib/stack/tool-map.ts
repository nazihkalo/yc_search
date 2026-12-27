import { sameVendor, type ListedTool } from "./switches";

// What the tools companies list themselves say about each tool: whose choice it is, and which rivals it rarely shares a stack with.
// Only companies' own lists count here. Vendors publish their biggest and oldest customers, so their pages would push a tool
// toward "established" by how it markets itself. Kept free of the database so it can be tested.

/** One company's own list: the categorised tools it names, and its founding year where known. */
export type ListedStack = { companyId: number; year: number | null; tools: number[] };

/** A tool needs this many companies with a known founding year before their ages say anything. */
export const MAP_MIN_DATED = 20;
/** Tools listed by this many companies sit in the upper half of the map. */
export const MAP_POPULAR = 100;
/** A category's own map needs this many tools. */
export const MAP_MIN_TOOLS = 3;

export type MapTool = ListedTool & { companies: number; dated: number; young: number };
/** `young` of the `dated` companies were founded in `youngFrom` or later: the share a tool's own is read against. */
export type ToolMap = { youngFrom: number; companies: number; dated: number; young: number; tools: MapTool[] };

export function buildToolMap(stacks: ListedStack[], tools: ListedTool[], youngFrom: number): ToolMap {
  const counts = new Map<number, { companies: number; dated: number; young: number }>();
  const total = { companies: 0, dated: 0, young: 0 };
  for (const stack of stacks) {
    const add = (count: typeof total) => { count.companies += 1; if (stack.year !== null) { count.dated += 1; if (stack.year >= youngFrom) count.young += 1; } };
    add(total);
    for (const id of new Set(stack.tools)) { const count = counts.get(id) ?? { companies: 0, dated: 0, young: 0 }; add(count); counts.set(id, count); }
  }
  return { youngFrom, ...total, tools: tools.flatMap((tool) => { const count = counts.get(tool.id); return count && count.dated >= MAP_MIN_DATED ? [{ ...tool, ...count }] : []; })
    .sort((a, b) => b.companies - a.companies || a.name.localeCompare(b.name)) };
}

/** A list shorter than this says little about what a company chose not to use. */
export const RIVAL_MIN_STACK = 5;
/** Two rivals must be expected together this often before their absence means something. */
export const RIVAL_MIN_EXPECTED = 15;
/** Rivals are found together at most this share of the expected number of times. */
export const RIVAL_MAX_RATIO = 0.6;

export type Rivals = { tools: [ListedTool, ListedTool]; /** Companies listing both. */ both: number; /** Companies that would, if one choice had nothing to do with the other. */ expected: number };

/**
 * Tools for the same job that rarely share a stack, rarest first.
 * What is expected is worked out among companies of about the same age with lists of about the same length, then added up:
 * otherwise two tools for young companies would look like friends, and two for different generations like rivals.
 */
export function findRivals(stacks: ListedStack[], tools: ListedTool[], years: { youngFrom: number; oldUntil: number }): Rivals[] {
  const age = (year: number | null) => (year === null ? "unknown" : year >= years.youngFrom ? "young" : year <= years.oldUntil ? "old" : "between");
  const bands = new Map<string, { companies: number; uses: Map<number, number> }>();
  const both = new Map<string, number>(), key = (a: number, b: number) => (a < b ? `${a} ${b}` : `${b} ${a}`);
  const category = new Map(tools.map((tool) => [tool.id, tool.category]));
  for (const stack of stacks) {
    const listed = [...new Set(stack.tools)].filter((id) => category.has(id));
    if (listed.length < RIVAL_MIN_STACK) continue;
    const name = `${age(stack.year)} ${listed.length < 8 ? "short" : listed.length < 16 ? "middling" : "long"}`;
    const band = bands.get(name) ?? { companies: 0, uses: new Map<number, number>() };
    bands.set(name, band);
    band.companies += 1;
    for (const id of listed) band.uses.set(id, (band.uses.get(id) ?? 0) + 1);
    listed.forEach((a, index) => { for (const b of listed.slice(index + 1)) if (category.get(a) === category.get(b)) both.set(key(a, b), (both.get(key(a, b)) ?? 0) + 1); });
  }
  const jobs = new Map<string, ListedTool[]>();
  for (const tool of tools) jobs.set(tool.category, [...(jobs.get(tool.category) ?? []), tool]);
  const found = [...jobs.values()].flatMap((job) => job.flatMap((a, index) => job.slice(index + 1).flatMap((b): Rivals[] => {
    const expected = [...bands.values()].reduce((sum, band) => sum + ((band.uses.get(a.id) ?? 0) * (band.uses.get(b.id) ?? 0)) / band.companies, 0);
    const seen = both.get(key(a.id, b.id)) ?? 0;
    return expected >= RIVAL_MIN_EXPECTED && seen <= expected * RIVAL_MAX_RATIO && !sameVendor(a, b) ? [{ tools: [a, b], both: seen, expected }] : [];
  })));
  return found.sort((x, y) => x.both / x.expected - y.both / y.expected || y.expected - x.expected);
}

export type Placed = { x: number; y: number; /** The side of the logo with room for the name, if any has. */ name: "below" | "above" | "right" | "left" | null };
const LOGO = 26, NAME_HEIGHT = 15, CHAR = 6.4;
export const MAP_PAD = { left: 22, right: 22, top: 40, bottom: 74 };

/** Where a share and a count fall inside a plot of this size, in pixels. Companies are on a log scale from `least` to `most`. */
export function mapScale(size: { width: number; height: number }, range: { least: number; most: number }) {
  const low = Math.log(range.least), high = Math.max(Math.log(range.most), low + 1);
  return {
    x: (share: number) => MAP_PAD.left + share * (size.width - MAP_PAD.left - MAP_PAD.right),
    y: (companies: number) => size.height - MAP_PAD.bottom - ((Math.log(companies) - low) / (high - low)) * (size.height - MAP_PAD.top - MAP_PAD.bottom),
  };
}

/** Puts each logo at its values, then nudges overlapping ones apart, and names the best-known tools first where there is room. */
export function placeTools(tools: Pick<MapTool, "name" | "companies" | "dated" | "young">[], size: { width: number; height: number }, range: { least: number; most: number }): Placed[] {
  const scale = mapScale(size, range), gap = LOGO + 6;
  const spots = tools.map((tool) => ({ x: scale.x(tool.young / tool.dated), y: scale.y(tool.companies), name: null as Placed["name"] }));
  for (let pass = 0; pass < 120; pass++) {
    let moved = false;
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      const a = spots[i], b = spots[j], dx = b.x - a.x || 0.1, dy = b.y - a.y || 0.1, distance = Math.hypot(dx, dy);
      if (distance >= gap - 0.01) continue;
      const push = (gap - distance) / 2 / distance;
      a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push; moved = true;
    }
    for (const spot of spots) { spot.x = Math.max(18, Math.min(size.width - 18, spot.x)); spot.y = Math.max(18, Math.min(size.height - 62, spot.y)); }
    if (!moved) break;
  }
  const half = LOGO / 2 + 1, taken = spots.map((spot) => [spot.x - half, spot.y - half, spot.x + half, spot.y + half]);
  [...tools.keys()].sort((a, b) => tools[b].companies - tools[a].companies).forEach((index) => {
    const { x, y } = spots[index], wide = tools[index].name.length * CHAR + 4, middle = NAME_HEIGHT / 2;
    const sides = [["below", x - wide / 2, y + half], ["above", x - wide / 2, y - half - NAME_HEIGHT], ["right", x + half, y - middle], ["left", x - half - wide, y - middle]] as const;
    for (const [side, left, top] of sides) {
      const box = [left, top, left + wide, top + NAME_HEIGHT];
      if (left < 2 || box[2] > size.width - 2 || top < 2 || taken.some((other) => other[0] < box[2] && other[2] > box[0] && other[1] < box[3] && other[3] > box[1])) continue;
      spots[index].name = side;
      taken.push(box);
      break;
    }
  });
  // Whole pixels, so the server and the browser write the same page.
  return spots.map((spot) => ({ ...spot, x: Math.round(spot.x), y: Math.round(spot.y) }));
}
