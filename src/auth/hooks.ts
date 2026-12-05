import type { preHandlerAsyncHookHandler } from "fastify";
import type { Config } from "../config.js";
import type { CreditDb } from "../db/index.js";
import { AppError, isConnectionError } from "../errors.js";
import { verifyToken } from "./tokens.js";
import "./types.js";

const bearerPrefix = "Bearer ";

export interface AuthHooks {
  authenticate: preHandlerAsyncHookHandler;
  requireLender: preHandlerAsyncHookHandler;
}

export function createAuthHooks(config: Config, db: CreditDb): AuthHooks {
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

  return { authenticate, requireLender };
}
