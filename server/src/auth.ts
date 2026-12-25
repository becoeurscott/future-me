import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import { config } from "./config.ts";

const secret = new TextEncoder().encode(config.sessionSecret);
const appleKeys = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));

/** Checks a Sign in with Apple identity token and returns Apple's stable ID for the person. */
export async function verifyAppleToken(identityToken: string): Promise<string> {
  const { payload } = await jwtVerify(identityToken, appleKeys, {
    issuer: "https://appleid.apple.com",
    audience: config.appleBundleId,
  });
  if (!payload.sub) throw new Error("The Apple token has no subject.");
  return payload.sub;
}

/** A session lasts 90 days. The app signs in again after that. */
export function issueSession(userId: string): Promise<string> {
  return new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(userId).setIssuedAt().setExpirationTime("90d").sign(secret);
}

export async function readSession(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
    return payload.sub ?? null;
  } catch {
    return null;
  }
}
