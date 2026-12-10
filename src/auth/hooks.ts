import type { preHandlerAsyncHookHandler } from "fastify";
import type { Config } from "../config.js";
import type { CreditDb } from "../db/index.js";
import { AppError, isConnectionError } from "../errors.js";
import { verifyToken } from "./tokens.js";
import "./types.js";

const bearerPrefix = "Bearer ";
const RATE_LIMIT_WINDOW_MS = 60_000;

export interface AuthHooks {
  authenticate: preHandlerAsyncHookHandler;
  requireLender: preHandlerAsyncHookHandler;
}

class LenderRateLimiter {
  private readonly windows = new Map<string, number[]>();

  constructor(
    private readonly limitPerMinute: number,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /**
   * Record one request for a lender address.
   * Returns null when allowed, or the positive integer Retry-After seconds when over limit.
   */
  consume(lenderAddress: string): number | null {
    const current = this.now();
    const cutoff = current - RATE_LIMIT_WINDOW_MS;
    const timestamps = this.windows.get(lenderAddress) ?? [];
    const active = timestamps.filter((ts) => ts > cutoff);

    if (active.length >= this.limitPerMinute) {
      this.windows.set(lenderAddress, active);
      const oldest = active[0] ?? current;
      return Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - current) / 1000));
    }

    active.push(current);
    this.windows.set(lenderAddress, active);
    return null;
  }
}

export function createAuthHooks(config: Config, db: CreditDb): AuthHooks {
  const rateLimiter = new LenderRateLimiter(config.RATE_LIMIT_PER_MINUTE);

  const authenticate: preHandlerAsyncHookHandler = async (request, reply) => {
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

    if (isLender) {
      const retryAfter = rateLimiter.consume(account);
      if (retryAfter !== null) {
        reply.header("retry-after", String(retryAfter));
        throw AppError.rateLimited();
      }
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

  return { authenticate, requireLender };
}
