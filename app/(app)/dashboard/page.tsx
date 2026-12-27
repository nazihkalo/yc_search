import { Suspense } from "react";

import { DashboardShell } from "../../../components/dashboard/dashboard-shell";
import { SearchDashboard } from "../../../components/search-dashboard";
import { isChatConfigured } from "../../../lib/agent/model";
import { opensResults } from "../../../lib/dashboard-url";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const copilotEnabled = isChatConfigured();

  return (
    <DashboardShell copilotEnabled={copilotEnabled} resultsOpen={opensResults(await searchParams)}>
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading dashboard...</div>}>
        <SearchDashboard />
      </Suspense>
    </DashboardShell>
  );
}
