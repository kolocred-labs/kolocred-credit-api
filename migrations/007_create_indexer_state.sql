CREATE TABLE indexer_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  cursor TEXT,
  last_ledger BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO indexer_state (id) VALUES (1);
