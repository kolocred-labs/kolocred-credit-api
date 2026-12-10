import { Pool, types, type QueryResultRow } from "pg";
import type {
  AccessLogRow,
  ConsentRow,
  EntryRow,
  FinishedCircleRow,
  IndexedEvent,
  IndexerStateRow,
  LenderRow,
  MemberNetwork,
  NewAccessLog,
  NewConsent,
} from "./types.js";

/** The database operations the service needs; tests can pass a real or fake one. */
export interface CreditDb {
  isLender(address: string): Promise<boolean>;
  addLender(address: string, name: string): Promise<LenderRow>;
  insertConsent(input: NewConsent): Promise<ConsentRow>;
  listConsentsForMember(member: string): Promise<ConsentRow[]>;
  listActiveConsentsForLender(lender: string): Promise<ConsentRow[]>;
  findActiveConsent(member: string, lender: string): Promise<ConsentRow | null>;
  logAccess(entry: NewAccessLog): Promise<void>;
  listAccessLog(member: string, before?: number): Promise<AccessLogRow[]>;
  getIndexerState(): Promise<IndexerStateRow>;
  getHistory(member: string, upto: number): Promise<EntryRow[]>;
  getFinishedCircles(member: string, upto: number): Promise<FinishedCircleRow[]>;
  getNetworkStats(member: string, upto: number): Promise<MemberNetwork>;
  applyEvents(events: IndexedEvent[], cursor: string, latestLedger: number): Promise<void>;
  close(): Promise<void>;
}

// BIGINT columns (ledgers and access-log ids) are safe as JavaScript numbers here.
types.setTypeParser(types.builtins.INT8, (value) => Number(value));

const consentColumns = `
  id, member, lender, scope, expires_at, nonce, message, signature, created_at, revoked_at
`;

export class PgCreditDb implements CreditDb {
  readonly pool: Pool;

  constructor(connectionString: string, options: { max?: number } = {}) {
    this.pool = new Pool({
      connectionString,
      max: options.max ?? 10,
    });
  }

  async query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
    const result = await this.pool.query<T>(text, params);
    return result.rows;
  }

  async isLender(address: string): Promise<boolean> {
    const rows = await this.query<{ exists: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM lenders WHERE address = $1) AS exists",
      [address],
    );
    return rows[0]?.exists ?? false;
  }

  async addLender(address: string, name: string): Promise<LenderRow> {
    const rows = await this.query<LenderRow>(
      `INSERT INTO lenders (address, name) VALUES ($1, $2)
       ON CONFLICT (address) DO UPDATE SET name = EXCLUDED.name
       RETURNING address, name, added_at`,
      [address, name],
    );
    const row = rows[0];
    if (!row) {
      throw new Error("lender insert returned no row");
    }
    return row;
  }

  async insertConsent(input: NewConsent): Promise<ConsentRow> {
    const rows = await this.query<ConsentRow>(
      `INSERT INTO consents
         (id, member, lender, scope, expires_at, nonce, message, signature)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING ${consentColumns}`,
      [
        input.id,
        input.member,
        input.lender,
        input.scope,
        input.expiresAt,
        input.nonce,
        input.message,
        input.signature,
      ],
    );
    const row = rows[0];
    if (!row) {
      throw new Error("consent insert returned no row");
    }
    return row;
  }

  async listConsentsForMember(member: string): Promise<ConsentRow[]> {
    return this.query<ConsentRow>(
      `SELECT ${consentColumns} FROM consents
       WHERE member = $1
       ORDER BY created_at DESC, id DESC`,
      [member],
    );
  }

  async listActiveConsentsForLender(lender: string): Promise<ConsentRow[]> {
    return this.query<ConsentRow>(
      `SELECT ${consentColumns} FROM consents
       WHERE lender = $1 AND revoked_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC, id DESC`,
      [lender],
    );
  }

  async findActiveConsent(member: string, lender: string): Promise<ConsentRow | null> {
    const rows = await this.query<ConsentRow>(
      `SELECT ${consentColumns} FROM consents
       WHERE member = $1 AND lender = $2 AND revoked_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [member, lender],
    );
    return rows[0] ?? null;
  }

  async logAccess(entry: NewAccessLog): Promise<void> {
    await this.query(
      `INSERT INTO access_log (member, lender, route, allowed, reason)
       VALUES ($1, $2, $3, $4, $5)`,
      [entry.member, entry.lender, entry.route, entry.allowed, entry.reason],
    );
  }

  async listAccessLog(member: string, before?: number): Promise<AccessLogRow[]> {
    if (before === undefined) {
      return this.query<AccessLogRow>(
        `SELECT id, member, lender, route, allowed, reason, at FROM access_log
         WHERE member = $1
         ORDER BY id DESC
         LIMIT 100`,
        [member],
      );
    }
    return this.query<AccessLogRow>(
      `SELECT id, member, lender, route, allowed, reason, at FROM access_log
       WHERE member = $1 AND id < $2
       ORDER BY id DESC
       LIMIT 100`,
      [member, before],
    );
  }

  async getIndexerState(): Promise<IndexerStateRow> {
    const rows = await this.query<IndexerStateRow>(
      "SELECT cursor, last_ledger FROM indexer_state WHERE id = 1",
    );
    return rows[0] ?? { cursor: null, last_ledger: null };
  }

  async getHistory(member: string, upto: number): Promise<EntryRow[]> {
    return this.query<EntryRow>(
      `SELECT circle, round, outcome, amount::text AS amount, ledger, tx_hash FROM entries
       WHERE member = $1 AND ledger <= $2
       ORDER BY ledger DESC, event_index DESC`,
      [member, upto],
    );
  }

  async getFinishedCircles(member: string, upto: number): Promise<FinishedCircleRow[]> {
    return this.query<FinishedCircleRow>(
      `SELECT circle, defaulted, ledger, tx_hash FROM finishes
       WHERE member = $1 AND ledger <= $2
       ORDER BY ledger DESC, event_index DESC`,
      [member, upto],
    );
  }

  async getNetworkStats(member: string, upto: number): Promise<MemberNetwork> {
    const rows = await this.query<{ co_members: number; co_member_circles_median: number }>(
      `WITH member_circles AS (
         SELECT DISTINCT circle
         FROM entries
         WHERE member = $1 AND ledger <= $2
       ),
       co_members AS (
         SELECT DISTINCT e.member
         FROM entries e
         JOIN member_circles mc ON mc.circle = e.circle
         WHERE e.member <> $1 AND e.ledger <= $2
       ),
       co_member_counts AS (
         SELECT cm.member, COUNT(DISTINCT e.circle)::double precision AS circle_count
         FROM co_members cm
         JOIN entries e ON e.member = cm.member AND e.ledger <= $2
         GROUP BY cm.member
       )
       SELECT
         COUNT(*)::int AS co_members,
         COALESCE(
           PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY circle_count),
           0
         )::double precision AS co_member_circles_median
       FROM co_member_counts`,
      [member, upto],
    );
    const row = rows[0];
    return {
      co_members: row?.co_members ?? 0,
      co_member_circles_median: row?.co_member_circles_median ?? 0,
    };
  }

  async applyEvents(events: IndexedEvent[], cursor: string, latestLedger: number): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");

      const circles = events.filter((event) => event.kind === "circle_registered");
      const entries = events.filter((event) => event.kind === "logged");
      const finishes = events.filter((event) => event.kind === "finished");

      for (const event of circles) {
        await client.query(
          `INSERT INTO circles (circle, ledger, tx_hash) VALUES ($1, $2, $3)
           ON CONFLICT (circle) DO NOTHING`,
          [event.circle, event.ledger, event.txHash],
        );
      }
      for (const event of entries) {
        await client.query(
          `INSERT INTO entries
             (circle, member, round, outcome, amount, ledger, tx_hash, event_index)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT DO NOTHING`,
          [
            event.circle,
            event.member,
            event.round,
            event.outcome,
            event.amount,
            event.ledger,
            event.txHash,
            event.eventIndex,
          ],
        );
      }
      for (const event of finishes) {
        await client.query(
          `INSERT INTO finishes (circle, member, defaulted, ledger, tx_hash, event_index)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT DO NOTHING`,
          [event.circle, event.member, event.defaulted, event.ledger, event.txHash, event.eventIndex],
        );
      }

      const lastProcessed = events.reduce((max, event) => Math.max(max, event.ledger), 0);
      const lastLedger = events.length === 0 ? latestLedger : lastProcessed;
      await client.query(
        `INSERT INTO indexer_state (id, cursor, last_ledger, updated_at)
         VALUES (1, $1, $2, now())
         ON CONFLICT (id) DO UPDATE
           SET cursor = EXCLUDED.cursor,
               last_ledger = EXCLUDED.last_ledger,
               updated_at = now()`,
        [cursor, lastLedger],
      );

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

