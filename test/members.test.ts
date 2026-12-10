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
  history: { circle: string; round: number; outcome: string; amount: string; ledger: number; tx_hash: string }[];
  circles: { circle: string; finished: boolean; defaulted: boolean; ledger: number }[];
  next: { history: string | null; circles: string | null };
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
    expect(body.next).toEqual({ history: null, circles: null });
    expect(body.indexed_to_ledger).toBe(202);
    expect(body.consent).toBeUndefined();
  });

  it("rejects a malformed cursor with 400 INVALID_PARAMS", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary?history_before=not-a-cursor`,
      headers: auth(memberToken),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });

    const response2 = await app.inject({
      method: "GET",
      url: `/members/${member.publicKey()}/summary?circles_before=abc:123`,
      headers: auth(memberToken),
    });
    expect(response2.statusCode).toBe(400);
    expect(response2.json()).toMatchObject({ error: { code: "INVALID_PARAMS" } });
  });

  it("pages 250 entries via next cursors and logs every lender page read", async () => {
    const pagedMember = Keypair.random();
    const pagedEvents: IndexedEvent[] = [];
    for (let i = 1; i <= 250; i += 1) {
      const c = Keypair.random().publicKey();
      const idx = String(i).padStart(4, "0");
      pagedEvents.push(
        {
          kind: "circle_registered",
          circle: c,
          ledger: 300 + i,
          txHash: `tx-mc-${idx}`,
          eventIndex: `mc-${idx}`,
        },
        {
          kind: "logged",
          circle: c,
          member: pagedMember.publicKey(),
          round: 1,
          outcome: "on_time",
          amount: "100000000",
          ledger: 300 + i,
          txHash: `tx-ml-${idx}`,
          eventIndex: `ml-${idx}`,
        },
      );
    }
    await db.applyEvents(pagedEvents, "cursor-m250", 900);
    await db.insertConsent({
      id: randomUUID(),
      member: pagedMember.publicKey(),
      lender: lender.publicKey(),
      scope: "summary",
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      nonce: randomUUID().replaceAll("-", ""),
      message: "KoloCred consent v1",
      signature: "c2lnbmF0dXJl",
    });

    const seenTx = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    for (;;) {
      const qs: string = cursor !== null ? `?history_before=${encodeURIComponent(cursor)}` : "";
      const url = `/members/${pagedMember.publicKey()}/summary${qs}`;
      const res = await app.inject({
        method: "GET",
        url,
        headers: auth(lenderToken),
      });
      expect(res.statusCode).toBe(200);
      const body = res.json<SummaryBody>();
      expect(body.history.length).toBeLessThanOrEqual(100);
      for (const item of body.history) {
        seenTx.add(item.tx_hash);
      }
      pages += 1;
      cursor = body.next.history;
      if (!cursor) break;
    }

    expect(pages).toBe(3);
    expect(seenTx.size).toBe(250);
    const accessLog = await db.listAccessLog(pagedMember.publicKey());
    expect(accessLog).toHaveLength(3);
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
