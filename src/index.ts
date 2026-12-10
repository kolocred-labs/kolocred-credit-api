import { ConfigError, loadConfig } from "./config.js";
import { PgCreditDb } from "./db/index.js";
import { migrate } from "./db/migrate.js";
import { RecordIndexer } from "./indexer/indexer.js";
import { MetricsRegistry } from "./metrics.js";
import { StellarRecordRpc } from "./rpc/client.js";
import { buildServer } from "./server.js";

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const db = new PgCreditDb(config.DATABASE_URL);
  await migrate(db.pool);
  const rpc = new StellarRecordRpc(config);
  const metrics = new MetricsRegistry();
  const app = buildServer(config, { db, rpc, metrics });
  const indexer = new RecordIndexer(config, db, rpc, app.log, metrics);

  const shutdown = (signal: string) => {
    app.log.info({ signal }, "shutting down");
    indexer
      .stop()
      .then(() => app.close())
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
  indexer.start();
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError) {
    console.error(error.message);
  } else {
    console.error(error);
  }
  process.exit(1);
});
