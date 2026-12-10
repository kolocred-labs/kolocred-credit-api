import { randomUUID } from "node:crypto";
import { StrKey } from "@stellar/stellar-sdk";
import type { FastifyInstance } from "fastify";
import type { AuthHooks } from "../auth/hooks.js";
import type { Config } from "../config.js";
import type { CreditDb } from "../db/index.js";
import { AppError } from "../errors.js";
import {
  buildConsentMessage,
  CONSENT_SCOPE,
  isValidNonce,
  verifyConsentSignature,
} from "./message.js";
import { serializeConsent } from "./serialize.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const nonceMessage = "nonce must be 32 hexadecimal characters";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ConsentIdParams {
  id: string;
}

interface ConsentBody {
  lender: string;
  expires_at: string;
  nonce: string;
  signature: string;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    String(error.code) === "23505"
  );
}

export function registerConsentRoutes(
  app: FastifyInstance,
  config: Config,
  db: CreditDb,
  hooks: AuthHooks,
): void {
  app.post(
    "/consents",
    {
      preHandler: hooks.authenticate,
      schema: {
        body: {
          type: "object",
          required: ["lender", "expires_at", "nonce", "signature"],
          additionalProperties: false,
          properties: {
            lender: { type: "string" },
            expires_at: { type: "string" },
            nonce: { type: "string" },
            signature: { type: "string" },
          },
        },
      },
    },
    async (request, reply) => {
      const auth = request.auth;
      if (!auth) {
        throw AppError.unauthorized();
      }
      const body = request.body as ConsentBody;

      if (!StrKey.isValidEd25519PublicKey(body.lender)) {
        throw AppError.invalidParams("lender must be a valid G... address");
      }
      if (!isValidNonce(body.nonce)) {
        throw AppError.invalidParams(nonceMessage);
      }
      const expiresAt = new Date(body.expires_at);
      if (Number.isNaN(expiresAt.getTime())) {
        throw AppError.invalidParams("expires_at must be an RFC 3339 time");
      }
      const now = Date.now();
      if (expiresAt.getTime() <= now) {
        throw AppError.invalidParams("expires_at must be in the future");
      }
      if (expiresAt.getTime() > now + config.CONSENT_MAX_DAYS * DAY_MS) {
        throw AppError.invalidParams(
          `expires_at must be at most ${String(config.CONSENT_MAX_DAYS)} days away`,
        );
      }
      if (!(await db.isLender(body.lender))) {
        throw AppError.invalidParams("lender is not registered");
      }

      const message = buildConsentMessage(config, {
        member: auth.account,
        lender: body.lender,
        expiresAt,
        nonce: body.nonce,
      });
      if (!verifyConsentSignature(auth.account, message, body.signature)) {
        throw AppError.invalidParams("signature does not verify");
      }

      try {
        const consent = await db.insertConsent({
          id: randomUUID(),
          member: auth.account,
          lender: body.lender,
          scope: CONSENT_SCOPE,
          expiresAt,
          nonce: body.nonce,
          message,
          signature: body.signature,
        });
        return await reply.code(201).send(serializeConsent(consent));
      } catch (error) {
        if (isUniqueViolation(error)) {
          throw AppError.conflict("A consent with this nonce already exists");
        }
        throw error;
      }
    },
  );

  app.get(
    "/consents",
    { preHandler: hooks.authenticate },
    async (request) => {
      const auth = request.auth;
      if (!auth) {
        throw AppError.unauthorized();
      }
      const consents = await db.listConsentsForMember(auth.account);
      return { consents: consents.map(serializeConsent) };
    },
  );

  app.get(
    "/lender/consents",
    { preHandler: [hooks.authenticate, hooks.requireLender] },
    async (request) => {
      const auth = request.auth;
      if (!auth) {
        throw AppError.unauthorized();
      }
      const consents = await db.listActiveConsentsForLender(auth.account);
      return { consents: consents.map(serializeConsent) };
    },
  );

  app.delete(
    "/consents/:id",
    {
      preHandler: hooks.authenticate,
      schema: {
        params: {
          type: "object",
          required: ["id"],
          additionalProperties: false,
          properties: { id: { type: "string" } },
        },
      },
    },
    async (request) => {
      const auth = request.auth;
      if (!auth) {
        throw AppError.unauthorized();
      }
      const { id } = request.params as ConsentIdParams;
      if (!UUID_RE.test(id)) {
        throw AppError.notFound("Consent not found");
      }
      const result = await db.revokeConsent(id, auth.account);
      if (result.status === "not_found") {
        throw AppError.notFound("Consent not found");
      }
      if (result.status === "already_revoked") {
        throw AppError.conflict("Consent is already revoked");
      }
      return serializeConsent(result.consent);
    },
  );
}
