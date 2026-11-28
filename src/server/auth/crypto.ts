import { createHash, randomBytes, createHmac, timingSafeEqual } from "node:crypto";

export const sha256Hex = (raw: string) => createHash("sha256").update(raw, "utf8").digest("hex");
export const opaqueToken = () => randomBytes(32).toString("base64url");
export const hmacHex = (secret: string, payload: string | Buffer) => createHmac("sha256", secret).update(payload).digest("hex");

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}
