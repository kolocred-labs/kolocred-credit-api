import { Keypair } from "@stellar/stellar-sdk";
import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { loadConfig } from "../src/config.js";
import { VERSION, buildServer } from "../src/server.js";
import { fakeDb } from "./helpers/fake-db.js";
import { fakeRpc } from "./helpers/fake-rpc.js";

const config = loadConfig({
  STELLAR_NETWORK: "testnet",
  STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
  STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
  DATABASE_URL: "postgres://kolocred:kolocred@localhost:5432/kolocred_test",
  RECORD_CONTRACT_ID: "CAI2VB76BII74XDNHOM7JC6BKRFJ5C24VL7H66F5BGB7NXF7RTL4PNP4",
  INDEX_START_LEDGER: "6072790",
  AUTH_SIGNING_SECRET: Keypair.random().secret(),
  AUTH_HOME_DOMAIN: "api.kolocred.test",
  JWT_SECRET: "test-secret-that-is-at-least-32-characters",
});

let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("GET /health", () => {
  it("reports status, version, network and the indexed ledger", async () => {
    app = buildServer(config, {
      logger: false,
      db: fakeDb({ getIndexerState: () => Promise.resolve({ cursor: "c", last_ledger: 123 }) }),
      rpc: fakeRpc(),
    });
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      status: "ok",
      version: VERSION,
      network: "testnet",
      indexed_to_ledger: 123,
    });
  });

  it("answers UPSTREAM_UNAVAILABLE when PostgreSQL is down", async () => {
    app = buildServer(config, {
      logger: false,
      db: fakeDb({
        getIndexerState: () =>
          Promise.reject(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })),
      }),
      rpc: fakeRpc(),
    });
    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({
      error: { code: "UPSTREAM_UNAVAILABLE", message: "PostgreSQL did not answer" },
    });
  });
});

describe("errors", () => {
  it("answers an unknown route with NOT_FOUND", async () => {
    app = buildServer(config, { logger: false, db: fakeDb(), rpc: fakeRpc() });
    const response = await app.inject({ method: "GET", url: "/nope" });

    expect(response.statusCode).toBe(404);
    expect(response.json()).toEqual({
      error: { code: "NOT_FOUND", message: "No route for GET /nope" },
    });
  });

  it("hides internal error details behind INTERNAL", async () => {
    app = buildServer(config, { logger: false, db: fakeDb(), rpc: fakeRpc() });
    app.get("/boom", () => {
      throw new Error("database password is hunter2");
    });
    const response = await app.inject({ method: "GET", url: "/boom" });

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: { code: "INTERNAL", message: "Internal error" } });
    expect(response.body).not.toContain("hunter2");
  });
});

describe("CORS", () => {
  it("sends no CORS headers when CORS_ORIGINS is empty", async () => {
    app = buildServer(config, { logger: false, db: fakeDb(), rpc: fakeRpc() });
    const response = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://kolocred-app.vercel.app" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("sets CORS headers for a listed origin and omits them for an unlisted origin", async () => {
    const corsConfig = { ...config, CORS_ORIGINS: ["https://kolocred-app.vercel.app"] };
    app = buildServer(corsConfig, { logger: false, db: fakeDb(), rpc: fakeRpc() });

    const allowed = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://kolocred-app.vercel.app" },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.headers["access-control-allow-origin"]).toBe("https://kolocred-app.vercel.app");
    expect(allowed.headers.vary).toBe("Origin");

    const refused = await app.inject({
      method: "GET",
      url: "/health",
      headers: { origin: "https://evil.example" },
    });
    expect(refused.statusCode).toBe(200);
    expect(refused.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers preflight OPTIONS for a listed origin and refuses unlisted origins", async () => {
    const corsConfig = { ...config, CORS_ORIGINS: ["https://kolocred-app.vercel.app"] };
    app = buildServer(corsConfig, { logger: false, db: fakeDb(), rpc: fakeRpc() });

    const preflight = await app.inject({
      method: "OPTIONS",
      url: "/consents",
      headers: {
        origin: "https://kolocred-app.vercel.app",
        "access-control-request-method": "POST",
        "access-control-request-headers": "authorization, content-type",
      },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe("https://kolocred-app.vercel.app");
    expect(preflight.headers["access-control-allow-methods"]).toBe("GET, POST, DELETE");
    expect(preflight.headers["access-control-allow-headers"]).toBe("authorization, content-type");
    expect(preflight.headers.vary).toBe("Origin");

    const refused = await app.inject({
      method: "OPTIONS",
      url: "/consents",
      headers: { origin: "https://evil.example" },
    });
    expect(refused.statusCode).toBe(404);
    expect(refused.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
