import { getCompany, resolveAddress } from "../../../../../lib/stack/queries";
import { OG_SIZE, shareImage } from "../../../og";
import { idFromToken, plural } from "../../../links";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "The tools this company uses, each with a public source";
export const dynamic = "force-dynamic";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const address = await resolveAddress("company", (await params).id, idFromToken);
  const company = address ? await getCompany(address.id) : null;
  if (!company) return shareImage({ title: "Company not found" });
  return shareImage({
    eyebrow: "Tech stack",
    title: `What ${company.name} uses`,
    subtitle: `${plural(company.stack.length, "tool", "tools")} with a public source, including`,
    chips: company.stack.slice(0, 10).map((tool) => tool.name),
  });
}
