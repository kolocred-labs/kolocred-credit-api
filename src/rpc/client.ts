import {
  Account,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
} from "@stellar/stellar-sdk";
import type { Config } from "../config.js";
import { AppError } from "../errors.js";

export interface RecordSummary {
  on_time: number;
  late: number;
  missed: number;
  saved: string;
  circles_completed: number;
  circles_defaulted: number;
}

export interface SummaryResult {
  summary: RecordSummary;
  ledger: number;
}

/** The RPC surface this service uses; tests pass fake implementations. */
export interface RecordRpc {
  getEvents(request: rpc.Api.GetEventsRequest): Promise<rpc.Api.GetEventsResponse>;
  getSummary(member: string): Promise<SummaryResult>;
}

function integer(value: unknown, field: string): number {
  const parsed = typeof value === "bigint" ? Number(value) : value;
  if (typeof parsed !== "number" || !Number.isInteger(parsed)) {
    throw new Error(`summary field ${field} is not an integer`);
  }
  return parsed;
}

function summaryFrom(value: unknown): RecordSummary {
  if (typeof value !== "object" || value === null) {
    throw new Error("summary is not a map");
  }
  const map = value as Record<string, unknown>;
  if (typeof map.saved !== "bigint" && typeof map.saved !== "number") {
    throw new Error("summary field saved is not an integer");
  }
  return {
    on_time: integer(map.on_time, "on_time"),
    late: integer(map.late, "late"),
    missed: integer(map.missed, "missed"),
    saved: String(map.saved),
    circles_completed: integer(map.circles_completed, "circles_completed"),
    circles_defaulted: integer(map.circles_defaulted, "circles_defaulted"),
  };
}

export class StellarRecordRpc implements RecordRpc {
  private readonly server: rpc.Server;
  private readonly contract: Contract;
  private readonly source: Account;
  private readonly networkPassphrase: string;

  constructor(config: Config) {
    this.server = new rpc.Server(config.STELLAR_RPC_URL);
    this.contract = new Contract(config.RECORD_CONTRACT_ID);
    // Simulation needs a source account but neither a balance nor a signature.
    this.source = new Account(Keypair.random().publicKey(), "0");
    this.networkPassphrase = config.STELLAR_NETWORK_PASSPHRASE;
  }

  getEvents(request: rpc.Api.GetEventsRequest): Promise<rpc.Api.GetEventsResponse> {
    return this.server.getEvents(request);
  }

  async getSummary(member: string): Promise<SummaryResult> {
    try {
      const transaction = new TransactionBuilder(this.source, {
        fee: "100",
        networkPassphrase: this.networkPassphrase,
      })
        .addOperation(this.contract.call("summary", nativeToScVal(member, { type: "address" })))
        .setTimeout(30)
        .build();

      const simulation = await this.server.simulateTransaction(transaction);
      if (rpc.Api.isSimulationError(simulation) || !simulation.result) {
        throw new Error("summary simulation failed");
      }
      return {
        summary: summaryFrom(scValToNative(simulation.result.retval)),
        ledger: simulation.latestLedger,
      };
    } catch {
      throw AppError.upstreamUnavailable("Stellar RPC did not answer");
    }
  }
}
