import { connect } from "./scripts/_db.mjs";

const client = connect();

try {
  await client.connect();

  const result = await client.query(`
    SELECT
      u.email,
      u.role,
      COUNT(DISTINCT b.id)::int AS bookings
    FROM users u
    LEFT JOIN bookings b ON b.user_id = u.id
    WHERE LOWER(u.email) <> 'team@playnora.co.in'
    GROUP BY u.id, u.email, u.role
    ORDER BY u.email
  `);

  console.log("Users scheduled for deletion:");
  console.table(result.rows);
  console.log("Total:", result.rowCount);
} finally {
  await client.end();
}
