import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pool } from "../lib/db";

async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize migration runs, releasing the lock on commit or rollback.
    await client.query("SELECT pg_advisory_xact_lock(501, 1)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const directory = resolve(process.cwd(), "db/migrations");
    const files = (await readdir(directory))
      .filter((file) => /^\d+_.+\.sql$/.test(file))
      .sort();
    const { rows } = await client.query<{ name: string }>(
      "SELECT name FROM schema_migrations",
    );
    const applied = new Set(rows.map((row) => row.name));
    for (const file of files) {
      if (applied.has(file)) continue;
      await client.query(await readFile(resolve(directory, file), "utf8"));
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
    }
    await client.query("COMMIT");
    console.log("Database migrations are up to date.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

migrate()
  .catch(() => {
    console.error("Database migration failed. Check database availability and migration SQL.");
    process.exitCode = 1;
  })
  .finally(() => pool.end());
