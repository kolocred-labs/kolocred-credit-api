import { createHash } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";

export const GENESIS_PREV_HASH = "0".repeat(64);

export interface CanonicalAccessLogFields {
  member: string;
  lender: string;
  route: string;
  allowed: boolean;
  reason: string | null;
  at: Date | string;
  prevHash: string;
}

export function formatAccessLogTimestamp(at: Date | string): string {
  const date = typeof at === "string" ? new Date(at) : at;
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function canonicalAccessLogPayload(fields: CanonicalAccessLogFields): string {
  return [
    "KoloCred access-log v1",
    `member:${fields.member}`,
    `lender:${fields.lender}`,
    `route:${fields.route}`,
    `allowed:${fields.allowed ? "true" : "false"}`,
    `reason:${fields.reason ?? ""}`,
    `at:${formatAccessLogTimestamp(fields.at)}`,
    `prev_hash:${fields.prevHash}`,
  ].join("\n");
}

export function hashAccessLogEntry(fields: CanonicalAccessLogFields): string {
  return createHash("sha256").update(canonicalAccessLogPayload(fields), "utf8").digest("hex");
}

export function signAccessLogHash(hashHex: string, signingSecret: string): string {
  const keypair = Keypair.fromSecret(signingSecret);
  return Buffer.from(keypair.sign(Buffer.from(hashHex, "hex"))).toString("base64");
}

export function verifyAccessLogSignature(
  hashHex: string,
  signatureBase64: string,
  publicKey: string,
): boolean {
  try {
    const keypair = Keypair.fromPublicKey(publicKey);
    return keypair.verify(Buffer.from(hashHex, "hex"), Buffer.from(signatureBase64, "base64"));
  } catch {
    return false;
  }
}

export interface VerifiableAccessLogEntry {
  id: number | string;
  member?: string;
  lender: string;
  route: string;
  allowed: boolean;
  reason: string | null;
  at: Date | string;
  prev_hash: string | null;
  hash: string | null;
  signature: string | null;
}

export interface VerificationResult {
  ok: boolean;
  checked: number;
  unsignedCount: number;
  chainStartId: number | null;
  error?: string;
  failedEntryId?: number;
}

/**
 * Verify a member's access-log entries (accepted in any order; sorted by id ASC internally).
 * Legacy unsigned rows (all three crypto fields null) are allowed before the chain begins.
 */
export function verifyAccessLogChain(
  member: string,
  entries: VerifiableAccessLogEntry[],
  servicePublicKey: string,
): VerificationResult {
  const sorted = [...entries].sort((a, b) => Number(a.id) - Number(b.id));
  let unsignedCount = 0;
  let chainStartId: number | null = null;
  let expectedPrevHash = GENESIS_PREV_HASH;
  let checked = 0;

  for (const entry of sorted) {
    const id = Number(entry.id);
    const isUnsigned =
      entry.prev_hash === null && entry.hash === null && entry.signature === null;

    if (isUnsigned) {
      if (chainStartId !== null) {
        return {
          ok: false,
          checked,
          unsignedCount,
          chainStartId,
          failedEntryId: id,
          error: `Entry #${String(id)} is unsigned after signed chain started at #${String(chainStartId)}`,
        };
      }
      unsignedCount += 1;
      continue;
    }

    if (entry.prev_hash === null || entry.hash === null || entry.signature === null) {
      return {
        ok: false,
        checked,
        unsignedCount,
        chainStartId,
        failedEntryId: id,
        error: `Entry #${String(id)} has incomplete signature fields`,
      };
    }

    if (chainStartId === null) {
      chainStartId = id;
    }

    if (entry.prev_hash !== expectedPrevHash) {
      return {
        ok: false,
        checked,
        unsignedCount,
        chainStartId,
        failedEntryId: id,
        error: `Entry #${String(id)} prev_hash mismatch (possible deleted or reordered entry)`,
      };
    }

    const recomputed = hashAccessLogEntry({
      member: entry.member ?? member,
      lender: entry.lender,
      route: entry.route,
      allowed: entry.allowed,
      reason: entry.reason,
      at: entry.at,
      prevHash: entry.prev_hash,
    });

    if (recomputed !== entry.hash) {
      return {
        ok: false,
        checked,
        unsignedCount,
        chainStartId,
        failedEntryId: id,
        error: `Entry #${String(id)} hash mismatch (entry content was edited)`,
      };
    }

    if (!verifyAccessLogSignature(entry.hash, entry.signature, servicePublicKey)) {
      return {
        ok: false,
        checked,
        unsignedCount,
        chainStartId,
        failedEntryId: id,
        error: `Entry #${String(id)} signature verification failed`,
      };
    }

    expectedPrevHash = entry.hash;
    checked += 1;
  }

  return { ok: true, checked, unsignedCount, chainStartId };
}
