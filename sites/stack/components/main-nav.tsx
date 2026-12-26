"use client";

import { ArrowRightLeft, Layers, Scale, SquareCheck, Tag } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/", label: "Stacks", Icon: Layers, on: ["/shortlist", "/category"] },
  { href: "/versus", label: "Compare", Icon: Scale, on: ["/compare"] },
  { href: "/pricing", label: "Pricing", Icon: Tag, on: [] },
  { href: "/my-stack", label: "Your stack", Icon: SquareCheck, on: [] },
  { href: "/switches", label: "Switches", Icon: ArrowRightLeft, on: [] },
];
export function MainNav() {
  const path = usePathname();
  const under = (href: string) => path === href || (href !== "/" && path.startsWith(`${href}/`));
  return (
    <nav aria-label="Main">
      {LINKS.map(({ href, label, Icon, on }) => (
        <Link key={href} href={href} aria-current={path === href ? "page" : under(href) || on.some(under) ? "true" : undefined}><Icon size={17} strokeWidth={1.75} aria-hidden="true" />{label}</Link>
      ))}
    </nav>
  );
}
