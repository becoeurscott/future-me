import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";

// Tests run with no Claude or ElevenLabs key: messages come from the built-in scripts and there is no audio.
process.env.DEV_LOGIN = "1";
process.env.REVENUECAT_WEBHOOK_SECRET = "test-webhook-secret";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.ELEVENLABS_API_KEY;

const { buildApp } = await import("../src/app.ts");
const { openDatabase } = await import("../src/db.ts");
const { addDays, localDay } = await import("../src/day.ts");
const { acceptable } = await import("../src/writer.ts");
const { fallbackScript } = await import("../src/scripts.ts");
const { profileSchema } = await import("../src/types.ts");

type DB = Awaited<ReturnType<typeof openDatabase>>;
let db: DB;
let app: FastifyInstance;
let clockNow = new Date("2026-12-25T15:00:00Z"); // a Friday, 10:00 in New York

before(async () => {
  db = await openDatabase(undefined);
  app = await buildApp(db, { now: () => clockNow });
});
after(async () => {
  await app.close();
  await db.close();
});

const profile = {
  firstName: "Sam",
  goal: "consistent",
  why: "I want to keep up with my kids",
  trainingDays: [1, 2, 4, 6],
  messageHour: 6,
  messageMinute: 30,
  isAdult: true,
  timeZone: "America/New_York",
};

async function signIn(deviceId = randomUUID()) {
  const response = await app.inject({ method: "POST", url: "/auth/dev", payload: { deviceId } });
  assert.equal(response.statusCode, 200);
  const { token, userId } = response.json() as { token: string; userId: string };
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${token}` } });
  return { userId, call };
}

test("routes need a session", async () => {
  assert.equal((await app.inject({ method: "GET", url: "/profile" })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/profile", headers: { authorization: "Bearer nonsense" } })).statusCode, 401);
  assert.equal((await app.inject({ method: "GET", url: "/health" })).json().ok, true);
});

test("first message, hearing it, and the streak", async () => {
  const { call } = await signIn();
  assert.equal((await call("POST", "/messages/first")).statusCode, 409, "a profile is needed first");
  assert.equal((await call("PUT", "/profile", profile)).statusCode, 200);

  const first = (await call("POST", "/messages/first")).json().message;
  assert.equal(first.situation, "dayOne");
  assert.equal(first.day, "2026-12-25", "the day is the user's local day");
  assert.match(first.script, /Hey Sam\. It's you, a year from now\./);
  assert.match(first.script, /keep up with my kids/);

  const today = (await call("GET", "/messages/today")).json();
  assert.equal(today.messages.length, 1, "the first message is today's message");
  assert.equal(today.messages[0].id, first.id);

  assert.equal((await call("GET", "/progress")).json().streak, 0);
  assert.equal((await call("POST", `/messages/${first.id}/heard`)).json().message.countsForStreak, true);
  const progress = (await call("GET", "/progress")).json();
  assert.equal(progress.streak, 1);
  assert.equal(progress.heardToday, true);

  // No voice is configured, so there is no audio and the app falls back to the phone's voice.
  assert.equal((await call("GET", `/messages/${first.id}/audio`)).statusCode, 404);
});

test("someone else speaking, with faith on", async () => {
  const { call } = await signIn();
  await call("PUT", "/profile", { ...profile, faith: true, speaker: { kind: "someone", name: "Dad", personality: "Calm and direct. Calls me champ." } });
  const first = (await call("POST", "/messages/first")).json().message;
  assert.match(first.script, /It's Dad\./);
  assert.match(first.script, /James says faith without works is dead/);
});

test("several messages a day arrive at their times", async () => {
  const { call } = await signIn();
  await call("PUT", "/profile", { ...profile, messagesPerDay: 3 }); // 06:30, 11:30, 16:30 local
  clockNow = new Date("2026-12-25T15:00:00Z"); // 10:00 local
  assert.equal((await call("GET", "/messages/today")).json().messages.length, 1);
  clockNow = new Date("2026-12-25T17:00:00Z"); // 12:00 local
  const noon = (await call("GET", "/messages/today")).json();
  assert.equal(noon.messages.length, 2);
  assert.equal(new Date(noon.nextMessageAt).toISOString(), "2026-12-25T21:30:00.000Z", "the third comes at 16:30 local");
  assert.equal(new Date(noon.deadline).toISOString(), "2026-12-26T05:00:00.000Z", "the day ends at local midnight");
  clockNow = new Date("2026-12-25T15:00:00Z");
});

test("on-demand messages stop at two a day", async () => {
  const { call } = await signIn();
  await call("PUT", "/profile", profile);
  assert.equal((await call("POST", "/messages/on-demand")).json().left, 1);
  assert.equal((await call("POST", "/messages/on-demand")).json().message.situation, "struggling");
  assert.equal((await call("POST", "/messages/on-demand")).statusCode, 429);
  assert.equal((await call("GET", "/messages")).json().messages.length, 2);
});

test("a missed day resets the streak; first restore is free, the next needs a credit", async () => {
  const { userId, call } = await signIn();
  await call("PUT", "/profile", profile);
  const today = localDay(clockNow, "America/New_York");
  // Heard on each of the five days before yesterday. Yesterday was missed.
  for (let offset = 2; offset <= 6; offset++) {
    const day = addDays(today, -offset);
    await db.query(
      "insert into messages (id, user_id, day, slot, situation, script, written_by, heard_at, heard_day) values ($1, $2, $3, 0, 'gymDay', 'x', 'library', now(), $3)",
      [randomUUID(), userId, day],
    );
  }
  let progress = (await call("GET", "/progress")).json();
  assert.equal(progress.streak, 0);
  assert.deepEqual(progress.lostStreak, { days: [addDays(today, -1)], length: 5 });
  assert.equal(progress.restoreIsFree, true);

  progress = (await call("POST", "/streak/restore")).json();
  assert.equal(progress.streak, 5);
  assert.equal(progress.lostStreak, null);
  assert.equal((await call("POST", "/streak/restore")).statusCode, 409, "nothing left to restore");

  // A second miss: make yesterday's restore irrelevant by missing a new day.
  await db.query("delete from streak_restores where user_id = $1", [userId]);
  assert.equal((await call("POST", "/streak/restore")).statusCode, 402, "the second restore needs a paid credit");

  const event = (id: string) => ({ event: { id, type: "NON_RENEWING_PURCHASE", app_user_id: userId, product_id: "streak_restore_1" } });
  const hook = (payload: unknown, authorization = "test-webhook-secret") => app.inject({ method: "POST", url: "/webhooks/subscription", payload: payload as never, headers: { authorization } });
  assert.equal((await hook(event("evt_1"), "wrong")).statusCode, 401);
  assert.equal((await hook(event("evt_1"))).statusCode, 200);
  assert.equal((await hook(event("evt_1"))).json().duplicate, true, "a repeated delivery is applied once");
  assert.equal((await call("GET", "/progress")).json().restoreCredits, 1);
  assert.equal((await call("POST", "/streak/restore")).json().streak, 5);
  assert.equal((await call("GET", "/progress")).json().restoreCredits, 0);
});

test("subscription webhook updates access", async () => {
  const { userId, call } = await signIn();
  await call("PUT", "/profile", profile);
  assert.equal((await call("GET", "/profile")).json().subscriptionActive, false);
  const send = (id: string, type: string, expires: number) =>
    app.inject({ method: "POST", url: "/webhooks/subscription", headers: { authorization: "test-webhook-secret" }, payload: { event: { id, type, app_user_id: userId, product_id: "yearly", expiration_at_ms: expires } } });
  await send("sub_1", "INITIAL_PURCHASE", clockNow.getTime() + 86_400_000);
  assert.equal((await call("GET", "/profile")).json().subscriptionActive, true);
  await send("sub_2", "EXPIRATION", clockNow.getTime() - 1000);
  assert.equal((await call("GET", "/profile")).json().subscriptionActive, false);
});

test("check-ins shape the week and the kind of day", async () => {
  const { call } = await signIn();
  await call("PUT", "/profile", { ...profile, trainingDays: [5] }); // Fridays; today is a Friday
  assert.equal((await call("POST", "/checkins", { trained: true, feeling: "strong", obstacle: "nothing" })).statusCode, 200);
  assert.equal((await call("POST", "/checkins", { trained: true, feeling: "wonderful" })).statusCode, 400);
  const progress = (await call("GET", "/progress")).json();
  assert.equal(progress.totalWorkouts, 1);
  assert.equal(progress.week.find((entry: { day: string }) => entry.day === "2026-12-25").state, "trained");
});

test("voice needs an adult and consent, and keeps no recording without a voice service", async () => {
  const { userId, call } = await signIn();
  await call("PUT", "/profile", { ...profile, isAdult: false });
  assert.equal((await call("POST", "/voice/consent", { version: "2026-12-v2" })).statusCode, 403);
  await call("PUT", "/profile", profile);

  const upload = (token: string) => app.inject({ method: "POST", url: "/voice/samples", headers: { authorization: token, "content-type": "audio/mp4" }, payload: Buffer.alloc(20_000, 1) });
  const session = (await app.inject({ method: "POST", url: "/auth/dev", payload: { deviceId: "voice-test" } })).json() as { token: string; userId: string };
  await app.inject({ method: "PUT", url: "/profile", headers: { authorization: `Bearer ${session.token}` }, payload: profile });
  assert.equal((await upload(`Bearer ${session.token}`)).statusCode, 403, "no recording without consent");

  assert.equal((await call("POST", "/voice/consent", { version: "2026-12-v2" })).statusCode, 200);
  assert.equal((await call("POST", "/voice/clone")).statusCode, 409, "nothing recorded yet");
  const mine = (await app.inject({ method: "POST", url: "/auth/dev", payload: { deviceId: "voice-owner" } })).json() as { token: string; userId: string };
  await app.inject({ method: "PUT", url: "/profile", headers: { authorization: `Bearer ${mine.token}` }, payload: profile });
  await app.inject({ method: "POST", url: "/voice/consent", headers: { authorization: `Bearer ${mine.token}` }, payload: { version: "2026-12-v2" } });
  assert.equal((await upload(`Bearer ${mine.token}`)).statusCode, 200);
  const cloned = await app.inject({ method: "POST", url: "/voice/clone", headers: { authorization: `Bearer ${mine.token}` } });
  assert.deepEqual(cloned.json(), { ok: true, hasOwnVoice: false, preview: true });
  const kept = await db.query<{ recording: unknown }>("select recording from voices where user_id = $1", [mine.userId]);
  assert.equal(kept[0]?.recording, null, "the recording is not kept");
  assert.equal((await call("GET", "/voices")).json().configured, false);
  assert.ok(userId);
});

test("text about self-harm or not eating gets support, not a message", async () => {
  const { call } = await signIn();
  const response = await call("PUT", "/profile", { ...profile, why: "I have stopped eating and I hate it" });
  assert.equal(response.statusCode, 422);
  assert.equal(response.json().error, "support");
  assert.ok(response.json().resources.length > 0);
  assert.equal((await call("GET", "/profile")).json().profile, null, "the text is not saved");
});

test("bad profiles are refused", async () => {
  const { call } = await signIn();
  assert.equal((await call("PUT", "/profile", { ...profile, timeZone: "Mars/Olympus" })).statusCode, 422);
  assert.equal((await call("PUT", "/profile", { ...profile, messagesPerDay: 9 })).statusCode, 422);
});

test("deleting the account removes everything", async () => {
  const { userId, call } = await signIn();
  await call("PUT", "/profile", profile);
  await call("POST", "/messages/first");
  await call("POST", "/checkins", { trained: true });
  assert.equal((await call("DELETE", "/account")).statusCode, 200);
  for (const table of ["profiles", "messages", "checkins"]) {
    assert.equal((await db.query(`select 1 from ${table} where user_id = $1`, [userId])).length, 0, `${table} is empty`);
  }
  assert.equal((await call("GET", "/profile")).statusCode, 401, "the old session no longer works");
});

test("every built-in script keeps to the script rules", () => {
  const base = profileSchema.parse(profile);
  const dad = profileSchema.parse({ ...profile, faith: true, speaker: { kind: "someone", name: "Dad", personality: "Calm." } });
  for (const who of [base, dad]) {
    for (const situation of ["dayOne", "gymDay", "afterMiss", "onStreak", "restDay", "struggling"] as const) {
      for (const variant of [0, 1]) {
        const { script } = fallbackScript(situation, who, variant);
        assert.ok(acceptable(script), `${situation} ${variant}: ${script.split(/\s+/).length} words`);
        assert.ok(script.split(/\s+/).length >= 70, `${situation} ${variant} is long enough to fill half a minute`);
      }
    }
  }
  assert.equal(acceptable("Count your calories. ".repeat(30)), false);
});
