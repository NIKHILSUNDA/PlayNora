import { exec, one } from "../db";
import { ApiError, clientIp } from "../http";
import { RATE_LIMITS } from "../env";

const WINDOW_SECONDS = 60;
export type Bucket = keyof typeof RATE_LIMITS;

/**
 * Fixed-window, per-IP limiter stored in Postgres (replaces Redis). Fails open if the database is unavailable,
 * like the original: availability over strictness (bcrypt cost still bounds login throughput).
 */
export async function rateLimit(req: Request, bucket: Bucket): Promise<void> {
  const limit = RATE_LIMITS[bucket];
  const nowSec = Math.floor(Date.now() / 1000);
  const window = Math.floor(nowSec / WINDOW_SECONDS);
  try {
    const row = await one<{ hits: number }>(
      `insert into rate_limits (bucket, subject, window_start, hits) values ($1, $2, $3, 1)
       on conflict (bucket, subject, window_start) do update set hits = rate_limits.hits + 1
       returning hits`, [bucket, clientIp(req), window]);
    if (Math.random() < 0.02) void exec("delete from rate_limits where window_start < $1", [window - 5]).catch(() => undefined);
    if (row && row.hits > limit) {
      const retry = WINDOW_SECONDS - (nowSec % WINDOW_SECONDS);
      throw new ApiError("RATE_LIMITED", "Too many requests. Please slow down.", undefined, { "Retry-After": String(retry) });
    }
  } catch (e) {
    if (e instanceof ApiError) throw e;
    console.warn("Rate limiter unavailable, failing open:", (e as Error).message);
  }
}
