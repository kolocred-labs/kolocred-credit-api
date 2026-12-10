import { readFileSync } from "node:fs";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import { createAuthHooks } from "./auth/hooks.js";
import { registerAuthRoutes } from "./auth/routes.js";
import type { Config } from "./config.js";
import { registerConsentRoutes } from "./consents/routes.js";
import { registerMemberRoutes } from "./members/routes.js";
import type { CreditDb } from "./db/index.js";
import { AppError, isConnectionError, type ErrorCode } from "./errors.js";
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
}

export function buildServer(config: Config, options: ServerOptions): FastifyInstance {
  const app = Fastify({
    logger: options.logger === false ? false : { level: config.LOG_LEVEL },
  });

  const allowedOrigins = new Set(config.CORS_ORIGINS);
  if (allowedOrigins.size > 0) {
    const allowedMethods = "GET, POST, DELETE";
    const allowedHeaders = "authorization, content-type";

    app.addHook("onRequest", (request, reply, done) => {
      const origin = request.headers.origin;
      if (typeof origin !== "string" || !allowedOrigins.has(origin)) {
        done();
        return;
      }
      reply.header("access-control-allow-origin", origin);
      reply.header("vary", "Origin");
      if (request.method === "OPTIONS") {
        reply.header("access-control-allow-methods", allowedMethods);
        reply.header("access-control-allow-headers", allowedHeaders);
        void reply.code(204).send();
        return;
      }
      done();
    });
  }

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
