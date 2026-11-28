// OPTIONAL: loads demo venues and games (db/seed/*.sql). Not run automatically; production starts empty.
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "./migrate.mjs";

await migrate(join(dirname(fileURLToPath(import.meta.url)), "..", "db", "seed"), "seed:").catch((e) => { console.error(e.message); process.exit(1); });
