import { Keypair, StrKey } from "@stellar/stellar-sdk";
import { z } from "zod";

/**
 * Service configuration, read once from the environment at start-up.
 * Variables are documented in docs/API.md ("Configuration") and .env.example.
 */
function parseCorsOrigins(raw: string | undefined, ctx: z.RefinementCtx): string[] {
  if (raw === undefined || raw.trim() === "") {
    return [];
  }
  const origins: string[] = [];
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (trimmed.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "must not contain empty origins",
      });
      return z.NEVER;
    }
    if (trimmed.includes("*")) {
      ctx.addIssue({
        code: "custom",
        message: `wildcards are not allowed in origin "${trimmed}"`,
      });
      return z.NEVER;
    }
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      ctx.addIssue({
        code: "custom",
        message: `invalid origin "${trimmed}"`,
      });
      return z.NEVER;
    }
    if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || parsed.origin !== trimmed) {
      ctx.addIssue({
        code: "custom",
        message: `origin "${trimmed}" must be an exact http(s) origin without path, query or trailing slash`,
      });
      return z.NEVER;
    }
    origins.push(parsed.origin);
  }
  return origins;
}

const ConfigSchema = z.object({
  STELLAR_NETWORK: z.enum(["testnet", "mainnet"]),
  STELLAR_RPC_URL: z.url({ protocol: /^https$/, error: "must be an https URL" }),
  STELLAR_NETWORK_PASSPHRASE: z.string().min(1, "must not be empty"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
  DATABASE_URL: z.string().min(1, "must not be empty"),
  RECORD_CONTRACT_ID: z
    .string()
    .refine((value) => StrKey.isValidContract(value), "must be a valid C... contract id"),
  INDEX_START_LEDGER: z.coerce.number().int().min(1),
  AUTH_SIGNING_SECRET: z.string().refine((value) => {
    if (!value.startsWith("S")) {
      return false;
    }
    try {
      Keypair.fromSecret(value);
      return true;
    } catch {
      return false;
    }
  }, "must be a valid S... secret key"),
  AUTH_HOME_DOMAIN: z.string().min(1, "must not be empty"),
  JWT_SECRET: z.string().min(32, "must be at least 32 characters"),
  TOKEN_TTL_SECS: z.coerce.number().int().positive().default(3600),
  CONSENT_MAX_DAYS: z.coerce.number().int().positive().default(365),
  INDEX_POLL_SECS: z.coerce.number().int().positive().default(10),
  CORS_ORIGINS: z.string().optional().transform(parseCorsOrigins),
});

export type Config = z.infer<typeof ConfigSchema>;

/** Thrown when the environment is invalid; lists every problem at once. */
export class ConfigError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid configuration:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
    this.name = "ConfigError";
    this.issues = issues;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
    );
  }
  return result.data;
}
