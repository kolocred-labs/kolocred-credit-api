import { StrKey } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import type { Config } from "../config.js";
import { AppError } from "../errors.js";
import { createSep10 } from "./sep10.js";
import { issueToken } from "./tokens.js";

const challengeResponse = {
  200: {
    type: "object",
    required: ["transaction", "network_passphrase"],
    additionalProperties: false,
    properties: {
      transaction: { type: "string" },
      network_passphrase: { type: "string" },
    },
  },
} as const;

const tokenResponse = {
  200: {
    type: "object",
    required: ["token", "expires_at"],
    additionalProperties: false,
    properties: {
      token: { type: "string" },
      expires_at: { type: "string" },
    },
  },
} as const;

export function registerAuthRoutes(app: FastifyInstance, config: Config): void {
  const sep10 = createSep10(config);

  app.get(
    "/auth",
    {
      schema: {
        querystring: {
          type: "object",
          required: ["account"],
          additionalProperties: false,
          properties: { account: { type: "string" } },
        },
        response: challengeResponse,
      },
    },
    (request) => {
      const { account } = request.query as { account: string };
      if (!StrKey.isValidEd25519PublicKey(account)) {
        throw AppError.invalidParams("account must be a valid G... address");
      }
      return {
        transaction: sep10.challenge(account),
        network_passphrase: config.STELLAR_NETWORK_PASSPHRASE,
      };
    },
  );

  app.post(
    "/auth",
    {
      schema: {
        body: {
          type: "object",
          required: ["transaction"],
          additionalProperties: false,
          properties: { transaction: { type: "string", minLength: 1 } },
        },
        response: tokenResponse,
      },
    },
    async (request) => {
      const { transaction } = request.body as { transaction: string };
      let account: string;
      try {
        account = sep10.verify(transaction);
      } catch {
        throw AppError.unauthorized("SEP-10 challenge does not verify");
      }
      return issueToken(config.JWT_SECRET, account, config.TOKEN_TTL_SECS);
    },
  );
}
