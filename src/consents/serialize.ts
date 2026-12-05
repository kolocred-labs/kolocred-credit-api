import type { ConsentRow } from "../db/types.js";

function iso(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export interface ConsentResponse {
  id: string;
  member: string;
  lender: string;
  scope: string;
  expires_at: string;
  nonce: string;
  message: string;
  signature: string;
  created_at: string;
  revoked_at: string | null;
}

export function serializeConsent(row: ConsentRow): ConsentResponse {
  return {
    id: row.id,
    member: row.member,
    lender: row.lender,
    scope: row.scope,
    expires_at: iso(row.expires_at),
    nonce: row.nonce,
    message: row.message,
    signature: row.signature,
    created_at: iso(row.created_at),
    revoked_at: row.revoked_at ? iso(row.revoked_at) : null,
  };
}
