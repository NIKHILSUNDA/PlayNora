// Creates the first admin account from ADMIN_EMAIL / ADMIN_PASSWORD (only if it does not exist yet).
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { connect } from "./_db.mjs";

export async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL ?? "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD ?? "";
  if (!email || !password) { console.log("ADMIN_EMAIL / ADMIN_PASSWORD not set: admin bootstrap skipped."); return; }
  if (password.length < 12) { console.error("ADMIN_PASSWORD must be at least 12 characters; admin bootstrap skipped."); return; }
  const client = connect();
  await client.connect();
  try {
    const existing = await client.query("select role from users where email = $1", [email]);
    if (existing.rowCount > 0) {
      console.log(existing.rows[0].role === "ADMIN" ? `Admin ${email} already exists.` : `WARNING: ${email} exists but is not an admin; left unchanged.`);
      return;
    }
    const hash = await bcrypt.hash(password, 12);
    await client.query("insert into users (id, email, password_hash, full_name, role) values ($1, $2, $3, 'Administrator', 'ADMIN')", [randomUUID(), email, hash]);
    console.log(`Bootstrap admin account created for ${email}`);
  } finally {
    await client.end();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  seedAdmin().catch((e) => { console.error(e.message); process.exit(1); });
}
