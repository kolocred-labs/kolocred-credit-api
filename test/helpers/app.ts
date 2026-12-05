import type { FastifyInstance } from "fastify";
import type { Config } from "../../src/config.js";
import type { CreditDb } from "../../src/db/index.js";
import type { RecordRpc } from "../../src/rpc/client.js";
import { buildServer } from "../../src/server.js";
import { testConfig } from "./auth.js";
import { fakeRpc } from "./fake-rpc.js";

export function testApp(
  db: CreditDb,
  config: Config = testConfig(),
  rpc: Pick<RecordRpc, "getSummary"> = fakeRpc(),
): FastifyInstance {
  return buildServer(config, { logger: false, db, rpc });
}
