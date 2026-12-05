import { PgCreditDb } from "../../src/db/index.js";
import { migrate } from "../../src/db/migrate.js";

export const TEST_DATABASE_URL =
  process.env.DATABASE_URL ?? "postgres://kolocred:kolocred@localhost:5432/kolocred_test";

/** Connect to the test database, apply migrations and empty the M2 tables. */
export async function freshDb(): Promise<PgCreditDb> {
  const db = new PgCreditDb(TEST_DATABASE_URL);
  await migrate(db.pool);
  await db.query(
    `TRUNCATE access_log, consents, entries, finishes, circles, lenders, indexer_state
     RESTART IDENTITY`,
  );
  await db.query("INSERT INTO indexer_state (id) VALUES (1)");
  return db;
}
