import { FacetIndex, facetIndexMetadata } from "../../../components/directory/facet-page";

export const metadata = facetIndexMetadata("batch");

export default function Page() {
  return <FacetIndex kind="batch" />;
}
