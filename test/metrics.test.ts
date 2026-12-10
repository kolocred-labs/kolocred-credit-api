import { Keypair, nativeToScVal, rpc } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { RecordIndexer, type IndexerLogger } from "../src/indexer/indexer.js";
import { MetricsRegistry, PROMETHEUS_CONTENT_TYPE } from "../src/metrics.js";
import { buildServer } from "../src/server.js";
import { testConfig } from "./helpers/auth.js";
import { fakeDb } from "./helpers/fake-db.js";
import { fakeRpc } from "./helpers/fake-rpc.js";

const logger: IndexerLogger = { warn: () => undefined, error: () => undefined };

describe("GET /metrics", () => {
  it("is absent (404 NOT_FOUND) when METRICS_TOKEN is unset", async () => {
    const app = buildServer(testConfig(), { logger: false, db: fakeDb(), rpc: fakeRpc() });
    try {
      const response = await app.inject({ method: "GET", url: "/metrics" });
      expect(response.statusCode).toBe(404);
      expect(response.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    } finally {
      await app.close();
    }
  });

  it("refuses requests without or with an invalid bearer token", async () => {
    const app = buildServer(testConfig({ METRICS_TOKEN: "secret-metrics-token" }), {
      logger: false,
      db: fakeDb(),
      rpc: fakeRpc(),
    });
    try {
      const missing = await app.inject({ method: "GET", url: "/metrics" });
      expect(missing.statusCode).toBe(401);
      expect(missing.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });

      const wrong = await app.inject({
        method: "GET",
        url: "/metrics",
        headers: { authorization: "Bearer wrong-token" },
      });
      expect(wrong.statusCode).toBe(401);
      expect(wrong.json()).toMatchObject({ error: { code: "UNAUTHORIZED" } });
    } finally {
      await app.close();
    }
  });

  it("returns valid Prometheus metrics including request counts and rising indexer lag", async () => {
    const config = testConfig({ METRICS_TOKEN: "secret-metrics-token" });
    const metrics = new MetricsRegistry();
    let persistedLedger: number | null = 100;
    const db = fakeDb({
      getIndexerState: () => Promise.resolve({ cursor: "c1", last_ledger: persistedLedger }),
      applyEvents: (events, _cursor, latestLedger) => {
        const last = events.reduce((max, e) => Math.max(max, e.ledger), 0);
        persistedLedger = events.length === 0 ? latestLedger : last;
        return Promise.resolve();
      },
    });

    const circle = Keypair.random().publicKey();
    const circleEvent: rpc.Api.EventResponse = {
      id: "0001-0000000000",
      type: "contract",
      ledger: 150,
      ledgerClosedAt: "",
      transactionIndex: 0,
      operationIndex: 0,
      txHash: "tx-1",
      topic: [
        nativeToScVal("circle_registered", { type: "symbol" }),
        nativeToScVal(circle, { type: "address" }),
      ],
      value: nativeToScVal({}),
    };

    let pollCount = 0;
    const indexer = new RecordIndexer(
      config,
      db,
      {
        getEvents: () => {
          pollCount += 1;
          if (pollCount === 1) {
            // Fake RPC moves ahead to ledger 500 while only ledger 150 was processed -> lag 350.
            return Promise.resolve({
              events: [circleEvent],
              cursor: "c2",
              latestLedger: 500,
              oldestLedger: 1,
              latestLedgerCloseTime: "",
              oldestLedgerCloseTime: "",
            });
          }
          return Promise.reject(new Error("rpc timeout"));
        },
      },
      logger,
      metrics,
    );

    await indexer.pollOnce();
    await expect(indexer.pollOnce()).rejects.toThrow("rpc timeout");

    const app = buildServer(config, { logger: false, db, rpc: fakeRpc(), metrics });
    try {
      const health = await app.inject({ method: "GET", url: "/health" });
      expect(health.statusCode).toBe(200);

      const res = await app.inject({
        method: "GET",
        url: "/metrics",
        headers: { authorization: "Bearer secret-metrics-token" },
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers["content-type"]).toBe(PROMETHEUS_CONTENT_TYPE);
      expect(res.body).toContain("# TYPE kolocred_indexer_rpc_latest_ledger gauge");
      expect(res.body).toContain("kolocred_indexer_rpc_latest_ledger 500");
      expect(res.body).toContain("kolocred_indexer_indexed_to_ledger 150");
      expect(res.body).toContain("kolocred_indexer_lag_ledgers 350");
      expect(res.body).toContain("kolocred_indexer_errors_total 1");
      expect(res.body).toContain(
        'kolocred_http_requests_total{method="GET",route="/health",status="200"} 1',
      );
    } finally {
      await app.close();
    }
  });
});
