import { SignJWT, jwtVerify } from "jose";
import { randomUUID } from "node:crypto";
import { ACCESS_TOKEN_TTL_SECONDS, jwtSecret } from "../env";

const ISSUER = "playnora";
export type Role = "USER" | "ADMIN";
export interface IssuedToken { token: string; jti: string; expiresAt: Date }
export interface ParsedToken { userId: string; role: Role; jti: string; expiresAt: Date }

export async function issueAccessToken(userId: string, role: Role): Promise<IssuedToken> {
  const jti = randomUUID();
  const now = Math.floor(Date.now() / 1000);
  const exp = now + ACCESS_TOKEN_TTL_SECONDS;
  const token = await new SignJWT({ role })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(ISSUER).setSubject(userId).setJti(jti).setIssuedAt(now).setExpirationTime(exp)
    .sign(jwtSecret());
  return { token, jti, expiresAt: new Date(exp * 1000) };
}

/** Throws if the token is malformed, tampered with, expired or from another issuer. */
export async function parseAccessToken(token: string): Promise<ParsedToken> {
  const { payload } = await jwtVerify(token, jwtSecret(), { issuer: ISSUER, algorithms: ["HS256"] });
  const role = payload.role;
  if (!payload.sub || !payload.jti || !payload.exp || (role !== "USER" && role !== "ADMIN")) throw new Error("Invalid token claims");
  return { userId: payload.sub, role, jti: payload.jti, expiresAt: new Date(payload.exp * 1000) };
}
