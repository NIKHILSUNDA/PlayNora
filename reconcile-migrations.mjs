import { connect } from "./scripts/_db.mjs";

const client = connect();

const expected = {
  "1": "init schema",
  "2": "admin support",
  "3": "padel sport pricing account recovery",
  "4": "game sessions and venue geo"
};

const files = [
  "001_init_schema.sql",
  "002_admin_support.sql",
  "003_padel_pricing_account_recovery.sql",
  "004_game_sessions_and_venue_geo.sql"
];

try {
  await client.connect();
  await client.query("BEGIN");

  await client.query("SELECT pg_advisory_xact_lock(727274)");

  const flyway = await client.query(`
    SELECT version, description, success
    FROM flyway_schema_history
    WHERE version IN ('1', '2', '3', '4')
  `);

  for (const [version, description] of Object.entries(expected)) {
    const row = flyway.rows.find(r => r.version === version);

    if (!row || !row.success || row.description !== description) {
      throw new Error(`Flyway verification failed for V${version}`);
    }
  }

  const current = await client.query(`
    SELECT name FROM schema_migrations
    ORDER BY name
  `);

  const existing = current.rows.map(r => r.name);

  for (const name of ["005_vercel_runtime.sql",
                      "006_venue_location_amenities_games.sql"]) {
    if (!existing.includes(name)) {
      throw new Error(`Expected migration missing: ${name}`);
    }
  }

  for (const name of files) {
    await client.query(`
      INSERT INTO schema_migrations (name)
      VALUES ($1)
      ON CONFLICT (name) DO NOTHING
    `, [name]);
  }

  const final = await client.query(`
    SELECT name, applied_at
    FROM schema_migrations
    ORDER BY name
  `);

  console.log("\n===== RECONCILED MIGRATION HISTORY =====");
  console.table(final.rows);

  await client.query("COMMIT");
  console.log("\nSUCCESS: Migration history reconciled.");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("\nFAILED:", error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
