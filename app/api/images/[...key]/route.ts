import { initializeDatabase, queryOne } from "../../../../lib/db";

export const runtime = "nodejs";

/** Serves images stored by the YC extras sync (founder headshots, partner avatars, company photos). */
export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const { key } = await params;
  const imageKey = key.map((part) => decodeURIComponent(part)).join("/");
  if (!/^[a-z0-9/_.-]{1,200}$/i.test(imageKey)) {
    return new Response("Not found", { status: 404 });
  }

  await initializeDatabase();
  const row = await queryOne<{ bytes: Buffer; content_type: string; sha256: string }>(
    "SELECT bytes, content_type, sha256 FROM stored_images WHERE key = @key",
    { key: imageKey },
  );
  if (!row) {
    return new Response("Not found", { status: 404 });
  }

  const etag = `"${row.sha256}"`;
  const headers = {
    "Content-Type": row.content_type,
    "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    ETag: etag,
  };
  if (request.headers.get("if-none-match") === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(new Uint8Array(row.bytes), { status: 200, headers });
}
