import { readdir, readFile } from "node:fs/promises";
import type { Pool } from "pg";

const migrationsDirectory = new URL("../../migrations/", import.meta.url);
const migrationName = /^\d+_[a-z0-9_]+\.sql$/;

/** Apply every migration not yet recorded, in filename order, under an advisory lock. */
export async function migrate(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(727001, 1)");
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )
    `);

    const files = (await readdir(migrationsDirectory))
      .filter((file) => migrationName.test(file))
      .sort();
    const applied = new Set(
      (await client.query<{ version: string }>("SELECT version FROM schema_migrations")).rows.map(
        (row) => row.version,
      ),
    );

    for (const file of files) {
      if (applied.has(file)) {
        continue;
      }
      const sql = await readFile(new URL(file, migrationsDirectory), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    }
  } finally {
    await client.query("SELECT pg_advisory_unlock(727001, 1)").catch(() => undefined);
    client.release();
  }
}
