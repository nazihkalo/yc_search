import type { Metadata } from "next";

import { FacetPage, facetMetadata } from "../../../../components/directory/facet-page";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return facetMetadata("batch", (await params).slug);
}

export default async function Page({ params }: Props) {
  return <FacetPage kind="batch" slug={(await params).slug} />;
}
