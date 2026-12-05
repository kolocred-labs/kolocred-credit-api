import { Keypair, TransactionBuilder } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import { loadConfig, type Config } from "../../src/config.js";
import { issueToken } from "../../src/auth/tokens.js";

export const signingKeypair = Keypair.random();
export const homeDomain = "api.kolocred.test";
export const networkPassphrase = "Test SDF Network ; September 2015";

export function testConfig(overrides: Record<string, string> = {}): Config {
  return loadConfig({
    STELLAR_NETWORK: "testnet",
    STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
    STELLAR_NETWORK_PASSPHRASE: networkPassphrase,
    DATABASE_URL: "postgres://kolocred:kolocred@localhost:5432/kolocred_test",
    RECORD_CONTRACT_ID: "CAI2VB76BII74XDNHOM7JC6BKRFJ5C24VL7H66F5BGB7NXF7RTL4PNP4",
    INDEX_START_LEDGER: "6072790",
    AUTH_SIGNING_SECRET: signingKeypair.secret(),
    AUTH_HOME_DOMAIN: homeDomain,
    JWT_SECRET: "test-secret-that-is-at-least-32-characters",
    ...overrides,
  });
}

/** Fetch a challenge and sign it as the client, returning the base64 envelope. */
export async function signChallenge(app: FastifyInstance, client: Keypair): Promise<string> {
  const response = await app.inject({
    method: "GET",
    url: `/auth?account=${client.publicKey()}`,
  });
  if (response.statusCode !== 200) {
    throw new Error(`challenge failed: ${response.body}`);
  }
  const { transaction } = response.json<{ transaction: string }>();
  const tx = TransactionBuilder.fromXdr(transaction, networkPassphrase);
  tx.sign(client);
  return tx.toEnvelope().toXdr("base64");
}

export function tokenFor(config: Config, account: string): Promise<string> {
  return issueToken(config.JWT_SECRET, account, config.TOKEN_TTL_SECS).then(({ token }) => token);
}
