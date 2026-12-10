import { StrKey } from "@stellar/stellar-sdk";
import { PgCreditDb } from "../src/db/index.js";
import { migrate } from "../src/db/migrate.js";

async function main(): Promise<void> {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: the variables may already be in the environment.
  }

  const [address] = process.argv.slice(2);
  if (!address || !StrKey.isValidEd25519PublicKey(address)) {
    throw new Error("usage: npm run lender:remove -- <G... address>");
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set");
  }

  const db = new PgCreditDb(databaseUrl);
  try {
    await migrate(db.pool);
    const removed = await db.removeLender(address);
    if (!removed) {
      throw new Error(`No active lender found for ${address}`);
    }
    console.log(`Removed lender ${removed.name} (${removed.address})`);
  } finally {
    await db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
