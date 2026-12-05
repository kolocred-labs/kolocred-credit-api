import { createHash } from "node:crypto";
import { Keypair } from "@stellar/stellar-sdk";
import type { Config } from "../config.js";

export const CONSENT_SCOPE = "summary";
const SIGNED_MESSAGE_PREFIX = "Stellar Signed Message:\n";
const noncePattern = /^[0-9a-fA-F]{32}$/;

export interface ConsentFields {
  member: string;
  lender: string;
  expiresAt: Date;
  nonce: string;
}

/** RFC 3339 in UTC with seconds precision, as the message format requires. */
export function formatConsentTime(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function isValidNonce(nonce: string): boolean {
  return noncePattern.test(nonce);
}

export function buildConsentMessage(config: Config, fields: ConsentFields): string {
  return [
    "KoloCred consent v1",
    `network: ${config.STELLAR_NETWORK_PASSPHRASE}`,
    `member: ${fields.member}`,
    `lender: ${fields.lender}`,
    `scope: ${CONSENT_SCOPE}`,
    `expires_at: ${formatConsentTime(fields.expiresAt)}`,
    `nonce: ${fields.nonce}`,
  ].join("\n");
}

/** Verify a base64 SEP-53 signature over the message. */
export function verifyConsentSignature(
  member: string,
  message: string,
  signatureBase64: string,
): boolean {
  const signature = Buffer.from(signatureBase64, "base64");
  if (signature.length !== 64) {
    return false;
  }
  const digest = createHash("sha256")
    .update(`${SIGNED_MESSAGE_PREFIX}${message}`, "utf8")
    .digest();
  try {
    return Keypair.fromPublicKey(member).verify(digest, signature);
  } catch {
    return false;
  }
}

/** The signature a member's wallet produces for this message. */
export function signConsentMessage(keypair: Keypair, message: string): string {
  const digest = createHash("sha256")
    .update(`${SIGNED_MESSAGE_PREFIX}${message}`, "utf8")
    .digest();
  return Buffer.from(keypair.sign(digest)).toString("base64");
}
