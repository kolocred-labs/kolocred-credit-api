import { Keypair } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { verifyToken } from "../src/auth/tokens.js";
import { buildServer } from "../src/server.js";
import { signChallenge, testConfig } from "./helpers/auth.js";
import { fakeDb } from "./helpers/fake-db.js";
import { fakeRpc } from "./helpers/fake-rpc.js";

const config = testConfig();
let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

function build(): FastifyInstance {
  app = buildServer(config, { logger: false, db: fakeDb(), rpc: fakeRpc() });
  return app;
}

describe("GET /auth", () => {
  it("returns a challenge signed by the service", async () => {
    const response = await build().inject({
      method: "GET",
      url: `/auth?account=${Keypair.random().publicKey()}`,
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{ transaction: unknown; network_passphrase: unknown }>();
    expect(typeof body.transaction).toBe("string");
    expect(body.network_passphrase).toBe("Test SDF Network ; September 2015");
  });

  it("rejects a missing or malformed account", async () => {
    const missing = await build().inject({ method: "GET", url: "/auth" });
    expect(missing.statusCode).toBe(400);
    expect(missing.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });

    const malformed = await build().inject({
      method: "GET",
      url: "/auth?account=not-an-address",
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });
  });
});

describe("POST /auth", () => {
  it("exchanges a signed challenge for a token", async () => {
    const instance = build();
    const client = Keypair.random();
    const transaction = await signChallenge(instance, client);

    const response = await instance.inject({
      method: "POST",
      url: "/auth",
      payload: { transaction },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{ token: string; expires_at: string }>();
    expect(body.expires_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(await verifyToken(config.JWT_SECRET, body.token)).toBe(client.publicKey());
  });

  it("rejects a challenge that the client did not sign", async () => {
    const instance = build();
    const client = Keypair.random();
    const challenge = await instance.inject({
      method: "GET",
      url: `/auth?account=${client.publicKey()}`,
    });
    const { transaction } = challenge.json<{ transaction: string }>();

    const response = await instance.inject({
      method: "POST",
      url: "/auth",
      payload: { transaction },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  it("rejects a malformed challenge", async () => {
    const response = await build().inject({
      method: "POST",
      url: "/auth",
      payload: { transaction: "not-an-envelope" },
    });

    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });

  it("rejects a request without a transaction", async () => {
    const response = await build().inject({ method: "POST", url: "/auth", payload: {} });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });
  });
});
