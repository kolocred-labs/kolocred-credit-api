import { StrKey } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import type { AuthHooks } from "../auth/hooks.js";
import type { Config } from "../config.js";
import type { CreditDb } from "../db/index.js";
import type { LedgerCursor } from "../db/types.js";
import { AppError } from "../errors.js";
import type { RecordRpc } from "../rpc/client.js";

interface AddressParams {
  address: string;
}

interface SummaryQuery {
  history_before?: string;
  circles_before?: string;
}

interface AccessLogQuery {
  before?: string;
}

const cursorPattern = /^(\d+):([0-9A-Za-z_-]+)$/;

function parseLedgerCursor(raw: string | undefined, paramName: string): LedgerCursor | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const match = cursorPattern.exec(raw);
  if (!match) {
    throw AppError.invalidParams(`${paramName} must be a valid <ledger>:<event_index> cursor`);
  }
  const ledger = Number(match[1]);
  const eventIndex = match[2];
  if (!Number.isSafeInteger(ledger) || ledger < 0 || !eventIndex) {
    throw AppError.invalidParams(`${paramName} must be a valid <ledger>:<event_index> cursor`);
  }
  return { ledger, eventIndex };
}

function validateAddress(address: string): void {
  if (!StrKey.isValidEd25519PublicKey(address)) {
    throw AppError.invalidParams("address must be a valid G... address");
  }
}

function iso(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function registerMemberRoutes(
  app: FastifyInstance,
  config: Config,
  db: CreditDb,
  rpc: Pick<RecordRpc, "getSummary">,
  hooks: AuthHooks,
): void {
  app.get(
    "/members/:address/summary",
    {
      preHandler: hooks.authenticate,
      schema: {
        params: {
          type: "object",
          required: ["address"],
          additionalProperties: false,
          properties: { address: { type: "string" } },
        },
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: {
            history_before: { type: "string" },
            circles_before: { type: "string" },
          },
        },
      },
    },
    async (request) => {
      const auth = request.auth;
      if (!auth) {
        throw AppError.unauthorized();
      }
      const { address } = request.params as AddressParams;
      validateAddress(address);
      const query = request.query as SummaryQuery;
      const historyBefore = parseLedgerCursor(query.history_before, "history_before");
      const circlesBefore = parseLedgerCursor(query.circles_before, "circles_before");

      if (!auth.isLender && auth.account !== address) {
        throw AppError.forbidden("Members may only read their own record");
      }

      const consent = auth.isLender ? await db.findActiveConsent(address, auth.account) : null;
      if (auth.isLender) {
        if (!consent) {
          await db.logAccess({
            member: address,
            lender: auth.account,
            route: "summary",
            allowed: false,
            reason: "NO_CONSENT",
          });
          throw AppError.noConsent();
        }
        await db.logAccess({
          member: address,
          lender: auth.account,
          route: "summary",
          allowed: true,
          reason: null,
        });
      }

      let summary: Awaited<ReturnType<typeof rpc.getSummary>>;
      try {
        summary = await rpc.getSummary(address);
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }
        throw AppError.upstreamUnavailable("Stellar RPC did not answer");
      }
      const { summary: record, ledger } = summary;
      const [historyPage, circlesPage, indexer] = await Promise.all([
        db.getHistoryPage(address, ledger, historyBefore, 100),
        db.getFinishedCirclesPage(address, ledger, circlesBefore, 100),
        db.getIndexerState(),
      ]);

      return {
        member: address,
        summary: record,
        read_at_ledger: ledger,
        record_contract: config.RECORD_CONTRACT_ID,
        history: historyPage.items.map((entry) => ({
          circle: entry.circle,
          round: entry.round,
          outcome: entry.outcome,
          amount: entry.amount,
          ledger: entry.ledger,
          tx_hash: entry.tx_hash,
        })),
        circles: circlesPage.items.map((circle) => ({
          circle: circle.circle,
          finished: true,
          defaulted: circle.defaulted,
          ledger: circle.ledger,
          tx_hash: circle.tx_hash,
        })),
        next: {
          history: historyPage.nextCursor,
          circles: circlesPage.nextCursor,
        },
        indexed_to_ledger: indexer.last_ledger ?? 0,
        ...(consent
          ? { consent: { id: consent.id, message: consent.message, signature: consent.signature } }
          : {}),
      };
    },
  );

  app.get(
    "/members/:address/access-log",
    {
      preHandler: hooks.authenticate,
      schema: {
        params: {
          type: "object",
          required: ["address"],
          additionalProperties: false,
          properties: { address: { type: "string" } },
        },
        querystring: {
          type: "object",
          additionalProperties: false,
          properties: { before: { type: "string" } },
        },
      },
    },
    async (request) => {
      const auth = request.auth;
      if (!auth) {
        throw AppError.unauthorized();
      }
      const { address } = request.params as AddressParams;
      validateAddress(address);
      if (auth.account !== address) {
        throw AppError.forbidden("Members may only read their own access log");
      }

      const { before } = request.query as AccessLogQuery;
      let beforeId: number | undefined;
      if (before !== undefined) {
        beforeId = Number(before);
        if (!Number.isInteger(beforeId) || beforeId <= 0) {
          throw AppError.invalidParams("before must be a positive integer");
        }
      }

      const entries = await db.listAccessLog(address, beforeId);
      return {
        entries: entries.map((entry) => ({
          id: entry.id,
          lender: entry.lender,
          route: entry.route,
          allowed: entry.allowed,
          reason: entry.reason,
          at: iso(entry.at),
        })),
      };
    },
  );
}
