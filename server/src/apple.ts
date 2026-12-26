import { createPrivateKey } from "node:crypto";
import { decodeJwt, SignJWT } from "jose";
import { config } from "./config.ts";

// Apple asks apps to cancel their Sign in with Apple access when someone deletes their account.
// That takes a refresh token, which Apple gives once in exchange for the code from the sign-in sheet.

const timeout = 10_000;

export const appleRevocationConfigured = (): boolean => Boolean(config.apple.teamId && config.apple.keyId && config.apple.privateKey);

/** A short-lived proof, signed with the .p8 key, that this server belongs to the app's developer. */
async function clientSecret(): Promise<string> {
  const { teamId, keyId, privateKey } = config.apple;
  if (!teamId || !keyId || !privateKey) throw new Error("The Apple key is not set.");
  return new SignJWT({})
    .setProtectedHeader({ alg: "ES256", kid: keyId })
    .setIssuer(teamId)
    .setSubject(config.appleBundleId)
    .setAudience("https://appleid.apple.com")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(createPrivateKey(privateKey));
}

async function callApple(path: "token" | "revoke", fields: Record<string, string>): Promise<Response> {
  const response = await fetch(`https://appleid.apple.com/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: config.appleBundleId, client_secret: await clientSecret(), ...fields }).toString(),
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    // Apple's error names, such as "invalid_client", hold nothing secret.
    const body = (await response.json().catch(() => ({}))) as { error?: unknown };
    throw new Error(`Apple answered ${response.status} ${typeof body.error === "string" ? body.error : ""}`.trim());
  }
  return response;
}

/** Trades the one-time code for a refresh token. Refused if the code belongs to someone else. */
export async function exchangeAppleCode(code: string, appleSub: string): Promise<string> {
  const response = await callApple("token", { grant_type: "authorization_code", code });
  const body = (await response.json()) as { refresh_token?: unknown; id_token?: unknown };
  if (typeof body.refresh_token !== "string" || typeof body.id_token !== "string") throw new Error("Apple sent no refresh token.");
  if (decodeJwt(body.id_token).sub !== appleSub) throw new Error("The Apple code belongs to another person.");
  return body.refresh_token;
}

/** Cancels the app's access to the person's Apple Account. */
export async function revokeAppleToken(refreshToken: string): Promise<void> {
  await callApple("revoke", { token: refreshToken, token_type_hint: "refresh_token" });
}
