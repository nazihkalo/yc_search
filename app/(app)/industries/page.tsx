import { FacetIndex, facetIndexMetadata } from "../../../components/directory/facet-page";

export const metadata = facetIndexMetadata("industry");

export default function Page() {
  return <FacetIndex kind="industry" />;
}
