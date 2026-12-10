import { randomUUID } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PgCreditDb } from "../src/db/index.js";
import {
  buildConsentMessage,
  formatConsentTime,
  signConsentMessage,
} from "../src/consents/message.js";
import { testApp } from "./helpers/app.js";
import { testConfig, tokenFor } from "./helpers/auth.js";
import { freshDb } from "./helpers/database.js";

const config = testConfig();
const member = Keypair.random();
const lender = Keypair.random();
const otherLender = Keypair.random();
const outsider = Keypair.random();

let db: PgCreditDb;
let app: FastifyInstance;
let memberToken: string;
let lenderToken: string;
let outsiderToken: string;

function future(ms = 24 * 60 * 60 * 1000): Date {
  return new Date(Date.now() + ms);
}

interface GrantOptions {
  expiresAt?: Date;
  nonce?: string;
  /** Lender in the request body; defaults to the registered test lender. */
  lender?: string;
  /** Lender used only to build the signed message, to prove fields are bound. */
  signForLender?: string;
  signer?: Keypair;
}

async function grant(options: GrantOptions = {}) {
  const expiresAt = options.expiresAt ?? future();
  const nonce = options.nonce ?? randomUUID().replaceAll("-", "");
  const bodyLender = options.lender ?? lender.publicKey();
  const message = buildConsentMessage(config, {
    member: member.publicKey(),
    lender: options.signForLender ?? bodyLender,
    expiresAt,
    nonce,
  });
  const signature = signConsentMessage(options.signer ?? member, message);
  return app.inject({
    method: "POST",
    url: "/consents",
    headers: { authorization: `Bearer ${memberToken}` },
    payload: {
      lender: bodyLender,
      expires_at: formatConsentTime(expiresAt),
      nonce,
      signature,
    },
  });
}

beforeAll(async () => {
  db = await freshDb();
  await db.addLender(lender.publicKey(), "Test Lender");
  await db.addLender(otherLender.publicKey(), "Other Lender");
  app = testApp(db, config);
  memberToken = await tokenFor(config, member.publicKey());
  lenderToken = await tokenFor(config, lender.publicKey());
  outsiderToken = await tokenFor(config, outsider.publicKey());
});

afterAll(async () => {
  await app.close();
  await db.close();
});

describe("POST /consents", () => {
  it("stores a consent signed over the exact message", async () => {
    const expiresAt = future();
    const nonce = randomUUID().replaceAll("-", "");
    const response = await grant({ expiresAt, nonce });

    expect(response.statusCode).toBe(201);
    const body = response.json<Record<string, unknown>>();
    expect(body).toMatchObject({
      member: member.publicKey(),
      lender: lender.publicKey(),
      scope: "summary",
      nonce,
      expires_at: formatConsentTime(expiresAt),
      revoked_at: null,
    });
    expect(body.message).toBe(
      buildConsentMessage(config, {
        member: member.publicKey(),
        lender: lender.publicKey(),
        expiresAt,
        nonce,
      }),
    );
    expect(typeof body.signature).toBe("string");
  });

  it("rejects a signature by another key", async () => {
    const response = await grant({ signer: Keypair.random() });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });
  });

  it("rejects a signature over different fields", async () => {
    const response = await grant({ signForLender: otherLender.publicKey() });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });
  });

  it("rejects an expiry in the past", async () => {
    const response = await grant({ expiresAt: future(-60_000) });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });
  });

  it("rejects an expiry beyond CONSENT_MAX_DAYS", async () => {
    const response = await grant({
      expiresAt: future((config.CONSENT_MAX_DAYS + 1) * 24 * 60 * 60 * 1000),
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });
  });

  it("rejects a malformed nonce", async () => {
    const response = await grant({ nonce: "not-hex" });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });
  });

  it("rejects a consent for an unregistered lender", async () => {
    const response = await grant({ lender: outsider.publicKey() });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { code: "INVALID_PARAMS", message: "lender is not registered" },
    });
  });

  it("rejects a reused nonce with CONFLICT", async () => {
    const nonce = randomUUID().replaceAll("-", "");
    expect((await grant({ nonce })).statusCode).toBe(201);
    const second = await grant({ nonce });

    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({ error: { code: "CONFLICT" } });
  });

  it("requires a session token", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/consents",
      payload: { lender: lender.publicKey() },
    });

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });
  });
});

describe("GET /consents", () => {
  it("returns the member's own consents", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/consents",
      headers: { authorization: `Bearer ${memberToken}` },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{ consents: Record<string, unknown>[] }>();
    expect(body.consents.length).toBeGreaterThan(1);
    expect(body.consents.every((consent) => consent.member === member.publicKey())).toBe(true);
  });

  it("answers UNAUTHORIZED without a token", async () => {
    const response = await app.inject({ method: "GET", url: "/consents" });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });
});

describe("GET /lender/consents", () => {
  it("returns only active consents for the calling lender", async () => {
    const active = (await grant()).json<{ id: string }>();
    const expired = await db.insertConsent({
      id: randomUUID(),
      member: member.publicKey(),
      lender: lender.publicKey(),
      scope: "summary",
      expiresAt: new Date(Date.now() - 60_000),
      nonce: randomUUID().replaceAll("-", ""),
      message: "expired",
      signature: "c2lnbmF0dXJl",
    });
    const revoked = await db.insertConsent({
      id: randomUUID(),
      member: member.publicKey(),
      lender: lender.publicKey(),
      scope: "summary",
      expiresAt: future(),
      nonce: randomUUID().replaceAll("-", ""),
      message: "revoked",
      signature: "c2lnbmF0dXJl",
    });
    await db.query("UPDATE consents SET revoked_at = now() WHERE id = $1", [revoked.id]);

    const response = await app.inject({
      method: "GET",
      url: "/lender/consents",
      headers: { authorization: `Bearer ${lenderToken}` },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{ consents: { id: string }[] }>();
    const ids = body.consents.map((consent) => consent.id);
    expect(ids).toContain(active.id);
    expect(ids).not.toContain(expired.id);
    expect(ids).not.toContain(revoked.id);
  });

  it("answers FORBIDDEN for an unregistered account", async () => {
    const response = await app.inject({
      method: "GET",
      url: "/lender/consents",
      headers: { authorization: `Bearer ${outsiderToken}` },
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
  });
});

describe("DELETE /consents/:id", () => {
  it("lets the granting member revoke an active consent", async () => {
    const created = (await grant()).json<{ id: string; revoked_at: string | null }>();
    expect(created.revoked_at).toBeNull();

    const response = await app.inject({
      method: "DELETE",
      url: `/consents/${created.id}`,
      headers: { authorization: `Bearer ${memberToken}` },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{ id: string; revoked_at: string | null }>();
    expect(body.id).toBe(created.id);
    expect(typeof body.revoked_at).toBe("string");
  });

  it("returns CONFLICT when revoking an already-revoked consent", async () => {
    const created = (await grant()).json<{ id: string }>();
    const first = await app.inject({
      method: "DELETE",
      url: `/consents/${created.id}`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(first.statusCode).toBe(200);

    const second = await app.inject({
      method: "DELETE",
      url: `/consents/${created.id}`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({ error: { code: "CONFLICT" } });
  });

  it("returns NOT_FOUND for another member's consent without revealing existence", async () => {
    const created = (await grant()).json<{ id: string }>();
    const response = await app.inject({
      method: "DELETE",
      url: `/consents/${created.id}`,
      headers: { authorization: `Bearer ${outsiderToken}` },
    });
    expect(response.statusCode).toBe(404);
    expect(response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("returns NOT_FOUND for an unknown or malformed consent id", async () => {
    const missing = await app.inject({
      method: "DELETE",
      url: `/consents/${randomUUID()}`,
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: "NOT_FOUND" } });

    const malformed = await app.inject({
      method: "DELETE",
      url: "/consents/not-a-uuid",
      headers: { authorization: `Bearer ${memberToken}` },
    });
    expect(malformed.statusCode).toBe(404);
    expect(malformed.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
  });

  it("returns UNAUTHORIZED without a session token", async () => {
    const response = await app.inject({
      method: "DELETE",
      url: `/consents/${randomUUID()}`,
    });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
  });
});
