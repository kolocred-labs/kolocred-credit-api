import { timingSafeEqual } from "node:crypto";
import { readFileSync } from "node:fs";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { createAuthHooks } from "./auth/hooks.js";
import { registerAuthRoutes } from "./auth/routes.js";
import type { Config } from "./config.js";
import { registerConsentRoutes } from "./consents/routes.js";
import { registerMemberRoutes } from "./members/routes.js";
import type { CreditDb } from "./db/index.js";
import { AppError, isConnectionError, type ErrorCode } from "./errors.js";
import { MetricsRegistry, PROMETHEUS_CONTENT_TYPE } from "./metrics.js";
import type { RecordRpc } from "./rpc/client.js";

export type { ErrorCode };

const packageJson = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as { version: string };

export const VERSION = packageJson.version;

const errorBody = (code: ErrorCode, message: string) => ({ error: { code, message } });

const healthResponse = {
  200: {
    type: "object",
    required: ["status", "version", "network", "indexed_to_ledger"],
    additionalProperties: false,
    properties: {
      status: { type: "string", const: "ok" },
      version: { type: "string" },
      network: { type: "string", enum: ["testnet", "mainnet"] },
      indexed_to_ledger: { type: "integer", minimum: 0 },
    },
  },
  503: {
    type: "object",
    required: ["error"],
    properties: {
      error: {
        type: "object",
        required: ["code", "message"],
        properties: {
          code: { type: "string", const: "UPSTREAM_UNAVAILABLE" },
          message: { type: "string" },
        },
      },
    },
  },
} as const;

export interface ServerOptions {
  logger?: boolean;
  db: CreditDb;
  rpc: Pick<RecordRpc, "getSummary">;
  metrics?: MetricsRegistry;
}

function matchesBearerToken(header: string | undefined, expected: string): boolean {
  if (!header?.startsWith("Bearer ")) {
    return false;
  }
  const provided = Buffer.from(header.slice("Bearer ".length), "utf8");
  const target = Buffer.from(expected, "utf8");
  return provided.length === target.length && timingSafeEqual(provided, target);
}

export function buildServer(config: Config, options: ServerOptions): FastifyInstance {
  const app = Fastify({
    logger: options.logger === false ? false : { level: config.LOG_LEVEL },
  });
  const metrics = options.metrics ?? new MetricsRegistry();

  app.addHook("onResponse", (request, reply, done) => {
    const route = request.routeOptions.url ?? "unmatched";
    metrics.recordRequest(request.method, route, reply.statusCode);
    done();
  });

  app.get("/health", { schema: { response: healthResponse } }, async (_request, reply) => {
    try {
      const state = await options.db.getIndexerState();
      return {
        status: "ok" as const,
        version: VERSION,
        network: config.STELLAR_NETWORK,
        indexed_to_ledger: state.last_ledger ?? 0,
      };
    } catch {
      return reply
        .code(503)
        .send(errorBody("UPSTREAM_UNAVAILABLE", "PostgreSQL did not answer"));
    }
  });

  if (config.METRICS_TOKEN) {
    const token = config.METRICS_TOKEN;
    app.get("/metrics", async (request, reply) => {
      if (!matchesBearerToken(request.headers.authorization, token)) {
        throw AppError.unauthorized("Missing or invalid metrics token");
      }
      let indexedToLedger: number | undefined;
      try {
        const state = await options.db.getIndexerState();
        if (state.last_ledger !== null) {
          indexedToLedger = state.last_ledger;
        }
      } catch {
        // Fall back to last in-memory value if DB is momentarily unreachable.
      }
      return reply.type(PROMETHEUS_CONTENT_TYPE).send(metrics.renderPrometheus(indexedToLedger));
    });
  }

  registerAuthRoutes(app, config);
  const hooks = createAuthHooks(config, options.db);
  registerConsentRoutes(app, config, options.db, hooks);
  registerMemberRoutes(app, config, options.db, options.rpc, hooks);

  app.setNotFoundHandler((request, reply) =>
    reply.code(404).send(errorBody("NOT_FOUND", `No route for ${request.method} ${request.url}`)),
  );

  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send(errorBody(error.code, error.message));
    }
    if (error.validation) {
      return reply.code(400).send(errorBody("INVALID_PARAMS", error.message));
    }
    if (error.statusCode === 429) {
      return reply.code(429).send(errorBody("RATE_LIMITED", "Too many requests"));
    }
    if (isConnectionError(error)) {
      return reply.code(503).send(errorBody("UPSTREAM_UNAVAILABLE", "PostgreSQL did not answer"));
    }
    // Never send internal details to the client; they go to the log only.
    request.log.error({ err: error }, "unhandled error");
    return reply.code(500).send(errorBody("INTERNAL", "Internal error"));
  });

  return app;
}
