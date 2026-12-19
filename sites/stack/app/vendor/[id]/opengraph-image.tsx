import { categoryById, getVendor, resolveAddress } from "../../../../../lib/stack/queries";
import { OG_SIZE, shareImage } from "../../../og";
import { idFromToken, plural } from "../../../links";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Companies with public evidence of using this vendor";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const address = await resolveAddress("vendor", (await params).id, idFromToken);
  const vendor = address ? await getVendor(address.id) : null;
  if (!vendor) return shareImage({ title: "Vendor not found" });
  const category = vendor.category ? categoryById(vendor.category) : null;
  return shareImage({
    eyebrow: category?.label,
    title: `Who uses ${vendor.name}`,
    subtitle: `${plural(vendor.companies.length, "company", "companies")} with a public source, including`,
    chips: vendor.companies.slice(0, 10).map((company) => company.name),
  });
}
