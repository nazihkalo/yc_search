import { Suspense } from "react";

import { DashboardShell } from "../../../components/dashboard/dashboard-shell";
import { SearchDashboard } from "../../../components/search-dashboard";
import { isChatConfigured } from "../../../lib/agent/model";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function DashboardPage() {
  const copilotEnabled = isChatConfigured();

  return (
    <DashboardShell copilotEnabled={copilotEnabled}>
      <Suspense fallback={<div className="p-6 text-sm text-muted-foreground">Loading dashboard...</div>}>
        <SearchDashboard />
      </Suspense>
    </DashboardShell>
  );
}
