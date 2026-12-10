import { randomUUID } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PgCreditDb } from "../src/db/index.js";
import type { IndexedEvent } from "../src/db/types.js";
import type { RecordSummary, SummaryResult } from "../src/rpc/client.js";
import { testApp } from "./helpers/app.js";
import { testConfig, tokenFor } from "./helpers/auth.js";
import { freshDb } from "./helpers/database.js";
import { fakeRpc } from "./helpers/fake-rpc.js";

const config = testConfig();
const member = Keypair.random();
const otherMember = Keypair.random();
const lender = Keypair.random();
const circle = Keypair.random().publicKey();

const summary: RecordSummary = {
  on_time: 14,
  late: 1,
  missed: 0,
  saved: "1500000000",
  circles_completed: 3,
  circles_defaulted: 0,
};

const indexEvents: IndexedEvent[] = [
  { kind: "circle_registered", circle, ledger: 200, txHash: "tx-circle", eventIndex: "0" },
  {
    kind: "logged",
    circle,
    member: member.publicKey(),
    round: 4,
    outcome: "on_time",
    amount: "100000000",
    ledger: 201,
    txHash: "tx-logged",
    eventIndex: "1",
  },
  {
    kind: "finished",
    circle,
    member: member.publicKey(),
    defaulted: false,
    ledger: 202,
    txHash: "tx-finished",
    eventIndex: "2",
  },
];

interface SummaryBody {
  member: string;
  summary: RecordSummary;
  read_at_ledger: number;
  record_contract: string;
  history: { circle: string; round: number; outcome: string; amount: string; ledger: number }[];
  circles: { circle: string; finished: boolean; defaulted: boolean; ledger: number }[];
  indexed_to_ledger: number;
  consent?: { id: string; message: string; signature: string };
}

let db: PgCreditDb;
let app: FastifyInstance;
let memberToken: string;
let otherMemberToken: string;
let lenderToken: string;
let summaryImpl: (account: string) => Promise<SummaryResult>;

function auth(token: string): { authorization: string } {
  return { authorization: `Bearer ${token}` };
}

async function addConsent(expiresAt: Date, revoked = false): Promise<string> {
  const id = randomUUID();
  await db.insertConsent({
    id,
    member: member.publicKey(),
    lender: lender.publicKey(),
    scope: "summary",
    expiresAt,
    nonce: randomUUID().replaceAll("-", ""),
    message: "KoloCred consent v1",
    signature: "c2lnbmF0dXJl",
  });
  if (revoked) {
    await db.query("UPDATE consents SET revoked_at = now() WHERE id = $1", [id]);
  }
  return id;
}

beforeAll(async () => {
  db = await freshDb();
  await db.addLender(lender.publicKey(), "Test Lender");
  await db.applyEvents(indexEvents, "cursor", 202);
  memberToken = await tokenFor(config, member.publicKey());
  otherMemberToken = await tokenFor(config, otherMember.publicKey());
  lenderToken = await tokenFor(config, lender.publicKey());
  summaryImpl = () => Promise.resolve({ summary, ledger: 1000 });
  app = testApp(
    db,
    config,
    fakeRpc({ getSummary: (account) => summaryImpl(account) }),
  );
});

beforeEach(async () => {
  await db.query("TRUNCATE access_log, consents RESTART IDENTITY");
  summaryImpl = () => Promise.resolve({ summary, ledger: 1000 });
});

afterAll(async () => {
  await app.close();
  await db.close();
});

describe("GET /members/:address/summary", () => {
  it("returns the contract summary and indexed history to the member", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary`,
      headers: auth(memberToken),
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<SummaryBody>();
    expect(body.member).toBe(member.publicKey());
    expect(body.summary).toEqual(summary);
    expect(body.read_at_ledger).toBe(1000);
    expect(body.record_contract).toBe(config.RECORD_CONTRACT_ID);
    expect(body.history).toEqual([
      {
        circle,
        round: 4,
        outcome: "on_time",
        amount: "100000000",
        ledger: 201,
        tx_hash: "tx-logged",
      },
    ]);
    expect(body.circles).toEqual([
      { circle, finished: true, defaulted: false, ledger: 202, tx_hash: "tx-finished" },
    ]);
    expect(body.indexed_to_ledger).toBe(202);
    expect(body.consent).toBeUndefined();
  });

  it("refuses a member reading another member's record", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary`,
      headers: auth(otherMemberToken),
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
  });

  it("returns the record and signed consent to a lender with an active consent", async () => {
    const consentId = await addConsent(new Date(Date.now() + 60 * 60 * 1000));

    const response = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary`,
      headers: auth(lenderToken),
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<SummaryBody>();
    expect(body.consent).toEqual({
      id: consentId,
      message: "KoloCred consent v1",
      signature: "c2lnbmF0dXJl",
    });

    const log = await db.listAccessLog(member.publicKey());
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      lender: lender.publicKey(),
      route: "summary",
      allowed: true,
      reason: null,
    });
  });

  it("refuses an expired consent with NO_CONSENT and logs it", async () => {
    await addConsent(new Date(Date.now() - 60_000));

    const response = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary`,
      headers: auth(lenderToken),
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: "NO_CONSENT" } });

    const log = await db.listAccessLog(member.publicKey());
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ allowed: false, reason: "NO_CONSENT" });
  });

  it("refuses a revoked consent with NO_CONSENT", async () => {
    await addConsent(new Date(Date.now() + 60 * 60 * 1000), true);

    const response = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary`,
      headers: auth(lenderToken),
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: "NO_CONSENT" } });
  });

  it("answers UPSTREAM_UNAVAILABLE without leaking internal details", async () => {
    await addConsent(new Date(Date.now() + 60 * 60 * 1000));
    summaryImpl = () => Promise.reject(new Error("database password is hunter2"));

    const response = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary`,
      headers: auth(lenderToken),
    });

    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: { code: "UPSTREAM_UNAVAILABLE" } });
    expect(response.body).not.toContain("hunter2");
  });
});

describe("GET /members/:address/access-log", () => {
  it("lets a member read their own log, newest first", async () => {
    await db.logAccess({
      member: member.publicKey(),
      lender: lender.publicKey(),
      route: "summary",
      allowed: false,
      reason: "NO_CONSENT",
    });
    await db.logAccess({
      member: member.publicKey(),
      lender: lender.publicKey(),
      route: "summary",
      allowed: true,
      reason: null,
    });

    const response = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/access-log`,
      headers: auth(memberToken),
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      entries: { id: number; lender: string; route: string; allowed: boolean; reason: string | null }[];
    }>();
    expect(body.entries).toHaveLength(2);
    expect(body.entries[0]).toMatchObject({ allowed: true, reason: null });
    expect(body.entries[1]).toMatchObject({ allowed: false, reason: "NO_CONSENT" });
  });

  it("refuses a member reading another member's access log", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/access-log`,
      headers: auth(otherMemberToken),
    });

    expect(response.statusCode).toBe(403);
    expect(response.json()).toMatchObject({ error: { code: "FORBIDDEN" } });
  });
});

describe("removed lender enforcement", () => {
  it("immediately refuses a removed lender with FORBIDDEN, blocks new consents, preserves history, and allows restore", async () => {
    const tempLender = Keypair.random();
    await db.addLender(tempLender.publicKey(), "Temp Lender");
    const tempToken = await tokenFor(config, tempLender.publicKey());

    const consentId = randomUUID();
    await db.insertConsent({
      id: consentId,
      member: member.publicKey(),
      lender: tempLender.publicKey(),
      scope: "summary",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      nonce: randomUUID().replaceAll("-", ""),
      message: "KoloCred consent v1",
      signature: "c2lnbmF0dXJl",
    });

    const allowed = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary`,
      headers: auth(tempToken),
    });
    expect(allowed.statusCode).toBe(200);

    const removed = await db.removeLender(tempLender.publicKey());
    expect(removed?.removed_at).toBeInstanceOf(Date);
    expect(await db.isLender(tempLender.publicKey())).toBe(false);

    const refusedSummary = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary`,
      headers: auth(tempToken),
    });
    expect(refusedSummary.statusCode).toBe(403);
    expect(refusedSummary.json()).toMatchObject({ error: { code: "FORBIDDEN" } });

    const refusedConsents = await app.inject({
      method: "GET",
      url: "/lender/consents",
      headers: auth(tempToken),
    });
    expect(refusedConsents.statusCode).toBe(403);
    expect(refusedConsents.json()).toMatchObject({ error: { code: "FORBIDDEN" } });

    const grantBlocked = await app.inject({
      method: "POST",
      url: "/consents",
      headers: auth(memberToken),
      payload: {
        lender: tempLender.publicKey(),
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
        nonce: randomUUID().replaceAll("-", ""),
        signature: "c2lnbmF0dXJl",
      },
    });
    expect(grantBlocked.statusCode).toBe(400);
    expect(grantBlocked.json()).toMatchObject({
      error: { code: "INVALID_PARAMS", message: "lender is not registered" },
    });

    // Historical consents and access-log entries remain intact.
    const memberConsents = await db.listConsentsForMember(member.publicKey());
    expect(memberConsents.some((c) => c.id === consentId)).toBe(true);
    const accessLog = await db.listAccessLog(member.publicKey());
    expect(accessLog.some((e) => e.lender === tempLender.publicKey())).toBe(true);

    // Re-adding restores the lender and marks restored=true.
    const restored = await db.addLender(tempLender.publicKey(), "Temp Lender Restored");
    expect(restored.restored).toBe(true);
    expect(restored.removed_at).toBeNull();
    expect(await db.isLender(tempLender.publicKey())).toBe(true);
  });
});
