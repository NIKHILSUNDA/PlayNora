import { connect } from "./scripts/_db.mjs";

const client = connect();

try {
  await client.connect();
  await client.query("BEGIN");

  await client.query("SELECT pg_advisory_xact_lock(727274)");

  const admin = await client.query(`
    SELECT id, email, role
    FROM users
    WHERE LOWER(email) = 'team@playnora.co.in'
    FOR UPDATE
  `);

  if (admin.rowCount !== 1 || admin.rows[0].role === "USER") {
    throw new Error("Administrator verification failed. No users deleted.");
  }

  const check = await client.query(`
    SELECT u.email, COUNT(b.id)::int AS bookings
    FROM users u
    LEFT JOIN bookings b ON b.user_id = u.id
    WHERE LOWER(u.email) <> 'team@playnora.co.in'
    GROUP BY u.id, u.email
    HAVING COUNT(b.id) > 0
  `);

  if (check.rowCount > 0) {
    console.table(check.rows);
    throw new Error("Some users have bookings. No users deleted.");
  }

  const deleted = await client.query(`
    DELETE FROM users
    WHERE LOWER(email) <> 'team@playnora.co.in'
    RETURNING email, role
  `);

  const remaining = await client.query(`
    SELECT email, role FROM users
  `);

  await client.query("COMMIT");

  console.log("\n===== PERMANENTLY DELETED USERS =====");
  console.table(deleted.rows);

  console.log("\n===== REMAINING USERS =====");
  console.table(remaining.rows);

  console.log(`\nSUCCESS: ${deleted.rowCount} users permanently deleted.`);
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  console.error("\nDELETION CANCELLED:", error.message);
  process.exitCode = 1;
} finally {
  await client.end();
}
