# How the Spring Boot backend maps to this project

| Old (Spring Boot) | New (Vercel) |
|---|---|
| Controllers `/api/v1/**` | `src/app/api/v1/**/route.ts` (same paths, same JSON envelope `{data,error,code,fieldErrors}`) |
| Services / repositories (JPA) | `src/server/*.ts` with plain SQL via `pg` (`src/server/db.ts`) |
| Flyway `V1..V4` | `db/migrations/001..004` (unchanged SQL) + `005_vercel_runtime.sql` and `006_venue_location_amenities_games.sql`; applied by `scripts/migrate.mjs` |
| Spring Security + JWT | `jose` (HS256, 15 min access token), `bcryptjs` (cost 12, existing hashes still valid); refresh token = HttpOnly `pn_refresh` cookie, rotated with reuse detection |
| Redis rate limiting | Postgres table `rate_limits` (`src/server/auth/ratelimit.ts`), same per-minute limits |
| Redis JWT denylist | Table `token_denylist`; blocked users are rejected because status is checked on every request |
| Redis JSON cache | Removed (Neon is fast enough); settings use a 10 s in-memory cache |
| `@Scheduled` hold expiry (30 s) | Holds count as expired the moment `hold_expires_at` passes (availability, booking and payment code all check it); `GET /api/cron/maintenance` (daily Vercel Cron) flips stale rows and purges old tokens |
| Local `uploads/` folder | Vercel Blob (`src/server/storage.ts`), JPG/PNG/WebP detected by magic bytes, max 4 MB (Vercel body limit) |
| Spring Mail SMTP | Resend HTTPS API (`src/server/mail.ts`) |
| Razorpay gateway/webhook | `src/server/payments/*` (REST via fetch, HMAC with Node crypto, raw-body webhook, idempotent settlement) |
| Admin bootstrap on startup | `scripts/seed-admin.mjs`, run during the production build |

Not carried over: Swagger UI, Actuator (use `/api/v1/health`), the Java test-suite (unit tests for the pure logic are in `tests/`).

Server components (`/venues`, `/venues/[id]`, `/book/[id]`) read Postgres directly via `src/services/venues.server.ts`.
