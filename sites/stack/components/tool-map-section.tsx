import Link from "next/link";

import { logoDomain } from "../../../lib/stack/logo-domains";
import { slotFor, SLOTS } from "../../../lib/stack/slots";
import { MAP_MIN_TOOLS, MAP_POPULAR, type ToolMap as Data } from "../../../lib/stack/tool-map";
import { STACK_CATEGORIES } from "../../../lib/stack/providers";
import { ToolMap } from "./tool-map";

const SHORT: Record<string, string> = { "voice-ai-models-infrastructure": "Voice AI" };

/** Whose choice each tool is: every tool with a picker, or one category's own. Nothing where too few tools can be placed. */
export function ToolMapSection({ map, category }: { map: Data; category?: { id: string; label: string } }) {
  // A map of logos leaves out what has none: names without a website are mostly phrases misread as tools.
  const placed = map.tools.filter((tool) => logoDomain(tool.name, tool.domain));
  const tools = category ? placed.filter((tool) => tool.category === category.id) : placed;
  if (tools.length < MAP_MIN_TOOLS || !map.dated) return null;
  const place = (id: string) => { const at = SLOTS.findIndex((slot) => slot.category === id); return at < 0 ? SLOTS.length : at; };
  const categories = category ? [] : STACK_CATEGORIES.map((item) => ({ id: item.id as string, label: slotFor(item.id)?.label ?? SHORT[item.id] ?? item.label, tools: tools.filter((tool) => tool.category === item.id).length }))
    .filter((item) => item.tools >= MAP_MIN_TOOLS).sort((a, b) => b.tools - a.tools || place(a.id) - place(b.id)).map(({ id, label }) => ({ id, label }));
  const counts = placed.map((tool) => tool.companies);
  return (
    <section className="block" id="who-picks">
      <h2>{category ? "Who picks which" : "Startup favourite or old guard?"}</h2>
      <p className="lede">Higher means more companies list the tool. Further right means those companies are younger.</p>
      <ToolMap tools={tools} usual={map.young / map.dated} range={{ least: Math.min(...counts), most: Math.max(...counts) }} youngFrom={map.youngFrom} categories={categories} />
      <p className="caveat">Counted from the {map.companies.toLocaleString("en-US")} companies that name their own tools, {map.dated.toLocaleString("en-US")} of them with a known founding year. The lines mark {MAP_POPULAR} companies and the usual {Math.round((map.young / map.dated) * 100)}% founded in {map.youngFrom} or later. Tools too close together are nudged apart. <Link href="/method#map">How this is worked out</Link></p>
    </section>
  );
}
