import { generationYears } from "./explore";
import { groupParams, isAnyone, type Group } from "./finder";

// The groups of companies people compare themselves with, one tap each. Any other sector or list is still an address away.

export type Peers = { id: string; label: string; /** How a sentence names them: "What AI companies run". */ who: string; group: Group };
const group = (part: Partial<Group>): Group => ({ sector: "", list: "", from: null, to: null, ...part });
export const ANYONE = group({});
const youngFrom = generationYears(new Date()).youngFrom;

export const PEERS: Peers[] = [
  { id: "everyone", label: "Everyone", who: "most companies", group: ANYONE },
  { id: "ai", label: "AI", who: "AI companies", group: group({ sector: "sector:ai" }) },
  { id: "young", label: "New startups", who: `companies founded since ${youngFrom}`, group: group({ from: youngFrom }) },
  { id: "devtools", label: "Dev tools", who: "developer tool companies", group: group({ sector: "sector:devtools" }) },
  { id: "fintech", label: "Fintech", who: "fintech companies", group: group({ sector: "sector:fintech" }) },
  { id: "healthcare", label: "Healthcare", who: "healthcare companies", group: group({ sector: "sector:healthcare" }) },
  { id: "commerce", label: "E-commerce", who: "e-commerce companies", group: group({ sector: "sector:commerce" }) },
  { id: "security", label: "Security", who: "security companies", group: group({ sector: "sector:security" }) },
  { id: "yc", label: "Y Combinator", who: "Y Combinator companies", group: group({ list: "yc" }) },
  { id: "ai50", label: "AI 50", who: "the Forbes AI 50", group: group({ list: "forbes_ai50" }) },
  { id: "cloud100", label: "Cloud 100", who: "the Cloud 100", group: group({ list: "forbes_cloud100" }) },
];
const same = (a: Group, b: Group) => a.sector === b.sector && a.list === b.list && a.from === b.from && a.to === b.to;
export const peersById = (id: string) => PEERS.find((peers) => peers.id === id) ?? null;
export const peersOf = (value: Group) => PEERS.find((peers) => same(peers.group, value)) ?? null;
/** The short address of a known group, or its parts. Everyone needs none. */
export function peerParams(value: Group) {
  const known = peersOf(value);
  return isAnyone(value) ? new URLSearchParams() : known ? new URLSearchParams({ peers: known.id }) : groupParams(value);
}
