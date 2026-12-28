import { AppShell } from "../../components/shell/app-shell";

// These pages read live data, and the image is built without a database: never prerender them.
export const dynamic = "force-dynamic";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
