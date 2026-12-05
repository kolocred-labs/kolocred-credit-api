import { SignJWT, jwtVerify } from "jose";

const encoder = new TextEncoder();

export interface SessionToken {
  token: string;
  expires_at: string;
}

export async function issueToken(
  secret: string,
  account: string,
  ttlSecs: number,
): Promise<SessionToken> {
  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + ttlSecs;
  const token = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(account)
    .setIssuedAt(now)
    .setExpirationTime(expiresAt)
    .sign(encoder.encode(secret));

  return {
    token,
    expires_at: new Date(expiresAt * 1000).toISOString().replace(/\.\d{3}Z$/, "Z"),
  };
}

/** Return the token's subject, or throw when it is invalid or expired. */
export async function verifyToken(secret: string, token: string): Promise<string> {
  const { payload } = await jwtVerify(token, encoder.encode(secret), {
    algorithms: ["HS256"],
  });
  if (typeof payload.sub !== "string" || payload.sub.length === 0) {
    throw new Error("token has no subject");
  }
  return payload.sub;
}
