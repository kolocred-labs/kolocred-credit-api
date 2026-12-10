import { Contract, xdr, type rpc } from "@stellar/stellar-sdk";
import type { RecordRpc } from "../../src/rpc/client.js";

export interface RawRecordedEvent {
  type: rpc.Api.EventType;
  ledger: number;
  ledgerClosedAt: string;
  contractId?: string;
  id: string;
  operationIndex: number;
  transactionIndex: number;
  txHash: string;
  topic: string[];
  value: string;
}

export interface RawRecordedEventsResponse {
  events: RawRecordedEvent[];
  cursor: string;
  latestLedger: number;
  oldestLedger: number;
  latestLedgerCloseTime: string;
  oldestLedgerCloseTime: string;
}

export function fakeRpc(overrides: Partial<RecordRpc> = {}): RecordRpc {
  return {
    getEvents: () => Promise.reject(new Error("fake RPC getEvents not used in this test")),
    getSummary: () => Promise.reject(new Error("fake RPC getSummary not used in this test")),
    ...overrides,
  };
}

/** Parse a raw JSON-RPC getEvents event into the SDK EventResponse shape. */
export function parseRecordedEvent(raw: RawRecordedEvent): rpc.Api.EventResponse {
  const base: rpc.Api.EventResponse = {
    type: raw.type,
    ledger: raw.ledger,
    ledgerClosedAt: raw.ledgerClosedAt,
    id: raw.id,
    operationIndex: raw.operationIndex,
    transactionIndex: raw.transactionIndex,
    txHash: raw.txHash,
    topic: raw.topic.map((entry) => xdr.ScVal.fromXdr(entry, "base64")),
    value: xdr.ScVal.fromXdr(raw.value, "base64"),
  };
  if (raw.contractId) {
    base.contractId = new Contract(raw.contractId);
  }
  return base;
}

/**
 * Serve a recorded getEvents JSON fixture to the indexer with no network access.
 * Supports optional pagination via pageSize so multi-page cursor loops can be tested.
 */
export function recordedEventsRpc(
  fixture: RawRecordedEventsResponse,
  pageSize = fixture.events.length || 1,
): RecordRpc {
  const allEvents = fixture.events.map(parseRecordedEvent);

  return fakeRpc({
    getEvents: (request) => {
      const start = request.cursor ? Number.parseInt(request.cursor.replace(/^recorded:/, ""), 10) : 0;
      const safeStart = Number.isInteger(start) && start >= 0 ? start : allEvents.length;
      const limit = Math.min(pageSize, request.limit ?? pageSize);
      const slice = allEvents.slice(safeStart, safeStart + limit);
      const nextOffset = safeStart + slice.length;
      const cursor = nextOffset < allEvents.length ? `recorded:${String(nextOffset)}` : fixture.cursor;

      return Promise.resolve({
        events: slice,
        cursor,
        latestLedger: fixture.latestLedger,
        oldestLedger: fixture.oldestLedger,
        latestLedgerCloseTime: fixture.latestLedgerCloseTime,
        oldestLedgerCloseTime: fixture.oldestLedgerCloseTime,
      });
    },
  });
}
