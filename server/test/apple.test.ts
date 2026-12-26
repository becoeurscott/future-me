import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import type { FastifyInstance } from "fastify";
import { exportJWK, jwtVerify, SignJWT } from "jose";

// Apple is played by this file: its public keys, and its token and revoke addresses.
const p8 = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" }).toString();
process.env.APPLE_TEAM_ID = "TEAM123456";
process.env.APPLE_KEY_ID = "KEY1234567";
process.env.APPLE_PRIVATE_KEY = Buffer.from(p8).toString("base64");
delete process.env.ELEVENLABS_API_KEY;
delete process.env.ANTHROPIC_API_KEY;

const { buildApp } = await import("../src/app.ts");
const { openDatabase } = await import("../src/db.ts");

const appleKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
const realFetch = globalThis.fetch;
let calls: { path: string; form: URLSearchParams }[] = [];
let codeOwner = "";
let failing = new Set<string>();
let db: Awaited<ReturnType<typeof openDatabase>>;
let app: FastifyInstance;

const identity = (sub: string) =>
  new SignJWT({}).setProtectedHeader({ alg: "RS256", kid: "apple" }).setIssuer("https://appleid.apple.com").setAudience("com.ebenezer.futureme").setSubject(sub).setIssuedAt().setExpirationTime("5m").sign(appleKey.privateKey);

before(async () => {
  const jwk = { ...(await exportJWK(appleKey.publicKey)), kid: "apple", alg: "RS256", use: "sig" };
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(input instanceof Request ? input.url : String(input)).pathname;
    if (path === "/auth/keys") return Response.json({ keys: [jwk] });
    calls.push({ path, form: new URLSearchParams(String(init?.body)) });
    if (failing.has(path)) return Response.json({ error: "invalid_client" }, { status: 400 });
    if (path === "/auth/token") return Response.json({ refresh_token: "refresh-1", id_token: await identity(codeOwner) });
    return new Response(null, { status: 200 });
  }) as typeof fetch;
  db = await openDatabase(undefined);
  app = await buildApp(db);
});
beforeEach(() => {
  calls = [];
  failing = new Set();
});
after(async () => {
  globalThis.fetch = realFetch;
  await app.close();
  await db.close();
});

async function signIn(sub: string, authorizationCode?: string) {
  const response = await app.inject({ method: "POST", url: "/auth/apple", payload: { identityToken: await identity(sub), authorizationCode } });
  assert.equal(response.statusCode, 200);
  return response.json() as { token: string; userId: string };
}
const remove = (token: string) => app.inject({ method: "DELETE", url: "/account", headers: { authorization: `Bearer ${token}` } });
const stored = async (id: string) => (await db.query<{ apple_refresh_token: string | null }>("select apple_refresh_token from users where id = $1", [id]))[0];

test("deleting an account cancels Apple access", async () => {
  codeOwner = "ana";
  const { token, userId } = await signIn("ana", "code-1");
  assert.equal((await stored(userId))?.apple_refresh_token, "refresh-1");
  assert.equal(calls[0]?.form.get("code"), "code-1");

  // The proof is signed with our key and carries the names Apple checks.
  const { payload, protectedHeader } = await jwtVerify(calls[0]!.form.get("client_secret")!, createPublicKey(p8), { audience: "https://appleid.apple.com" });
  assert.deepEqual([payload.iss, payload.sub, protectedHeader.kid, protectedHeader.alg], ["TEAM123456", "com.ebenezer.futureme", "KEY1234567", "ES256"]);

  assert.equal((await remove(token)).statusCode, 200);
  assert.deepEqual([calls[1]?.path, calls[1]?.form.get("token"), calls[1]?.form.get("token_type_hint")], ["/auth/revoke", "refresh-1", "refresh_token"]);
  assert.equal(await stored(userId), undefined);
});

test("a code from another person is not kept", async () => {
  codeOwner = "someone-else";
  const { userId } = await signIn("ben", "code-2");
  assert.equal((await stored(userId))?.apple_refresh_token, null);
});

test("trouble at Apple never blocks signing in or deleting", async () => {
  codeOwner = "cat";
  failing = new Set(["/auth/token"]);
  const first = await signIn("cat", "code-3");
  assert.equal((await stored(first.userId))?.apple_refresh_token, null);

  failing = new Set(["/auth/revoke"]);
  const again = await signIn("cat", "code-4");
  assert.equal(again.userId, first.userId);
  assert.equal((await remove(again.token)).statusCode, 200);
  assert.equal(await stored(first.userId), undefined);
});

test("an older app that sends no code still works", async () => {
  const { token } = await signIn("dee");
  assert.equal((await remove(token)).statusCode, 200);
  assert.equal(calls.length, 0);
});
