import { randomBytes } from "node:crypto";

const env = process.env;
const production = env.NODE_ENV === "production";

if (production && !env.SESSION_SECRET) {
  throw new Error("SESSION_SECRET must be set in production.");
}

/** The .p8 key as text, or as base64 so it fits on one line of an env file. */
function privateKey(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value.includes("BEGIN") ? value.replaceAll("\\n", "\n") : Buffer.from(value, "base64").toString("utf8");
}

export const config = {
  port: Number(env.PORT ?? 8787),
  databaseUrl: env.DATABASE_URL || undefined,
  // Outside production a fresh secret is made on each start, so sessions end when the server restarts.
  sessionSecret: env.SESSION_SECRET || randomBytes(32).toString("hex"),
  appleBundleId: env.APPLE_BUNDLE_ID || "com.ebenezer.futureme",
  apple: {
    teamId: env.APPLE_TEAM_ID || undefined,
    keyId: env.APPLE_KEY_ID || undefined,
    privateKey: privateKey(env.APPLE_PRIVATE_KEY),
  },
  devLogin: env.DEV_LOGIN === "1" && !production,
  requireSubscription: env.REQUIRE_SUBSCRIPTION === "1",
  revenueCatSecret: env.REVENUECAT_WEBHOOK_SECRET || undefined,
  production,
  // The admin dashboard at /admin. Off unless a password of at least 12 characters is set.
  adminPassword: env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length >= 12 ? env.ADMIN_PASSWORD : undefined,
  adminPasswordTooShort: Boolean(env.ADMIN_PASSWORD && env.ADMIN_PASSWORD.length < 12),
  writer: {
    enabled: Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN),
    model: env.WRITER_MODEL || "claude-opus-5-6",
    // Reads each message before it is sent. A small model: it is given the writer's rules and worked examples.
    checkModel: env.CHECK_MODEL || "claude-haiku-5-5",
  },
  voice: {
    apiKey: env.ELEVENLABS_API_KEY || undefined,
    defaultVoiceId: env.ELEVENLABS_VOICE_ID || undefined,
    model: env.ELEVENLABS_MODEL || "eleven_v4",
  },
};

export type Config = typeof config;
