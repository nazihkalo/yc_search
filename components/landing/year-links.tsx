"use client";

import { useRouter } from "next/navigation";

import { exploreHref } from "../../lib/explore-data";
import type { Overview } from "../../lib/overview";
import { YearChart } from "../dashboard/explore-panel";

/** The landing page's year chart. A year opens its companies on the Explore page. */
export function YearLinks({ years, batches }: Pick<Overview, "years" | "batches">) {
  const router = useRouter();
  return <YearChart years={years} batches={batches} height={200} onSelectYear={(year) => router.push(exploreHref({ year }))} />;
}
