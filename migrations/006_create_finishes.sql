CREATE TABLE finishes (
  circle TEXT NOT NULL REFERENCES circles (circle),
  member TEXT NOT NULL,
  defaulted BOOLEAN NOT NULL,
  ledger BIGINT NOT NULL,
  tx_hash TEXT NOT NULL,
  event_index TEXT NOT NULL,
  UNIQUE (circle, member),
  UNIQUE (tx_hash, event_index)
);
