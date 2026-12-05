import { ConfigError, loadConfig } from "./config.js";
import { PgCreditDb } from "./db/index.js";
import { migrate } from "./db/migrate.js";
import { buildServer } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const db = new PgCreditDb(config.DATABASE_URL);
  await migrate(db.pool);
  const app = buildServer(config, { db });

  const shutdown = (signal: string) => {
    app.log.info({ signal }, "shutting down");
    app
      .close()
      .then(() => db.close())
      .then(
        () => process.exit(0),
        (error: unknown) => {
          app.log.error({ err: error }, "error during shutdown");
          process.exit(1);
        },
      );
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  await app.listen({ host: "0.0.0.0", port: config.PORT });
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else {
    console.error(error);
  }
  process.exit(1);
});
