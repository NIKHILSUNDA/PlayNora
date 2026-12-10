// Applies db/migrations/*.sql in order, once each. Safe to run on every deploy.
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { connect } from "./_db.mjs";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "db", "migrations");

export async function migrate(folder = dir, prefix = "") {
  const client = connect();
  await client.connect();
  try {
    await client.query("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
    const files = readdirSync(folder).filter((f) => f.endsWith(".sql")).sort();
    let applied = 0;
    for (const f of files) {
      const name = prefix + f;
      await client.query("begin");
      try {
        await client.query("select pg_advisory_xact_lock(727274)"); // concurrent deploys wait for each other
        const done = await client.query("select 1 from schema_migrations where name = $1", [name]);
        if (done.rowCount === 0) {
          await client.query(readFileSync(join(folder, f), "utf8"));
          await client.query("insert into schema_migrations (name) values ($1)", [name]);
          applied++;
          console.log(`  applied ${name}`);
        }
        await client.query("commit");
      } catch (e) {
        await client.query("rollback");
        throw new Error(`Migration ${name} failed: ${e.message}`);
      }
    }
    console.log(applied ? `Database migrated (${applied} new).` : "Database already up to date.");
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  migrate().catch((e) => { console.error(e.message); process.exit(1); });
}
