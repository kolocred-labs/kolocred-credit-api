import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Keypair, StrKey, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PgCreditDb } from "../src/db/index.js";
import { decodeRecordEvent } from "../src/indexer/decode.js";
import { RecordIndexer, type IndexerLogger } from "../src/indexer/indexer.js";
import { testConfig } from "./helpers/auth.js";
import { freshDb } from "./helpers/database.js";
import {
  parseRecordedEvent,
  recordedEventsRpc,
  type RawRecordedEventsResponse,
} from "./helpers/fake-rpc.js";

const config = testConfig();
const member = Keypair.random().publicKey();
const circle = Keypair.random().publicKey();

function event(
  id: string,
  ledger: number,
  txHash: string,
  name: string,
  addresses: string[],
  data: Record<string, unknown>,
): rpc.Api.EventResponse {
  return {
    id,
    type: "contract",
    ledger,
    ledgerClosedAt: "",
    transactionIndex: 0,
    operationIndex: 0,
    txHash,
    topic: [
      nativeToScVal(name, { type: "symbol" }),
      ...addresses.map((address) => nativeToScVal(address, { type: "address" })),
    ],
    value: nativeToScVal(data),
  };
}

const circleEvent = event("0001-0000000000", 100, "tx-circle", "circle_registered", [circle], {});
const loggedEvent = event("0002-0000000001", 101, "tx-logged", "logged", [member, circle], {
  round: 4,
  outcome: ["OnTime"],
  amount: 100000000n,
});
const finishedEvent = event("0003-0000000002", 102, "tx-finished", "finished", [member, circle], {
  defaulted: false,
});
const events = [circleEvent, loggedEvent, finishedEvent];

const logger: IndexerLogger = { warn: () => undefined, error: () => undefined };

describe("decodeRecordEvent", () => {
  it("decodes a circle_registered event", () => {
    expect(decodeRecordEvent(circleEvent)).toEqual({
      kind: "circle_registered",
      circle,
      ledger: 100,
      txHash: "tx-circle",
      eventIndex: "0000000000",
    });
  });

  it("decodes a logged event and maps the outcome", () => {
    expect(decodeRecordEvent(loggedEvent)).toEqual({
      kind: "logged",
      circle,
      member,
      round: 4,
      outcome: "on_time",
      amount: "100000000",
      ledger: 101,
      txHash: "tx-logged",
      eventIndex: "0000000001",
    });
  });

  it("decodes a finished event", () => {
    expect(decodeRecordEvent(finishedEvent)).toEqual({
      kind: "finished",
      circle,
      member,
      defaulted: false,
      ledger: 102,
      txHash: "tx-finished",
      eventIndex: "0000000002",
    });
  });

  it("ignores an unrelated record event", () => {
    const other = event("0004-0000000000", 103, "tx-other", "factory_set", [], {});
    expect(decodeRecordEvent(other)).toBeNull();
  });

  it("ignores a malformed logged event", () => {
    const malformed = event("0005-0000000000", 104, "tx-bad", "logged", [member, circle], {
      round: 1,
      outcome: ["Unknown"],
    });
    expect(decodeRecordEvent(malformed)).toBeNull();
  });
});

describe("RecordIndexer", () => {
  let db: PgCreditDb;

  beforeAll(async () => {
    db = await freshDb();
  });

  afterAll(async () => {
    await db.close();
  });

  it("does not duplicate events when the same page is processed twice", async () => {
    const pages: rpc.Api.GetEventsResponse[] = [
      {
        events,
        cursor: "page-1",
        latestLedger: 500,
        oldestLedger: 1,
        latestLedgerCloseTime: "",
        oldestLedgerCloseTime: "",
      },
      {
        events,
        cursor: "page-2",
        latestLedger: 600,
        oldestLedger: 1,
        latestLedgerCloseTime: "",
        oldestLedgerCloseTime: "",
      },
    ];
    const requests: rpc.Api.GetEventsRequest[] = [];
    const indexer = new RecordIndexer(
      config,
      db,
      {
        getEvents: (request) => {
          requests.push(request);
          const page = pages[requests.length - 1];
          if (!page) {
            throw new Error("unexpected extra poll");
          }
          return Promise.resolve(page);
        },
      },
      logger,
    );

    expect(await indexer.pollOnce()).toBe(3);
    expect(await indexer.pollOnce()).toBe(3);

    const counts = await db.query<{ circles: number; entries: number; finishes: number }>(
      `SELECT
         (SELECT count(*) FROM circles) AS circles,
         (SELECT count(*) FROM entries) AS entries,
         (SELECT count(*) FROM finishes) AS finishes`,
    );
    expect(counts[0]).toEqual({ circles: 1, entries: 1, finishes: 1 });

    expect(requests[0]).toMatchObject({ startLedger: config.INDEX_START_LEDGER });
    expect(requests[1]).toMatchObject({ cursor: "page-1" });
    expect(await db.getIndexerState()).toEqual({ cursor: "page-2", last_ledger: 102 });
  });
});

// Recorded from Stellar testnet record contract CAI2VB76BII74XDNHOM7JC6BKRFJ5C24VL7H66F5BGB7NXF7RTL4PNP4
// Ledger range: 6072850..6073057 (five-member rotation for circle CCB7D4SH5I7246G3VIZSMXEQ5WNSOFYXLDUWFDRW62DR2W2TSSKII4KB).
const ROTATION_START_LEDGER = 6072850;
const ROTATION_END_LEDGER = 6073057;
const ROTATION_CIRCLE = "CCB7D4SH5I7246G3VIZSMXEQ5WNSOFYXLDUWFDRW62DR2W2TSSKII4KB";

const rotationFixture = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "fixtures/rotation-events.json"), "utf8"),
) as RawRecordedEventsResponse;

describe(`RecordIndexer against recorded testnet events (ledgers ${String(ROTATION_START_LEDGER)}-${String(ROTATION_END_LEDGER)})`, () => {
  let db: PgCreditDb;

  beforeAll(async () => {
    db = await freshDb();
  });

  afterAll(async () => {
    await db.close();
  });

  it("indexes the recorded five-member rotation into PostgreSQL without network access", async () => {
    const rpcClient = recordedEventsRpc(rotationFixture, 10);
    const indexer = new RecordIndexer(
      { ...config, INDEX_START_LEDGER: ROTATION_START_LEDGER },
      db,
      rpcClient,
      logger,
    );

    let totalFetched = 0;
    for (;;) {
      const count = await indexer.pollOnce();
      if (count === 0) {
        break;
      }
      totalFetched += count;
    }

    expect(totalFetched).toBe(31);

    const circles = await db.query<{ circle: string; ledger: number }>(
      "SELECT circle, ledger FROM circles ORDER BY ledger ASC",
    );
    expect(circles).toEqual([{ circle: ROTATION_CIRCLE, ledger: ROTATION_START_LEDGER }]);

    const entries = await db.query<{
      circle: string;
      member: string;
      round: number;
      outcome: string;
      amount: string;
      ledger: number;
    }>("SELECT circle, member, round, outcome, amount, ledger FROM entries ORDER BY ledger ASC, event_index ASC");

    expect(entries).toHaveLength(25);
    expect(entries.every((row) => row.circle === ROTATION_CIRCLE)).toBe(true);
    expect(entries.every((row) => StrKey.isValidEd25519PublicKey(row.member))).toBe(true);
    expect(
      entries.every((row) => row.ledger >= ROTATION_START_LEDGER && row.ledger <= ROTATION_END_LEDGER),
    ).toBe(true);

    const outcomeCounts = entries.reduce<Record<string, number>>((acc, row) => {
      acc[row.outcome] = (acc[row.outcome] ?? 0) + 1;
      return acc;
    }, {});
    expect(outcomeCounts).toEqual({ on_time: 23, late: 1, missed: 1 });

    const distinctMembers = new Set(entries.map((row) => row.member));
    expect(distinctMembers.size).toBe(5);

    const finishes = await db.query<{ circle: string; member: string; defaulted: boolean; ledger: number }>(
      "SELECT circle, member, defaulted, ledger FROM finishes ORDER BY ledger ASC, event_index ASC",
    );
    expect(finishes).toHaveLength(5);
    expect(finishes.every((row) => row.circle === ROTATION_CIRCLE && !row.defaulted)).toBe(true);
    expect(new Set(finishes.map((row) => row.member))).toEqual(distinctMembers);
  });

  it("catches topic-order mismatches against the recorded testnet encoding", () => {
    const firstLogged = rotationFixture.events[1];
    if (!firstLogged) {
      throw new Error("expected recorded logged event at index 1");
    }
    const parsed = parseRecordedEvent(firstLogged);
    const decoded = decodeRecordEvent(parsed);
    expect(decoded?.kind).toBe("logged");
    if (decoded?.kind === "logged") {
      expect(StrKey.isValidEd25519PublicKey(decoded.member)).toBe(true);
      expect(decoded.circle).toBe(ROTATION_CIRCLE);
    }

    const [t0, t1, t2] = parsed.topic;
    if (!t0 || !t1 || !t2) {
      throw new Error("expected 3 topics on recorded logged event");
    }
    // Swapping topic[1] (member) and topic[2] (circle) breaks the member/circle invariant.
    const swapped: rpc.Api.EventResponse = {
      ...parsed,
      topic: [t0, t2, t1],
    };
    const decodedSwapped = decodeRecordEvent(swapped);
    expect(decodedSwapped?.kind).toBe("logged");
    if (decodedSwapped?.kind === "logged") {
      expect(decodedSwapped.circle).not.toBe(ROTATION_CIRCLE);
      expect(StrKey.isValidEd25519PublicKey(decodedSwapped.member)).toBe(false);
    }
  });
});
