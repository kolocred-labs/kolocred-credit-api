export type Outcome = "on_time" | "late" | "missed";

export interface LenderRow {
  address: string;
  name: string;
  added_at: Date;
}

export interface ConsentRow {
  id: string;
  member: string;
  lender: string;
  scope: string;
  expires_at: Date;
  nonce: string;
  message: string;
  signature: string;
  created_at: Date;
  revoked_at: Date | null;
}

export interface NewConsent {
  id: string;
  member: string;
  lender: string;
  scope: string;
  expiresAt: Date;
  nonce: string;
  message: string;
  signature: string;
}

export interface AccessLogRow {
  id: string;
  member: string;
  lender: string;
  route: string;
  allowed: boolean;
  reason: string | null;
  at: Date;
}

export interface NewAccessLog {
  member: string;
  lender: string;
  route: string;
  allowed: boolean;
  reason: string | null;
}

export interface EntryRow {
  circle: string;
  round: number;
  outcome: Outcome;
  amount: string;
  ledger: number;
  tx_hash: string;
}

export interface FinishedCircleRow {
  circle: string;
  defaulted: boolean;
  ledger: number;
  tx_hash: string;
}

export interface LedgerCursor {
  ledger: number;
  eventIndex: string;
}

export interface PageResult<T> {
  items: T[];
  nextCursor: string | null;
}

export interface IndexerStateRow {
  cursor: string | null;
  last_ledger: number | null;
}

interface IndexedEventBase {
  ledger: number;
  txHash: string;
  eventIndex: string;
}

export interface CircleRegisteredEvent extends IndexedEventBase {
  kind: "circle_registered";
  circle: string;
}

export interface LoggedEvent extends IndexedEventBase {
  kind: "logged";
  circle: string;
  member: string;
  round: number;
  outcome: Outcome;
  amount: string;
}

export interface FinishedEvent extends IndexedEventBase {
  kind: "finished";
  circle: string;
  member: string;
  defaulted: boolean;
}

export type IndexedEvent = CircleRegisteredEvent | LoggedEvent | FinishedEvent;
