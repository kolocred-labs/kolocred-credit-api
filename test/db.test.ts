import { randomUUID } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PgCreditDb } from "../src/db/index.js";
import type { IndexedEvent, NewConsent } from "../src/db/types.js";
import { freshDb } from "./helpers/database.js";

let db: PgCreditDb;
const lender = Keypair.random().publicKey();
const member = Keypair.random().publicKey();
const circle = Keypair.random().publicKey();

const future = new Date(Date.now() + 24 * 60 * 60 * 1000);
const past = new Date(Date.now() - 24 * 60 * 60 * 1000);

function consent(overrides: Partial<NewConsent> = {}): NewConsent {
  return {
    id: randomUUID(),
    member,
    lender,
    scope: "summary",
    expiresAt: future,
    nonce: randomUUID().replaceAll("-", ""),
    message: "KoloCred consent v1",
    signature: "c2lnbmF0dXJl",
    ...overrides,
  };
}

const events: IndexedEvent[] = [
  {
    kind: "circle_registered",
    circle,
    ledger: 100,
    txHash: "tx-circle",
    eventIndex: "0001",
  },
  {
    kind: "logged",
    circle,
    member,
    round: 1,
    outcome: "on_time",
    amount: "100000000",
    ledger: 101,
    txHash: "tx-logged",
    eventIndex: "0002",
  },
  {
    kind: "finished",
    circle,
    member,
    defaulted: false,
    ledger: 102,
    txHash: "tx-finished",
    eventIndex: "0003",
  },
];

beforeAll(async () => {
  db = await freshDb();
});

afterAll(async () => {
  await db.close();
});

describe("schema", () => {
  it("rejects a consent for an unregistered lender", async () => {
    await expect(db.insertConsent(consent())).rejects.toMatchObject({ code: "23503" });
  });

  it("creates a row for every M2 table", async () => {
    const rows = await db.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`,
    );
    expect(rows.map((row) => row.table_name)).toEqual([
      "access_log",
      "circles",
      "consents",
      "entries",
      "finishes",
      "indexer_state",
      "lenders",
      "schema_migrations",
    ]);
  });
});

describe("lenders and consents", () => {
  beforeAll(async () => {
    await db.addLender(lender, "Test Lender");
  });

  it("adds a lender and finds it", async () => {
    expect(await db.isLender(lender)).toBe(true);
    expect(await db.isLender(Keypair.random().publicKey())).toBe(false);
  });

  it("stores a consent and finds it while active", async () => {
    const input = consent();
    const stored = await db.insertConsent(input);

    expect(stored.id).toBe(input.id);
    expect(stored.revoked_at).toBeNull();
    const active = await db.findActiveConsent(member, lender);
    expect(active?.id).toBe(input.id);
  });

  it("does not return an expired consent", async () => {
    const expired = await db.insertConsent(consent({ expiresAt: past }));
    const active = await db.findActiveConsent(member, lender);
    expect(active?.id).not.toBe(expired.id);
  });

  it("does not return a revoked consent", async () => {
    const revoked = await db.insertConsent(consent());
    await db.query("UPDATE consents SET revoked_at = now() WHERE id = $1", [revoked.id]);
    const active = await db.findActiveConsent(member, lender);
    expect(active?.id).not.toBe(revoked.id);
  });

  it("rejects a reused nonce for the same member", async () => {
    const input = consent();
    await db.insertConsent(input);
    await expect(
      db.insertConsent({ ...input, id: randomUUID(), message: "other" }),
    ).rejects.toMatchObject({ code: "23505" });
  });
});

describe("access log", () => {
  it("lists newest first and pages with before", async () => {
    await db.logAccess({
      member,
      lender,
      route: "summary",
      allowed: false,
      reason: "NO_CONSENT",
    });
    await db.logAccess({ member, lender, route: "summary", allowed: true, reason: null });

    const first = await db.listAccessLog(member);
    expect(first).toHaveLength(2);
    expect(first[0]?.allowed).toBe(true);
    expect(first[1]?.reason).toBe("NO_CONSENT");

    const cursor = first[0]?.id;
    const second = await db.listAccessLog(member, Number(cursor));
    expect(second).toHaveLength(1);
    expect(second[0]?.id).toBe(first[1]?.id);
  });

  it("only returns the member's own entries", async () => {
    const other = Keypair.random().publicKey();
    const entries = await db.listAccessLog(other);
    expect(entries).toHaveLength(0);
  });
});

describe("index", () => {
  it("inserts events and is idempotent on replay", async () => {
    await db.applyEvents(events, "cursor-1", 500);
    await db.applyEvents(events, "cursor-2", 600);

    const counts = await db.query<{ circles: number; entries: number; finishes: number }>(
      `SELECT
         (SELECT count(*) FROM circles) AS circles,
         (SELECT count(*) FROM entries) AS entries,
         (SELECT count(*) FROM finishes) AS finishes`,
    );
    expect(counts[0]).toEqual({ circles: 1, entries: 1, finishes: 1 });

    const state = await db.getIndexerState();
    expect(state.cursor).toBe("cursor-2");
    expect(state.last_ledger).toBe(102);
  });

  it("returns history and finishes as strings", async () => {
    const history = await db.getHistory(member, 102);
    expect(history).toEqual([
      {
        circle,
        round: 1,
        outcome: "on_time",
        amount: "100000000",
        ledger: 101,
        tx_hash: "tx-logged",
      },
    ]);
    expect(await db.getHistory(member, 100)).toHaveLength(0);

    const finishes = await db.getFinishedCircles(member, 102);
    expect(finishes).toEqual([
      { circle, defaulted: false, ledger: 102, tx_hash: "tx-finished" },
    ]);
  });
});

describe("network stats", () => {
  it("distinguishes a self-dealing ring from a circle of strangers without leaking addresses", async () => {
    const ringA = Keypair.random().publicKey();
    const ringB = Keypair.random().publicKey();
    const ringC = Keypair.random().publicKey();
    const ringD = Keypair.random().publicKey();
    const ring = [ringA, ringB, ringC, ringD];
    const ringCircles = [Keypair.random().publicKey(), Keypair.random().publicKey()];

    const s0 = Keypair.random().publicKey();
    const s1 = Keypair.random().publicKey();
    const s2 = Keypair.random().publicKey();
    const s3 = Keypair.random().publicKey();
    const sharedCircle = Keypair.random().publicKey();
    const ec0 = Keypair.random().publicKey();
    const ec1 = Keypair.random().publicKey();
    const ec2 = Keypair.random().publicKey();
    const ec3 = Keypair.random().publicKey();
    const ec4 = Keypair.random().publicKey();

    const fixtureEvents: IndexedEvent[] = [];
    let seq = 1000;
    const addCircle = (c: string) => {
      seq += 1;
      fixtureEvents.push({
        kind: "circle_registered",
        circle: c,
        ledger: 300,
        txHash: `tx-c-${String(seq)}`,
        eventIndex: String(seq),
      });
    };
    const addEntry = (c: string, m: string, round: number, ledger = 310) => {
      seq += 1;
      fixtureEvents.push({
        kind: "logged",
        circle: c,
        member: m,
        round,
        outcome: "on_time",
        amount: "100000000",
        ledger,
        txHash: `tx-e-${String(seq)}`,
        eventIndex: String(seq),
      });
    };

    for (const c of [...ringCircles, sharedCircle, ec0, ec1, ec2, ec3, ec4]) {
      addCircle(c);
    }

    // Self-dealing ring: 4 accounts only ever save in the same 2 circles.
    for (const c of ringCircles) {
      for (const m of ring) {
        addEntry(c, m, 1);
        addEntry(c, m, 2);
      }
    }

    // Circle of strangers: s0 shares sharedCircle with s1..s3,
    // who participate in 1, 3, and 5 total circles respectively (median 3).
    for (const m of [s0, s1, s2, s3]) {
      addEntry(sharedCircle, m, 1);
    }
    addEntry(ec0, s2, 1);
    addEntry(ec1, s2, 1);
    addEntry(ec0, s3, 1);
    addEntry(ec1, s3, 1);
    addEntry(ec2, s3, 1);
    addEntry(ec3, s3, 1);

    // Future entry past upto must not be counted.
    addEntry(ec4, s1, 1, 900);

    await db.applyEvents(fixtureEvents, "cursor-net", 900);

    expect(await db.getNetworkStats(ringA, 500)).toEqual({
      co_members: 3,
      co_member_circles_median: 2,
    });
    expect(await db.getNetworkStats(s0, 500)).toEqual({
      co_members: 3,
      co_member_circles_median: 3,
    });
    expect(await db.getNetworkStats(Keypair.random().publicKey(), 500)).toEqual({
      co_members: 0,
      co_member_circles_median: 0,
    });
  });
});
