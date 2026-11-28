import { put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { ApiError } from "./http";

/** Vercel serverless functions accept request bodies up to 4.5 MB, so uploads are capped just under that. */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/** The type is detected from magic bytes (JPEG/PNG/WebP only, so no SVG/HTML); the client's name and Content-Type are never trusted. */
export function detectImage(b: Uint8Array): { ext: string; type: string } | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { ext: "png", type: "image/png" };
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { ext: "webp", type: "image/webp" };
  return null;
}

export async function storeImage(file: File | null): Promise<string> {
  if (!file || typeof file === "string" || file.size === 0) throw new ApiError("BAD_REQUEST", "Choose an image to upload");
  if (file.size > MAX_IMAGE_BYTES) throw new ApiError("PAYLOAD_TOO_LARGE", "Image must be 4 MB or smaller");
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw new ApiError("INTERNAL_ERROR", "Image storage is not configured on this server");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = detectImage(bytes);
  if (!kind) throw new ApiError("BAD_REQUEST", "Only JPG, PNG or WebP images are allowed");
  const blob = await put(`venues/${randomUUID()}.${kind.ext}`, Buffer.from(bytes), { access: "public", contentType: kind.type, addRandomSuffix: false });
  return blob.url;
}

/** Images must come from our own Blob store (or the site's bundled /images). */
export function isAllowedImageUrl(url: string): boolean {
  if (url.length > 300 || url.includes("|") || url.includes("..")) return false;
  if (url.startsWith("/") && !url.startsWith("//")) return true;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname.endsWith(".public.blob.vercel-storage.com");
  } catch { return false; }
}
