import { Building2, CalendarDays, ChartColumn, Layers, MessageSquareText, Tag, type LucideIcon } from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon };

export const ASK_ITEM: NavItem = { href: "/dashboard", label: "Ask", icon: MessageSquareText };

export const BROWSE_ITEMS: NavItem[] = [
  { href: "/explore", label: "Explore", icon: ChartColumn },
  { href: "/batches", label: "Batches", icon: CalendarDays },
  { href: "/industries", label: "Industries", icon: Building2 },
  { href: "/tags", label: "Tags", icon: Tag },
  { href: "/stack", label: "Tech stack", icon: Layers },
];

/** The current chat and filters stay put when a link points back at the dashboard. */
export function dashboardHref(pathname: string, search: string, threadId: string | null) {
  const params = new URLSearchParams(pathname === "/dashboard" ? search : "");
  if (threadId) params.set("thread", threadId);
  else params.delete("thread");
  const text = params.toString();
  return text ? `/dashboard?${text}` : "/dashboard";
}
