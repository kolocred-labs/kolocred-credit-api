import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";

const valid = {
  STELLAR_NETWORK: "testnet",
  STELLAR_RPC_URL: "https://soroban-testnet.stellar.org",
  STELLAR_NETWORK_PASSPHRASE: "Test SDF Network ; September 2015",
  DATABASE_URL: "postgres://kolocred:kolocred@localhost:5432/kolocred_test",
  RECORD_CONTRACT_ID: "CAI2VB76BII74XDNHOM7JC6BKRFJ5C24VL7H66F5BGB7NXF7RTL4PNP4",
  INDEX_START_LEDGER: "6072790",
  AUTH_SIGNING_SECRET: Keypair.random().secret(),
  AUTH_HOME_DOMAIN: "api.kolocred.test",
  JWT_SECRET: "test-secret-that-is-at-least-32-characters",
};

describe("loadConfig", () => {
  it("accepts a valid environment and applies defaults", () => {
    const config = loadConfig(valid);
    expect(config).toEqual({
      ...valid,
      INDEX_START_LEDGER: 6072790,
      PORT: 8080,
      LOG_LEVEL: "info",
      TOKEN_TTL_SECS: 3600,
      CONSENT_MAX_DAYS: 365,
      INDEX_POLL_SECS: 10,
      CORS_ORIGINS: [],
    });
  });

  it("reads PORT and LOG_LEVEL when given", () => {
    const config = loadConfig({ ...valid, PORT: "3000", LOG_LEVEL: "debug" });
    expect(config.PORT).toBe(3000);
    expect(config.LOG_LEVEL).toBe("debug");
  });

  it("reads the M2 numeric settings when given", () => {
    const config = loadConfig({
      ...valid,
      TOKEN_TTL_SECS: "60",
      CONSENT_MAX_DAYS: "30",
      INDEX_POLL_SECS: "2",
    });
    expect(config.TOKEN_TTL_SECS).toBe(60);
    expect(config.CONSENT_MAX_DAYS).toBe(30);
    expect(config.INDEX_POLL_SECS).toBe(2);
  });

  it("lists every invalid variable at once", () => {
    try {
      loadConfig({ STELLAR_NETWORK: "devnet", STELLAR_RPC_URL: "http://rpc.example" });
      expect.unreachable("loadConfig should throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      const issues = (error as ConfigError).issues.join("\n");
      expect(issues).toContain("STELLAR_NETWORK");
      expect(issues).toContain("STELLAR_RPC_URL");
      expect(issues).toContain("STELLAR_NETWORK_PASSPHRASE");
    }
  });

  it("rejects a port outside 1-65535", () => {
    expect(() => loadConfig({ ...valid, PORT: "70000" })).toThrow(ConfigError);
  });

  it("rejects a JWT secret shorter than 32 characters", () => {
    expect(() => loadConfig({ ...valid, JWT_SECRET: "too-short" })).toThrow(ConfigError);
  });

  it("rejects an invalid signing secret", () => {
    expect(() => loadConfig({ ...valid, AUTH_SIGNING_SECRET: "S-nope" })).toThrow(ConfigError);
    expect(() => loadConfig({ ...valid, AUTH_SIGNING_SECRET: Keypair.random().publicKey() })).toThrow(
      ConfigError,
    );
  });

  it("rejects an invalid record contract id", () => {
    expect(() => loadConfig({ ...valid, RECORD_CONTRACT_ID: "CAI2-not-a-contract" })).toThrow(
      ConfigError,
    );
    expect(() =>
      loadConfig({ ...valid, RECORD_CONTRACT_ID: Keypair.random().publicKey() }),
    ).toThrow(ConfigError);
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => loadConfig({ ...valid, DATABASE_URL: "" })).toThrow(ConfigError);
  });

  it("parses comma-separated exact CORS_ORIGINS", () => {
    const config = loadConfig({
      ...valid,
      CORS_ORIGINS: "https://kolocred-app.vercel.app, http://localhost:3000",
    });
    expect(config.CORS_ORIGINS).toEqual([
      "https://kolocred-app.vercel.app",
      "http://localhost:3000",
    ]);
  });

  it("rejects wildcards and non-origin paths in CORS_ORIGINS", () => {
    expect(() => loadConfig({ ...valid, CORS_ORIGINS: "*" })).toThrow(ConfigError);
    expect(() =>
      loadConfig({ ...valid, CORS_ORIGINS: "https://*.kolocred.test" }),
    ).toThrow(ConfigError);
    expect(() =>
      loadConfig({ ...valid, CORS_ORIGINS: "https://kolocred-app.vercel.app/" }),
    ).toThrow(ConfigError);
    expect(() =>
      loadConfig({ ...valid, CORS_ORIGINS: "https://kolocred-app.vercel.app/path" }),
    ).toThrow(ConfigError);
    expect(() => loadConfig({ ...valid, CORS_ORIGINS: "not-a-url" })).toThrow(ConfigError);
  });
});
