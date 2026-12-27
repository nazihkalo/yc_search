import { NextResponse } from "next/server";

import { requirePlan } from "../../../../lib/auth";
import { query } from "../../../../lib/db";

const LIMIT = 6;

/**
 * Companies whose name matches what is being typed. Runs on every pause in typing, so it
 * reads names only; `/api/search` would embed each partial word.
 */
export async function GET(request: Request) {
  const { allowed } = await requirePlan("free");
  if (!allowed) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const text = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (text.length < 2) return NextResponse.json({ companies: [] });
  const pattern = text.replace(/[\\%_]/g, "\\$&");

  try {
    const rows = await query<{ id: number; name: string; one_liner: string | null; batch: string | null; logo: string | null }>(
      `SELECT id, name, one_liner, batch, small_logo_thumb_url AS logo
         FROM companies
        WHERE name ILIKE @contains
        ORDER BY (LOWER(name) = LOWER(@exact)) DESC, (name ILIKE @prefix) DESC,
                 (source_kind = 'yc') DESC, team_size DESC NULLS LAST, name
        LIMIT ${LIMIT}`,
      { contains: `%${pattern}%`, prefix: `${pattern}%`, exact: text },
    );
    return NextResponse.json({
      companies: rows.map((row) => ({ id: row.id, name: row.name, oneLiner: row.one_liner, batch: row.batch, logoUrl: row.logo })),
    });
  } catch (error) {
    console.error("[companies/suggest] failed", error);
    return NextResponse.json({ error: "Could not search companies" }, { status: 500 });
  }
}
