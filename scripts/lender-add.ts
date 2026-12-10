import { StrKey } from "@stellar/stellar-sdk";
import { PgCreditDb } from "../src/db/index.js";
import { migrate } from "../src/db/migrate.js";

async function main(): Promise<void> {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: the variables may already be in the environment.
  }

  const [address, ...nameParts] = process.argv.slice(2);
  const name = nameParts.join(" ").trim();

  if (!address || !StrKey.isValidEd25519PublicKey(address)) {
    throw new Error("usage: npm run lender:add -- <G... address> <name>");
  }
  if (name.length === 0) {
    throw new Error("usage: npm run lender:add -- <G... address> <name>");
  }
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not set");
  }

  const db = new PgCreditDb(databaseUrl);
  try {
    await migrate(db.pool);
    const lender = await db.addLender(address, name);
    const verb = lender.restored ? "Restored" : "Registered";
    console.log(`${verb} lender ${lender.name} (${lender.address})`);
  } finally {
    await db.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
