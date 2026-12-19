import { FacetIndex, facetIndexMetadata } from "../../../components/directory/facet-page";

export const metadata = facetIndexMetadata("tag");

export default function Page() {
  return <FacetIndex kind="tag" />;
}
