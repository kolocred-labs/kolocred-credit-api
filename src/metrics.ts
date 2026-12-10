export const PROMETHEUS_CONTENT_TYPE = "text/plain; version=0.0.4; charset=utf-8";

function escapeLabelValue(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll('"', '\\"');
}

/** In-memory Prometheus metrics collector for indexer lag and HTTP request outcomes. */
export class MetricsRegistry {
  private rpcLatestLedger = 0;
  private indexedToLedger = 0;
  private indexerErrorsTotal = 0;
  private readonly httpRequests = new Map<string, number>();

  recordIndexerPoll(rpcLatestLedger: number, indexedToLedger: number): void {
    this.rpcLatestLedger = Math.max(0, rpcLatestLedger);
    this.indexedToLedger = Math.max(0, indexedToLedger);
  }

  recordIndexerError(): void {
    this.indexerErrorsTotal += 1;
  }

  recordRequest(method: string, route: string, status: number): void {
    const key = `${method}\0${route}\0${String(status)}`;
    this.httpRequests.set(key, (this.httpRequests.get(key) ?? 0) + 1);
  }

  renderPrometheus(indexedToLedgerOverride?: number): string {
    const indexed = indexedToLedgerOverride ?? this.indexedToLedger;
    const lag = Math.max(0, this.rpcLatestLedger - indexed);

    const lines: string[] = [
      "# HELP kolocred_indexer_rpc_latest_ledger Latest ledger reported by Stellar RPC.",
      "# TYPE kolocred_indexer_rpc_latest_ledger gauge",
      `kolocred_indexer_rpc_latest_ledger ${String(this.rpcLatestLedger)}`,
      "# HELP kolocred_indexer_indexed_to_ledger Highest ledger persisted by the indexer.",
      "# TYPE kolocred_indexer_indexed_to_ledger gauge",
      `kolocred_indexer_indexed_to_ledger ${String(indexed)}`,
      "# HELP kolocred_indexer_lag_ledgers Lag in ledgers between RPC latest ledger and indexed ledger.",
      "# TYPE kolocred_indexer_lag_ledgers gauge",
      `kolocred_indexer_lag_ledgers ${String(lag)}`,
      "# HELP kolocred_indexer_errors_total Total number of indexer poll errors.",
      "# TYPE kolocred_indexer_errors_total counter",
      `kolocred_indexer_errors_total ${String(this.indexerErrorsTotal)}`,
      "# HELP kolocred_http_requests_total Total HTTP responses by method, route, and status code.",
      "# TYPE kolocred_http_requests_total counter",
    ];

    const entries = [...this.httpRequests.entries()].sort(([a], [b]) => a.localeCompare(b));
    for (const [key, count] of entries) {
      const [method = "", route = "", status = ""] = key.split("\0");
      lines.push(
        `kolocred_http_requests_total{method="${escapeLabelValue(method)}",route="${escapeLabelValue(route)}",status="${escapeLabelValue(status)}"} ${String(count)}`,
      );
    }

    return `${lines.join("\n")}\n`;
  }
}
