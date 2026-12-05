CREATE TABLE access_log (
  id BIGSERIAL PRIMARY KEY,
  member TEXT NOT NULL,
  lender TEXT NOT NULL,
  route TEXT NOT NULL,
  allowed BOOLEAN NOT NULL,
  reason TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX access_log_member_id_idx ON access_log (member, id DESC);
