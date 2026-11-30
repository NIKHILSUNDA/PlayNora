import { connect } from "./scripts/_db.mjs";

const client = connect();

try {
  await client.connect();

  const result = await client.query(`
    SELECT
      conrelid::regclass::text AS referencing_table,
      conname AS constraint_name,
      pg_get_constraintdef(oid) AS definition
    FROM pg_constraint
    WHERE contype = 'f'
      AND confrelid = 'users'::regclass
    ORDER BY conrelid::regclass::text
  `);

  console.table(result.rows);
} finally {
  await client.end();
}
