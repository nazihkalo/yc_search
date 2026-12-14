import { createHash } from "node:crypto";

import sharp from "sharp";

import { execute, queryOne } from "./db";

export const STORED_IMAGE_ROUTE = "/api/images";

export type ImageVariant = "avatar" | "photo";

const VARIANTS: Record<ImageVariant, { maxWidth: number; maxHeight: number; quality: number }> = {
  avatar: { maxWidth: 320, maxHeight: 320, quality: 80 },
  photo: { maxWidth: 1400, maxHeight: 1400, quality: 78 },
};

const MAX_DOWNLOAD_BYTES = 15 * 1024 * 1024;

/** Public path the app serves a stored image from. Keys are path-like, e.g. "yc/founder/123". */
export function storedImageUrl(key: string | null | undefined): string | null {
  if (!key) return null;
  return `${STORED_IMAGE_ROUTE}/${key.split("/").map(encodeURIComponent).join("/")}`;
}

/**
 * Stable identity of a remote image: its URL without the query string. YC serves images
 * through pre-signed S3 URLs whose signature changes on every page load, but the path
 * (e.g. /avatars/<hash>.jpg) only changes when the picture does.
 */
export function imageSourcePath(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return `${parsed.host}${parsed.pathname}`;
  } catch {
    return null;
  }
}

/** Optimize image bytes into WebP sized for the variant. */
export async function transcodeImage(input: Buffer, variant: ImageVariant) {
  const { maxWidth, maxHeight, quality } = VARIANTS[variant];
  const { data, info } = await sharp(input, { failOn: "none" })
    .rotate()
    .resize({ width: maxWidth, height: maxHeight, fit: "inside", withoutEnlargement: true })
    .webp({ quality })
    .toBuffer({ resolveWithObject: true });
  return { bytes: data, width: info.width, height: info.height, contentType: "image/webp" };
}

async function download(url: string, timeoutMs: number) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal, cache: "no-store" });
    if (!response.ok) throw new Error(`Image download failed (${response.status})`);
    const length = Number(response.headers.get("content-length") ?? 0);
    if (length > MAX_DOWNLOAD_BYTES) throw new Error(`Image too large (${length} bytes)`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.byteLength > MAX_DOWNLOAD_BYTES) throw new Error(`Image too large (${buffer.byteLength} bytes)`);
    return buffer;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Download a remote image, optimize it and store it under `key`. Skips the download when
 * the stored copy already came from the same source path. Returns the key, or null when
 * there is no URL.
 */
export async function storeRemoteImage(params: {
  key: string;
  url: string | null | undefined;
  source: string;
  variant: ImageVariant;
  timeoutMs?: number;
}): Promise<{ key: string; sourcePath: string; downloaded: boolean } | null> {
  const sourcePath = imageSourcePath(params.url);
  if (!params.url || !sourcePath) return null;

  const existing = await queryOne<{ source_path: string | null }>(
    "SELECT source_path FROM stored_images WHERE key = @key",
    { key: params.key },
  );
  if (existing?.source_path === sourcePath) {
    return { key: params.key, sourcePath, downloaded: false };
  }

  const raw = await download(params.url, params.timeoutMs ?? 20_000);
  const image = await transcodeImage(raw, params.variant);
  await execute(
    `
      INSERT INTO stored_images (key, source, source_path, content_type, width, height, byte_size, sha256, bytes, fetched_at, updated_at)
      VALUES (@key, @source, @source_path, @content_type, @width, @height, @byte_size, @sha256, @bytes, NOW(), NOW())
      ON CONFLICT (key) DO UPDATE SET
        source = EXCLUDED.source,
        source_path = EXCLUDED.source_path,
        content_type = EXCLUDED.content_type,
        width = EXCLUDED.width,
        height = EXCLUDED.height,
        byte_size = EXCLUDED.byte_size,
        sha256 = EXCLUDED.sha256,
        bytes = EXCLUDED.bytes,
        updated_at = NOW()
    `,
    {
      key: params.key,
      source: params.source,
      source_path: sourcePath,
      content_type: image.contentType,
      width: image.width,
      height: image.height,
      byte_size: image.bytes.byteLength,
      sha256: createHash("sha256").update(image.bytes).digest("hex"),
      bytes: image.bytes,
    },
  );
  return { key: params.key, sourcePath, downloaded: true };
}
