# PlayNora (Next.js 14 on Vercel)

One Next.js project: the website **and** the API (`src/app/api/v1/**`) run on Vercel. Data lives in Neon Postgres, images in
Vercel Blob. There is no separate backend server, no VPS and no Redis.

See **docs/DEPLOY.md** to go live, and **docs/ARCHITECTURE.md** for how the old Spring Boot backend maps to this code.

## Local development
```
cp .env.example .env.local    # fill in the values
npm install
npm run db:migrate            # creates tables in the database named by DATABASE_URL
npm run db:seed-admin         # creates the admin from ADMIN_EMAIL / ADMIN_PASSWORD
npm run dev                   # http://localhost:3000
npm test                      # unit tests (no database needed)
npm run typecheck
```
Optional demo data (venues + games): `npm run db:seed-demo`. Production starts empty.
