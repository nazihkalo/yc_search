import { NextResponse } from "next/server";

import { readCorrection, saveCorrection } from "../../../../../lib/stack/corrections";
import { allow } from "../../../rate-limit";

export async function POST(request: Request) {
  // A form on another site can post text but not JSON without asking first.
  if (!/^application\/json\b/i.test(request.headers.get("content-type") ?? "")) return NextResponse.json({ error: "Send JSON" }, { status: 415 });
  const text = await request.text();
  if (text.length > 10_000) return NextResponse.json({ error: "That is too long" }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ error: "Send JSON" }, { status: 400 }); }
  // Only a script fills in the hidden field; it is told nothing.
  if ((body as { nickname?: unknown } | null)?.nickname) return NextResponse.json({ ok: true });
  const item = readCorrection(body);
  if ("error" in item) return NextResponse.json(item, { status: 400 });
  const visitor = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (!allow(visitor)) return NextResponse.json({ error: "That is a lot of corrections at once. Try again in an hour." }, { status: 429 });
  try {
    const result = await saveCorrection(item);
    if (result === "unknown") return NextResponse.json({ error: "Unknown page" }, { status: 400 });
    if (result === "full") return NextResponse.json({ error: "Too many corrections came in today. Try again tomorrow." }, { status: 429 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("stack correction failed", error);
    return NextResponse.json({ error: "It could not be saved. Try again." }, { status: 500 });
  }
}
