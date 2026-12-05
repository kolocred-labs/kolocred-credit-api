import { Keypair, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PgCreditDb } from "../src/db/index.js";
import { decodeRecordEvent } from "../src/indexer/decode.js";
import { RecordIndexer, type IndexerLogger } from "../src/indexer/indexer.js";
import { testConfig } from "./helpers/auth.js";
import { freshDb } from "./helpers/database.js";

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
