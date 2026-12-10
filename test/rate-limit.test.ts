import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { testApp } from "./helpers/app.js";
import { testConfig, tokenFor } from "./helpers/auth.js";
import { fakeDb } from "./helpers/fake-db.js";
import { fakeRpc } from "./helpers/fake-rpc.js";

const mockSummary = {
  on_time: 14,
  late: 1,
  missed: 0,
  saved: "1500000000",
  circles_completed: 3,
  circles_defaulted: 0,
};

describe("lender rate limiting", () => {
  it("returns 429 RATE_LIMITED with retry-after once a lender exceeds RATE_LIMIT_PER_MINUTE", async () => {
    const lenderA = Keypair.random().publicKey();
    const lenderB = Keypair.random().publicKey();
    const member = Keypair.random().publicKey();

    const config = { ...testConfig(), RATE_LIMIT_PER_MINUTE: 2 };
    const db = fakeDb({
      isLender: (address) => Promise.resolve(address === lenderA || address === lenderB),
      findActiveConsent: (m, l) =>
        Promise.resolve({
          id: "consent-1",
          member: m,
          lender: l,
          scope: "credit:read",
          expires_at: new Date(Date.now() + 60_000),
          nonce: "nonce-1",
          message: "msg",
          signature: "sig",
          created_at: new Date(),
          revoked_at: null,
        }),
    });
    const rpc = fakeRpc({
      getSummary: () => Promise.resolve({ summary: mockSummary, ledger: 1000 }),
    });

    const app = testApp(db, config, rpc);
    const tokenA = await tokenFor(config, lenderA);
    const tokenB = await tokenFor(config, lenderB);
    const memberToken = await tokenFor(config, member);

    // Lender A: first 2 requests succeed
    for (let i = 0; i < 2; i += 1) {
      const res = await app.inject({
        method: "GET",
        url: `/members/${member}/summary`,
        headers: { authorization: `Bearer ${tokenA}` },
      });
      expect(res.statusCode).toBe(200);
    }

    // Lender A: 3rd request is rate limited
    const limited = await app.inject({
      method: "GET",
      url: `/members/${member}/summary`,
      headers: { authorization: `Bearer ${tokenA}` },
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({
      error: { code: "RATE_LIMITED", message: "Too many requests" },
    });
    const retryAfter = Number(limited.headers["retry-after"]);
    expect(Number.isInteger(retryAfter)).toBe(true);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);

    // Another lender (lender B) is unaffected
    const otherLender = await app.inject({
      method: "GET",
      url: `/members/${member}/summary`,
      headers: { authorization: `Bearer ${tokenB}` },
    });
    expect(otherLender.statusCode).toBe(200);

    // Member reading their own summary is unaffected even past the lender limit
    for (let i = 0; i < 4; i += 1) {
      const own = await app.inject({
        method: "GET",
        url: `/members/${member}/summary`,
        headers: { authorization: `Bearer ${memberToken}` },
      });
      expect(own.statusCode).toBe(200);
    }

    // /health is unaffected
    const health = await app.inject({ method: "GET", url: "/health" });
    expect(health.statusCode).toBe(200);

    await app.close();
  });
});
