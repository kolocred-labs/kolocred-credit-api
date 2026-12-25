import { Keypair } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildServer } from "../src/server.js";
import { testConfig, tokenFor } from "./helpers/auth.js";
import { fakeDb } from "./helpers/fake-db.js";
import { fakeRpc } from "./helpers/fake-rpc.js";

const member = Keypair.random();
const lenderA = Keypair.random();
const lenderB = Keypair.random();

function auth(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

function makeApp(limit: number): {
  app: FastifyInstance;
  config: ReturnType<typeof testConfig>;
  getSummaryCalls: () => number;
} {
  const config = testConfig({ RATE_LIMIT_PER_MINUTE: String(limit) });
  const lenders = new Set([lenderA.publicKey(), lenderB.publicKey()]);
  let rpcCalls = 0;

  const db = fakeDb({
    isLender: (account) => Promise.resolve(lenders.has(account)),
    findActiveConsent: (memberAddress, lenderAddress) =>
      Promise.resolve({
        id: "0b8f0c9e-5d3c-4c5e-9a43-3f1f3c2a9a10",
        member: memberAddress,
        lender: lenderAddress,
        scope: "summary",
        expires_at: new Date(Date.now() + 60_000),
        nonce: "4f7c2a9d8e1b3c5a6f0e9d8c7b6a5f4e",
        message: "KoloCred consent v1",
        signature: "c2lnbmF0dXJl",
        created_at: new Date(),
        revoked_at: null,
      }),
  });

  const rpc = fakeRpc({
    getSummary: () => {
      rpcCalls += 1;
      return Promise.resolve({
        ledger: 1000,
        summary: {
          on_time: 1,
          late: 0,
          missed: 0,
          saved: "100",
          circles_completed: 1,
          circles_defaulted: 0,
        },
      });
    },
  });

  const app = buildServer(config, { logger: false, db, rpc });
  return { app, config, getSummaryCalls: () => rpcCalls };
}

let activeApp: FastifyInstance | undefined;

afterEach(async () => {
  vi.useRealTimers();
  await activeApp?.close();
  activeApp = undefined;
});

describe("lender rate limiting on GET /members/:address/summary", () => {
  it("returns 429 RATE_LIMITED with retry-after when a lender exceeds the limit", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-25T10:00:00Z"));

    const { app, config, getSummaryCalls } = makeApp(2);
    activeApp = app;

    const lenderAToken = await tokenFor(config, lenderA.publicKey());
    const lenderBToken = await tokenFor(config, lenderB.publicKey());
    const memberToken = await tokenFor(config, member.publicKey());
    const summaryUrl = `/members/${member.publicKey()}/summary`;

    const first = await app.inject({ method: "GET", url: summaryUrl, headers: auth(lenderAToken) });
    const second = await app.inject({ method: "GET", url: summaryUrl, headers: auth(lenderAToken) });
    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(200);

    const third = await app.inject({ method: "GET", url: summaryUrl, headers: auth(lenderAToken) });
    expect(third.statusCode).toBe(429);
    expect(third.json()).toEqual({
      error: { code: "RATE_LIMITED", message: "Too many requests" },
    });
    const retryAfter = Number(third.headers["retry-after"]);
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(getSummaryCalls()).toBe(2);

    // Another lender, the member themself, and /health are unaffected.
    const otherLender = await app.inject({
      method: "GET",
      url: summaryUrl,
      headers: auth(lenderBToken),
    });
    expect(otherLender.statusCode).toBe(200);

    for (let i = 0; i < 4; i += 1) {
      const selfRead = await app.inject({
        method: "GET",
        url: summaryUrl,
        headers: auth(memberToken),
      });
      expect(selfRead.statusCode).toBe(200);
    }

    const health = await app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);

    // Once the 60-second window passes, lender A can query again.
    vi.advanceTimersByTime(60_000);
    const afterWindow = await app.inject({
      method: "GET",
      url: summaryUrl,
      headers: auth(lenderAToken),
    });
    expect(afterWindow.statusCode).toBe(200);
  });
});
