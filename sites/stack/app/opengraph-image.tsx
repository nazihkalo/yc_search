import { getVendors } from "../../../lib/stack/queries";
import { BRAND } from "../brand";
import { OG_SIZE, shareImage } from "../og";
import { plural } from "../links";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = `${BRAND.name}: ${BRAND.tagline}`;
export const dynamic = "force-dynamic";

export default async function Image() {
  const vendors = (await getVendors("all")).slice(0, 5);
  return shareImage({
    title: "The tools leading companies run on",
    subtitle: "Every entry links to its public source.",
    bars: vendors.map((vendor) => ({ name: vendor.name, value: vendor.companies, label: plural(vendor.companies, "company", "companies") })),
  });
}
