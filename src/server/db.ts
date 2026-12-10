import { Pool, PoolClient, QueryResultRow, types } from "pg";

// Return DATE as "YYYY-MM-DD" (not a JS Date), BIGINT/NUMERIC as numbers, matching the old API's JSON.
types.setTypeParser(1082, (v: string) => v);
types.setTypeParser(20, (v: string) => Number(v));
types.setTypeParser(1700, (v: string) => Number(v));

export type Db = Pool | PoolClient;

declare global {
  // eslint-disable-next-line no-var
  var __playnoraPool: Pool | undefined;
}

/** Neon's pooled URL carries options node-postgres doesn't understand; strip them and force TLS. */
function connectionConfig() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL is not set");
  const u = new URL(raw);
  u.searchParams.delete("channel_binding");
  u.searchParams.delete("sslmode");
  return { connectionString: u.toString(), ssl: u.hostname === "localhost" ? false : { rejectUnauthorized: true } };
}

export function pool(): Pool {
  if (!global.__playnoraPool) {
    // Serverless: keep the pool tiny per instance; Neon's pooler (pgbouncer) multiplexes the rest.
    global.__playnoraPool = new Pool({ ...connectionConfig(), max: 3, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 8_000 });
    global.__playnoraPool.on("error", (e) => console.error("pg pool error", e.message));
  }
  return global.__playnoraPool;
}

export async function rows<T extends QueryResultRow = any>(text: string, params: unknown[] = [], db: Db = pool()): Promise<T[]> {
  return (await db.query<T>(text, params as any[])).rows;
}

export async function one<T extends QueryResultRow = any>(text: string, params: unknown[] = [], db: Db = pool()): Promise<T | null> {
  return (await rows<T>(text, params, db))[0] ?? null;
}

export async function exec(text: string, params: unknown[] = [], db: Db = pool()): Promise<number> {
  return (await db.query(text, params as any[])).rowCount ?? 0;
}

/** Runs fn in a transaction (BEGIN/COMMIT, ROLLBACK on error). */
export async function tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    const out = await fn(c);
    await c.query("COMMIT");
    return out;
  } catch (e) {
    try { await c.query("ROLLBACK"); } catch { /* connection already broken */ }
    throw e;
  } finally {
    c.release();
  }
}

/** True when a Postgres error violated the named constraint or unique index. */
export function violates(e: unknown, constraint: string): boolean {
  const err = e as { code?: string; constraint?: string; message?: string };
  return err?.code === "23505" && (err.constraint === constraint || (err.message ?? "").includes(constraint));
}
export const isUniqueViolation = (e: unknown) => (e as { code?: string })?.code === "23505";
