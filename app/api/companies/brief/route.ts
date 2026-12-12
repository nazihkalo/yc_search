import { NextResponse } from "next/server";

import { hydrateCompanies } from "../../../../lib/agent/retrieval";
import { requirePlan } from "../../../../lib/auth";

const MAX_IDS = 60;

/** Card-sized facts for a handful of companies, used by company links in chat answers. */
export async function GET(request: Request) {
  const { allowed } = await requirePlan("free");
  if (!allowed) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const raw = new URL(request.url).searchParams.get("ids") ?? "";
  const ids = [...new Set(raw.split(",").map(Number).filter((id) => Number.isInteger(id) && id > 0))].slice(0, MAX_IDS);
  if (ids.length === 0) return NextResponse.json({ companies: [] });

  try {
    return NextResponse.json({ companies: await hydrateCompanies(ids) });
  } catch (error) {
    console.error("[companies/brief] failed", error);
    return NextResponse.json({ error: "Could not load companies" }, { status: 500 });
  }
}
