import { notFound } from "next/navigation";

import { queryOne } from "../../../../lib/db";

// loading.tsx streams this route's skeleton before the page runs, which fixes the
// status at 200. A layout renders outside that boundary, so a cheap existence check
// here lets a missing company answer 404 while real ones still stream.
export default async function CompanyLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ id: string }>;
}) {
  const companyId = Number((await params).id);
  if (!Number.isSafeInteger(companyId)) notFound();
  const exists = await queryOne<{ found: number }>(`SELECT 1 AS found FROM companies WHERE id = @id`, { id: companyId });
  if (!exists) notFound();
  return children;
}
