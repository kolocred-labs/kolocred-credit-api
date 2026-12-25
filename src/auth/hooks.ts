import type { preHandlerAsyncHookHandler } from "fastify";
import type { Config } from "../config.js";
import type { CreditDb } from "../db/index.js";
import { AppError, isConnectionError } from "../errors.js";
import { verifyToken } from "./tokens.js";
import "./types.js";

const bearerPrefix = "Bearer ";
const rateLimitWindowMs = 60_000;
const maxTrackedLendersBeforePrune = 1000;

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export interface AuthHooks {
  authenticate: preHandlerAsyncHookHandler;
  requireLender: preHandlerAsyncHookHandler;
  rateLimitLender: preHandlerAsyncHookHandler;
}

export function createAuthHooks(config: Config, db: CreditDb): AuthHooks {
  const buckets = new Map<string, RateLimitBucket>();

  const authenticate: preHandlerAsyncHookHandler = async (request) => {
    const header = request.headers.authorization;
    if (!header?.startsWith(bearerPrefix)) {
      throw AppError.unauthorized();
    }

    let account: string;
    try {
      account = await verifyToken(config.JWT_SECRET, header.slice(bearerPrefix.length));
    } catch {
      throw AppError.unauthorized();
    }

    let isLender: boolean;
    try {
      isLender = await db.isLender(account);
    } catch (error) {
      if (isConnectionError(error)) {
        throw AppError.upstreamUnavailable("PostgreSQL did not answer");
      }
      throw error;
    }
    request.auth = { account, isLender };
  };

  const requireLender: preHandlerAsyncHookHandler = (request) => {
    if (!request.auth) {
      throw AppError.unauthorized();
    }
    if (!request.auth.isLender) {
      throw AppError.forbidden("This account is not a registered lender");
    }
    return Promise.resolve();
  };

  const rateLimitLender: preHandlerAsyncHookHandler = (request) => {
    const auth = request.auth;
    if (!auth?.isLender) {
      return Promise.resolve();
    }

    const now = Date.now();
    const existing = buckets.get(auth.account);
    if (!existing || now >= existing.resetAt) {
      if (buckets.size >= maxTrackedLendersBeforePrune) {
        for (const [account, bucket] of buckets) {
          if (now >= bucket.resetAt) {
            buckets.delete(account);
          }
        }
      }
      buckets.set(auth.account, { count: 1, resetAt: now + rateLimitWindowMs });
      return Promise.resolve();
    }

    if (existing.count >= config.RATE_LIMIT_PER_MINUTE) {
      const retryAfterSecs = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      throw AppError.rateLimited(retryAfterSecs);
    }

    existing.count += 1;
    return Promise.resolve();
  };

  return { authenticate, requireLender, rateLimitLender };
}
