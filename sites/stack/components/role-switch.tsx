import Link from "next/link";

import { plural } from "../links";

/** For a business that is both a customer and a tool here: flips between what it uses and who uses it. */
export function RoleSwitch({ current, companyHref, vendorHref, tools, users }: { current: "company" | "vendor"; companyHref: string; vendorHref: string; tools: number; users: number }) {
  const views = [
    { id: "company", href: companyHref, label: "What it uses", count: plural(tools, "tool") },
    { id: "vendor", href: vendorHref, label: "Who uses it", count: plural(users, "company", "companies") },
  ] as const;
  return (
    <nav className="role-switch" aria-label="Also in this index as">
      {views.map((view) => view.id === current
        ? <span key={view.id} aria-current="page"><strong>{view.label}</strong> {view.count}</span>
        : <Link key={view.id} href={view.href}><strong>{view.label}</strong> {view.count}</Link>)}
    </nav>
  );
}
