import type { Rate } from "./normalize";

// Which model or machine a price is for. Pages name the same one in many ways
// ("gpt-6.3-astra Short", "GPT-6.3 Astra"), so names are put under a maker and one
// spelling. That lets a visitor pick from a list and compare one model across tools.

/** One model or machine: the group it is picked under, and itself within that group. A machine is its own group. */
export type Tag = { group: string; groupLabel: string; key: string | null; label: string };
type Named = Pick<Rate, "item" | "label">;

const MAKERS: [id: string, label: string, name: RegExp][] = [
  ["claude", "Claude", /\b(claude|opus|sonnet|haiku|fable)\b/], ["gpt-oss", "GPT-OSS", /\bgpt.?oss\b/], ["gpt", "GPT", /\bgpt\b/], ["gemini", "Gemini", /\bgemini\b/], ["gemma", "Gemma", /\bgemma\b/],
  ["grok", "Grok", /\bgrok\b/], ["deepseek", "DeepSeek", /\bdeepseek\b/], ["glm", "GLM", /\bglm\b/], ["kimi", "Kimi", /\bkimi\b/], ["qwen", "Qwen", /\bqwen/], ["llama", "Llama", /\bllama\b/],
  ["mistral", "Mistral", /\b(mistral|ministral|magistral|codestral|devstral|pixtral|voxtral)\b/], ["minimax", "MiniMax", /\bminimax\b/], ["cohere", "Cohere", /\b(command|aya)\b/], ["muse", "Muse", /\bmuse\b/], ["nemotron", "Nemotron", /\bnemotron\b/], ["inkling", "Inkling", /\binkling\b/],
];
/** Where a maker stands when as many tools sell one as another: the best known first. */
export const makerRank = (id: string) => MAKERS.findIndex(([maker]) => maker === id);
const MACHINE = /\b(gb300|gb200|gh200|b300|b200|h200|h100|a100|l40s|l40|a40|a10g|a10|v100|l4|t4|mi\d{3}x|rtx pro \d{4}|pro 6000|rtx a\d{4}|a[456]000|rtx \d{4}|[345]090|6000 ada)\b/g;
const MACHINE_NAMES: Record<string, string> = { "pro 6000": "rtx pro 6000", "6000 ada": "rtx 6000", a6000: "rtx a6000", a5000: "rtx a5000", a4000: "rtx a4000", "5090": "rtx 5090", "4090": "rtx 4090", "3090": "rtx 3090" };

/** The name without what is about the price and not the model: context length, speed tier, region, release date. */
function modelName(text: string) {
  return text.replace(/^[\w.-]+\//, "").replace(/\s*[·,<>≤≥].*$/, "").replace(/\s*\((?!\d+B\))[^)]*\)/gi, "").replace(/[\s-]\d+B[\s-]A\d+B$/i, "").replace(/\s(short|long)( context)?$/i, "")
    .replace(/[\s-](EU|US|NVFP4)$/i, "").replace(/[\s-](0[1-9]|1[0-2])[0-3]\d(?=$|\s)/, "").replace(/^(nvidia|anthropic|openai|google|claude)[\s-]+/i, "").replace(/^(qwen)(\d)/i, "$1 $2").replace(/-/g, " ").replace(/\s+/g, " ").trim();
}
/** "gpt 6.2 sol" as people write it. A name with capitals of its own is left alone. */
const titled = (name: string) => (name === name.toLowerCase() ? name.replace(/\b(gpt|glm|oss)\b/g, (word) => word.toUpperCase()).replace(/(^|\s)[a-z]/g, (letter) => letter.toUpperCase()) : name);
const keyOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9.+]+/g, "-").replace(/^-|-$/g, "");

const seen = new Map<string, Tag[]>();
/** A price can be for several machines at once ("L4, A5000, 3090"), so there can be more than one. */
export function tagsOf(rate: Named, machine: boolean): Tag[] {
  const text = rate.item ?? (machine ? rate.label : "");
  if (!text) return [];
  const cached = `${machine}${text}`, known = seen.get(cached);
  if (known) return known;
  const lower = text.toLowerCase().replace(/[-_]/g, " ");
  let tags: Tag[];
  if (machine) {
    tags = [...new Set([...lower.matchAll(MACHINE)].map(([name]) => MACHINE_NAMES[name] ?? name))].map((name) => ({ group: keyOf(name), groupLabel: name.toUpperCase(), key: null, label: name.toUpperCase() }));
  } else {
    const [id, label] = MAKERS.find(([, , name]) => name.test(lower)) ?? ["other", "Others"], name = modelName(text);
    tags = name ? [{ group: id, groupLabel: label, key: keyOf(name), label: titled(name) }] : [];
  }
  seen.set(cached, tags);
  return tags;
}

/** "claude" is any of that maker's models, "claude/opus-5.6" is one. */
export function itemMatches(rate: Named & { metric: string }, wanted: string) {
  const [group, key] = wanted.split("/");
  return tagsOf(rate, rate.metric === "gpu_hours").some((tag) => tag.group === group && (!key || tag.key === key));
}
