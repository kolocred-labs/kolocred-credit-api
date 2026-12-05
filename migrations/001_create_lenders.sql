CREATE TABLE lenders (
  address TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
