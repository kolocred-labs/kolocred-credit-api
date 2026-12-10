import { rpc } from "@stellar/stellar-sdk";
import type { Config } from "../config.js";
import type { MetricsRegistry } from "../metrics.js";
import type { CreditDb } from "../db/index.js";
import type { RecordRpc } from "../rpc/client.js";
import { decodeRecordEvent } from "./decode.js";

const PAGE_LIMIT = 1000;
const retentionPattern =
  /(cursor|startLedger|ledger).*(old|expired|outside|retention|range)|oldest ledger/i;

export interface IndexerLogger {
  warn(obj: unknown, message?: string): void;
  error(obj: unknown, message?: string): void;
}

/** Poll the record contract's events into PostgreSQL, one page at a time. */
export class RecordIndexer {
  private readonly filters: rpc.Api.EventFilter[];
  private readonly logger: IndexerLogger;
  private running = false;
  private current: Promise<void> | undefined;
  private wake: (() => void) | null = null;

  constructor(
    private readonly config: Config,
    private readonly db: CreditDb,
    private readonly rpcClient: Pick<RecordRpc, "getEvents">,
    logger: IndexerLogger,
    private readonly metrics?: MetricsRegistry,
  ) {
    this.filters = [{ type: "contract", contractIds: [config.RECORD_CONTRACT_ID] }];
    this.logger = logger;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.current = this.loop();
  }

  async stop(): Promise<void> {
    this.running = false;
    this.wake?.();
    await this.current;
    this.current = undefined;
  }

  /** Fetch and store one page; returns how many contract events it held. */
  async pollOnce(): Promise<number> {
    try {
      const state = await this.db.getIndexerState();
      const request: rpc.Api.GetEventsRequest = state.cursor
        ? { filters: this.filters, cursor: state.cursor, limit: PAGE_LIMIT }
        : {
            filters: this.filters,
            startLedger: this.config.INDEX_START_LEDGER,
            limit: PAGE_LIMIT,
          };

      const response = await this.rpcClient.getEvents(request);
      const events = response.events
        .map((event) => decodeRecordEvent(event))
        .filter((event) => event !== null);

      await this.db.applyEvents(events, response.cursor, response.latestLedger);
      const lastProcessed = events.reduce((max, event) => Math.max(max, event.ledger), 0);
      const indexedToLedger = events.length === 0 ? response.latestLedger : lastProcessed;
      this.metrics?.recordIndexerPoll(response.latestLedger, indexedToLedger);
      return response.events.length;
    } catch (error) {
      this.metrics?.recordIndexerError();
      throw error;
    }
  }

  private async loop(): Promise<void> {
    while (this.running) {
      try {
        const count = await this.pollOnce();
        if (count === 0) {
          await this.sleep();
        }
      } catch (error) {
        if (retentionPattern.test(error instanceof Error ? error.message : "")) {
          this.logger.error(
            { err: error },
            "indexer cursor is outside the RPC retention window; re-index from an archive RPC",
          );
          this.running = false;
          return;
        }
        this.logger.warn({ err: error }, "indexer poll failed; retrying");
        await this.sleep();
      }
    }
  }

  private sleep(): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = null;
        resolve();
      }, this.config.INDEX_POLL_SECS * 1000);
      timer.unref();
      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
    });
  }
}
