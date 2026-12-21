import { categoryById } from "../../../../../lib/stack/queries";
import { getVendors } from "../../../cached";
import { OG_SIZE, shareImage } from "../../../og";
import { plural } from "../../../links";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Vendors in this category ranked by the companies that use them";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const category = categoryById((await params).id);
  if (!category) return shareImage({ title: "Category not found" });
  const vendors = await getVendors("all", category.id);
  return shareImage({
    eyebrow: "Category",
    title: category.label,
    subtitle: `${plural(vendors.length, "vendor", "vendors")}, ranked by companies with public evidence of use.`,
    bars: vendors.slice(0, 5).map((vendor) => ({ name: vendor.name, value: vendor.companies, label: plural(vendor.companies, "company", "companies") })),
  });
}
