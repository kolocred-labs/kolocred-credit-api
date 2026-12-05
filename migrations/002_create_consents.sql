CREATE TABLE consents (
  id UUID PRIMARY KEY,
  member TEXT NOT NULL,
  lender TEXT NOT NULL REFERENCES lenders (address),
  scope TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  nonce TEXT NOT NULL,
  message TEXT NOT NULL,
  signature TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at TIMESTAMPTZ,
  UNIQUE (member, nonce)
);

CREATE INDEX consents_lender_member_idx ON consents (lender, member);
