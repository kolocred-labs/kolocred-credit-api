import type { FastifyInstance } from "fastify";
import type { Config } from "../../src/config.js";
import type { CreditDb } from "../../src/db/index.js";
import { buildServer } from "../../src/server.js";
import { testConfig } from "./auth.js";

export function testApp(db: CreditDb, config: Config = testConfig()): FastifyInstance {
  return buildServer(config, { logger: false, db });
}
