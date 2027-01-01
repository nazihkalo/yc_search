import { Box, Building2, CloudLightning, Code, HeartPulse, Landmark, Layers, Rocket, ShieldCheck, ShoppingBag, Sparkles, Sprout, Trophy, type LucideIcon } from "lucide-react";

import { CATEGORY_ICONS } from "../../../components/category-icon";

const PEERS: Record<string, LucideIcon> = {
  everyone: Layers, ai: Sparkles, young: Sprout, devtools: Code, fintech: Landmark, healthcare: HeartPulse, commerce: ShoppingBag, security: ShieldCheck, yc: Rocket, ai50: Trophy, cloud100: CloudLightning,
};
/** Decorative: the job's name always sits beside it. */
export function JobIcon({ category, size = 18 }: { category: string | null; size?: number }) {
  const Icon = CATEGORY_ICONS[category ?? ""] ?? Box;
  return <Icon className="icon" size={size} strokeWidth={1.75} aria-hidden="true" />;
}
export function PeerIcon({ id, size = 16 }: { id: string; size?: number }) {
  const Icon = PEERS[id] ?? Building2;
  return <Icon className="icon" size={size} strokeWidth={1.75} aria-hidden="true" />;
}
