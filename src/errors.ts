/** Error codes returned in `{ error: { code, message } }`; see docs/API.md. */
export type ErrorCode =
  | "INVALID_PARAMS"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NO_CONSENT"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UPSTREAM_UNAVAILABLE"
  | "INTERNAL";

const statusFor: Record<ErrorCode, number> = {
  INVALID_PARAMS: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NO_CONSENT: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UPSTREAM_UNAVAILABLE: 503,
  INTERNAL: 500,
};

/** An error safe to return to the client: its message never contains internals. */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly statusCode: number;
  readonly retryAfterSecs: number | undefined;

  constructor(code: ErrorCode, message: string, retryAfterSecs?: number) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusFor[code];
    this.retryAfterSecs = retryAfterSecs;
  }

  static invalidParams(message: string): AppError {
    return new AppError("INVALID_PARAMS", message);
  }

  static unauthorized(message = "Missing or invalid session token"): AppError {
    return new AppError("UNAUTHORIZED", message);
  }

  static forbidden(message = "This account may not use this route"): AppError {
    return new AppError("FORBIDDEN", message);
  }

  static noConsent(): AppError {
    return new AppError("NO_CONSENT", "No active consent from this member for this lender");
  }

  static conflict(message: string): AppError {
    return new AppError("CONFLICT", message);
  }

  static rateLimited(retryAfterSecs: number, message = "Too many requests"): AppError {
    return new AppError("RATE_LIMITED", message, Math.max(1, Math.ceil(retryAfterSecs)));
  }

  static upstreamUnavailable(message = "An upstream service did not answer"): AppError {
    return new AppError("UPSTREAM_UNAVAILABLE", message);
  }
}

/** PostgreSQL and network failures that mean the database is unavailable. */
const unavailableCodes = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "ETIMEDOUT",
  "08000",
  "08001",
  "08003",
  "08006",
  "57P01",
  "57P02",
  "57P03",
]);

export function isConnectionError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return false;
  }
  return unavailableCodes.has(String(error.code));
}
