import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";
const DEFAULT_CONTRACT_ID = "CAI2VB76BII74XDNHOM7JC6BKRFJ5C24VL7H66F5BGB7NXF7RTL4PNP4";
const DEFAULT_OUTPUT = "test/fixtures/rotation-events.json";
const PAGE_LIMIT = 1000;

interface RawEvent {
  type: string;
  ledger: number;
  ledgerClosedAt: string;
  contractId: string;
  id: string;
  operationIndex: number;
  transactionIndex: number;
  txHash: string;
  topic: string[];
  value: string;
}

interface RawGetEventsResult {
  events: RawEvent[];
  cursor: string;
  latestLedger: number;
  oldestLedger: number;
  latestLedgerCloseTime: string;
  oldestLedgerCloseTime: string;
}

interface JsonRpcResponse {
  result?: RawGetEventsResult;
  error?: { code: number; message: string };
}

interface CliOptions {
  startLedger: number;
  endLedger: number;
  contractId: string;
  rpcUrl: string;
  outputPath: string;
}

function parseLedger(value: string | undefined, name: string): number {
  if (!value || !/^\d+$/.test(value)) {
    throw new Error(`${name} must be a positive integer`);
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

function parseArgs(argv: string[]): CliOptions {
  const [startArg, endArg, outArg] = argv;
  if (!startArg || !endArg) {
    throw new Error(
      "usage: npx tsx scripts/record-events.ts <startLedger> <endLedger> [outputPath]",
    );
  }
  const startLedger = parseLedger(startArg, "startLedger");
  const endLedger = parseLedger(endArg, "endLedger");
  if (endLedger <= startLedger) {
    throw new Error("endLedger must be greater than startLedger (endLedger is exclusive)");
  }

  return {
    startLedger,
    endLedger,
    contractId: process.env.RECORD_CONTRACT_ID ?? DEFAULT_CONTRACT_ID,
    rpcUrl: process.env.STELLAR_RPC_URL ?? DEFAULT_RPC_URL,
    outputPath: resolve(outArg ?? DEFAULT_OUTPUT),
  };
}

async function fetchPage(
  rpcUrl: string,
  params: Record<string, unknown>,
): Promise<RawGetEventsResult> {
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "getEvents",
      params,
    }),
  });
  if (!response.ok) {
    throw new Error(`RPC HTTP ${String(response.status)}: ${await response.text()}`);
  }
  const payload = (await response.json()) as JsonRpcResponse;
  if (payload.error) {
    throw new Error(`RPC error ${String(payload.error.code)}: ${payload.error.message}`);
  }
  if (!payload.result) {
    throw new Error("RPC response missing result");
  }
  return payload.result;
}

async function main(): Promise<void> {
  try {
    process.loadEnvFile(".env");
  } catch {
    // No .env file: rely on environment variables and defaults.
  }

  const options = parseArgs(process.argv.slice(2));
  const filters = [{ type: "contract", contractIds: [options.contractId] }];

  const events: RawEvent[] = [];
  let cursor: string | undefined;
  let lastResult: RawGetEventsResult;

  for (;;) {
    const params: Record<string, unknown> = cursor
      ? {
          filters,
          endLedger: options.endLedger,
          pagination: { cursor, limit: PAGE_LIMIT },
        }
      : {
          startLedger: options.startLedger,
          endLedger: options.endLedger,
          filters,
          pagination: { limit: PAGE_LIMIT },
        };

    const page = await fetchPage(options.rpcUrl, params);
    lastResult = page;
    events.push(...page.events);

    if (page.events.length < PAGE_LIMIT || !page.cursor || page.cursor === cursor) {
      break;
    }
    cursor = page.cursor;
  }

  const output: RawGetEventsResult = {
    events,
    cursor: lastResult.cursor,
    latestLedger: lastResult.latestLedger,
    oldestLedger: lastResult.oldestLedger,
    latestLedgerCloseTime: lastResult.latestLedgerCloseTime,
    oldestLedgerCloseTime: lastResult.oldestLedgerCloseTime,
  };

  await mkdir(dirname(options.outputPath), { recursive: true });
  await writeFile(options.outputPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(
    `Recorded ${String(events.length)} events (ledgers ${String(options.startLedger)}..${String(options.endLedger - 1)}) to ${options.outputPath}`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
