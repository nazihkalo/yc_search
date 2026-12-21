import { companyDomain, normalizedName } from "../company-discovery/extract";
import { sameBusinessDomains } from "./domains";
import type { SiteCheck } from "./promote-single";

// A customer that vendors publish with its own site, held because a company of
// the same name is already indexed under another domain (or none). The name
// alone cannot say whether they are one business: notion.so and notion.com are,
// modal.com and the 2016 YC company "Modal" are not. Their sites can.

export type HeldCustomer = { domain: string; name: string; vendors: number };
export type Rival = { id: number; name: string; website: string | null; status: string | null };
export type ClashDecision =
  | { action: "alias"; companyId: number; reason: string }
  | { action: "add"; reason: string }
  | { action: "hold"; reason: string };

/** Held customers whose name an indexed company already has, with those companies. */
export function findClashes(held: HeldCustomer[], companies: Rival[]) {
  const byName = new Map<string, Rival[]>();
  for (const company of companies) {
    const key = normalizedName(company.name);
    if (key) byName.set(key, [...(byName.get(key) ?? []), company]);
  }
  return held.flatMap((customer) => {
    const rivals = byName.get(normalizedName(customer.name)) ?? [];
    return rivals.length ? [{ customer, rivals }] : [];
  });
}

const live = (check: SiteCheck | undefined) => check?.status === "live" || check?.status === "blocked";
// A record a source marks as closed. Its name is free for another business.
const closed = (status: string | null) => /^(inactive|acquired|dead|closed|defunct)$/i.test((status ?? "").trim());

/**
 * One business or two. The same business when the pair is in DOMAIN_GROUPS or
 * either site lands on the other's domain. Two businesses when the customer's
 * site is live on its own domain and every same-name company either runs its
 * own live site elsewhere or is recorded as closed with no working site.
 * Anything less certain stays held.
 */
export function decideClash(customer: HeldCustomer, customerSite: SiteCheck | undefined, rivals: Rival[], sites: Map<string, SiteCheck>): ClashDecision {
  const domainOf = (rival: Rival) => companyDomain(rival.website);
  const group = new Set(sameBusinessDomains(customer.domain));
  const same = rivals.filter((rival) => {
    const domain = domainOf(rival);
    if (!domain) return false;
    if (group.has(domain)) return true;
    const rivalSite = sites.get(domain);
    return customerSite?.finalDomain === domain || rivalSite?.finalDomain === customer.domain;
  });
  if (same.length === 1) return { action: "alias", companyId: same[0].id, reason: `same business as ${same[0].name} (${domainOf(same[0])})` };
  if (same.length > 1) return { action: "hold", reason: "lands on more than one indexed company" };
  if (!live(customerSite) || customerSite?.finalDomain !== customer.domain) return { action: "hold", reason: `customer site ${customerSite?.status ?? "unchecked"}` };
  // decathlon.com and decathlon.fr, but also bolt.eu and bolt.new: one name on two
  // suffixes is too often the same brand in another country to call it different.
  const label = (domain: string) => domain.split(".")[0];
  const twin = rivals.find((rival) => { const domain = domainOf(rival); return domain && label(domain) === label(customer.domain); });
  if (twin) return { action: "hold", reason: `same name as ${domainOf(twin)} on another suffix` };
  for (const rival of rivals) {
    const domain = domainOf(rival);
    const rivalSite = domain ? sites.get(domain) : undefined;
    const ownLiveSite = Boolean(domain) && live(rivalSite) && rivalSite?.finalDomain === domain;
    if (ownLiveSite || (closed(rival.status) && !live(rivalSite))) continue;
    return { action: "hold", reason: `${rival.name} (${domain ?? "no website"}) ${rivalSite?.status ?? (domain ? "unchecked" : "has no site and is not closed")}` };
  }
  return { action: "add", reason: `different business from ${rivals.map((rival) => domainOf(rival) ?? `${rival.name}, closed`).join(", ")}` };
}
