// Runs at the start of `npm run build` on Vercel: migrates the database and creates the admin, so a deploy is all it takes.
// Only for Production builds (or RUN_MIGRATIONS=1), so preview branches never touch the live database by accident.
import { migrate } from "./migrate.mjs";
import { seedAdmin } from "./seed-admin.mjs";

const isProd = process.env.VERCEL_ENV === "production";
if (!isProd && process.env.RUN_MIGRATIONS !== "1") {
  console.log(`predeploy: skipped (VERCEL_ENV=${process.env.VERCEL_ENV ?? "local"}). Run "npm run db:migrate" to migrate manually.`);
} else {
  console.log("predeploy: migrating database...");
  try {
    await migrate();
    await seedAdmin();
  } catch (e) {
    console.error("predeploy failed:", e.message);
    process.exit(1);
  }
}
