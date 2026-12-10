import pg from "pg";

/** Same connection handling as src/server/db.ts: Neon's pooled URL carries options node-postgres doesn't understand. */
export function connect() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const u = new URL(raw);
  u.searchParams.delete("channel_binding");
  u.searchParams.delete("sslmode");
  return new pg.Client({ connectionString: u.toString(), ssl: u.hostname === "localhost" ? false : { rejectUnauthorized: true } });
}
