// The address of a company search or a shortlist, and its CSV file. Kept free of the database so it can be tested.

/** Which companies to count: what they do, a list they are on, and when they were founded. Empty means any. */
export type Group = { sector: string; list: string; from: number | null; to: number | null };
export type Params = Record<string, string | string[] | undefined>;

export const MAX_TOOLS = 6;
export const FIND_PAGE = 50;
export const EXPORT_ROWS = 2000;

export const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";
export const many = (value: string | string[] | undefined, max = MAX_TOOLS) => [...new Set([value ?? []].flat().map((item) => item.trim()).filter((item) => item && item.length <= 120))].slice(0, max);

function year(value: string) {
  return /^(19|20)\d{2}$/.test(value.trim()) ? Number(value) : null;
}
/** `valid` keeps only sectors and lists the site knows. */
export function readGroup(params: Params, valid: { sector: (id: string) => boolean; list: (id: string) => boolean }): Group {
  const sector = one(params.sector), list = one(params.list);
  let [from, to] = [year(one(params.from)), year(one(params.to))];
  if (from !== null && to !== null && from > to) [from, to] = [to, from];
  return { sector: valid.sector(sector) ? sector : "", list: valid.list(list) ? list : "", from, to };
}

export function groupParams(group: Group) {
  const params = new URLSearchParams();
  if (group.sector) params.set("sector", group.sector);
  if (group.list) params.set("list", group.list);
  if (group.from !== null) params.set("from", String(group.from));
  if (group.to !== null) params.set("to", String(group.to));
  return params;
}
export const isAnyone = (group: Group) => !group.sector && !group.list && group.from === null && group.to === null;

/** "founded since 2022", "founded 2015 to 2020", or null when any year will do. */
export function yearsLabel({ from, to }: Pick<Group, "from" | "to">) {
  if (from !== null && to !== null) return from === to ? `founded in ${from}` : `founded ${from} to ${to}`;
  return from !== null ? `founded since ${from}` : to !== null ? `founded up to ${to}` : null;
}

/** Quoted where needed. A cell that a spreadsheet would run as a formula is stored as text. */
export function csvCell(value: string | number | null) {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const text = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
/** With a byte order mark, so Excel reads accents correctly. */
export const csvFile = (rows: (string | number | null)[][]) => `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
