CREATE TABLE entries (
  circle TEXT NOT NULL REFERENCES circles (circle),
  member TEXT NOT NULL,
  round INTEGER NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('on_time', 'late', 'missed')),
  amount NUMERIC NOT NULL,
  ledger BIGINT NOT NULL,
  tx_hash TEXT NOT NULL,
  event_index TEXT NOT NULL,
  UNIQUE (circle, member, round),
  UNIQUE (tx_hash, event_index)
);
