import type { Metadata } from "next";
import { Suspense } from "react";
import { preload } from "react-dom";

import { Explore } from "../../../components/explore/explore";
import { getExploreTotals } from "../../../lib/explore";

const title = "Explore YC companies by industry, city, team size and tools | YC Search";
const description =
  "Filter every Y Combinator company by batch, industry, location, team size, outcome and the tools it uses, and compare groups side by side. No account needed.";

export const metadata: Metadata = {
  title,
  description,
  // Every set of filters is one page to a search engine.
  alternates: { canonical: "/explore" },
  openGraph: { title, description, url: "/explore", type: "website", siteName: "YC Search" },
};

export default async function Page() {
  preload("/api/explore", { as: "fetch", crossOrigin: "anonymous" });
  const totals = await getExploreTotals();
  return (
    <Suspense>
      <Explore totals={totals} />
    </Suspense>
  );
}
