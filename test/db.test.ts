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

describe("summary pagination", () => {
  it("pages 250 history entries and 250 finished circles with at most 100 per page and no duplicates", async () => {
    const pagedMember = Keypair.random().publicKey();
    const bulkEvents: IndexedEvent[] = [];

    for (let i = 1; i <= 250; i += 1) {
      const c = Keypair.random().publicKey();
      const idx = String(i).padStart(6, "0");
      bulkEvents.push(
        {
          kind: "circle_registered",
          circle: c,
          ledger: 1000 + i,
          txHash: `tx-pc-${idx}`,
          eventIndex: `c-${idx}`,
        },
        {
          kind: "logged",
          circle: c,
          member: pagedMember,
          round: 1,
          outcome: "on_time",
          amount: "100000000",
          ledger: 2000 + i,
          txHash: `tx-pl-${idx}`,
          eventIndex: `e-${idx}`,
        },
        {
          kind: "finished",
          circle: c,
          member: pagedMember,
          defaulted: false,
          ledger: 3000 + i,
          txHash: `tx-pf-${idx}`,
          eventIndex: `f-${idx}`,
        },
      );
    }

    await db.applyEvents(bulkEvents, "cursor-paged", 4000);

    const seenHistory = new Set<string>();
    let historyCursor: { ledger: number; eventIndex: string } | undefined;
    const historyPageSizes: number[] = [];
    for (;;) {
      const page = await db.getHistoryPage(pagedMember, 4000, historyCursor, 100);
      expect(page.items.length).toBeLessThanOrEqual(100);
      historyPageSizes.push(page.items.length);
      for (const item of page.items) {
        seenHistory.add(item.tx_hash);
      }
      if (!page.nextCursor) break;
      const [l, e] = page.nextCursor.split(":");
      historyCursor = { ledger: Number(l), eventIndex: e ?? "" };
    }
    expect(historyPageSizes).toEqual([100, 100, 50]);
    expect(seenHistory.size).toBe(250);

    const seenCircles = new Set<string>();
    let circlesCursor: { ledger: number; eventIndex: string } | undefined;
    const circlePageSizes: number[] = [];
    for (;;) {
      const page = await db.getFinishedCirclesPage(pagedMember, 4000, circlesCursor, 100);
      expect(page.items.length).toBeLessThanOrEqual(100);
      circlePageSizes.push(page.items.length);
      for (const item of page.items) {
        seenCircles.add(item.circle);
      }
      if (!page.nextCursor) break;
      const [l, e] = page.nextCursor.split(":");
      circlesCursor = { ledger: Number(l), eventIndex: e ?? "" };
    }
    expect(circlePageSizes).toEqual([100, 100, 50]);
    expect(seenCircles.size).toBe(250);
  });
});
