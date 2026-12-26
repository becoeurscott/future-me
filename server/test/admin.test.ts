import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";

// The admin dashboard, with no Claude or ElevenLabs key and an in-memory database.
const password = "a-test-password-for-admin";
process.env.ADMIN_PASSWORD = password;
process.env.DEV_LOGIN = "1";
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.ELEVENLABS_API_KEY;

const { buildApp } = await import("../src/app.ts");
const { openDatabase } = await import("../src/db.ts");

type DB = Awaited<ReturnType<typeof openDatabase>>;
let db: DB;
let app: FastifyInstance;
let cookie = "";

before(async () => {
  db = await openDatabase(undefined);
  app = await buildApp(db, { now: () => new Date("2026-12-25T15:00:00Z") });
  const response = await app.inject({ method: "POST", url: "/admin/api/login", payload: { password } });
  assert.equal(response.statusCode, 200);
  cookie = String(response.headers["set-cookie"]).split(";")[0]!;
});
after(async () => {
  await app.close();
  await db.close();
});

const admin = (method: "GET" | "POST" | "DELETE", url: string, payload?: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method, url: `/admin/api/${url}`, payload: payload as never, headers: { cookie, ...headers } });

// Words no admin route may ever send back.
const secretWhy = "I want to walk my daughter to school without stopping";
const secretNote = "I cried in the car before work today";

async function person(firstName: string) {
  const signIn = await app.inject({ method: "POST", url: "/auth/dev", payload: { deviceId: randomUUID() } });
  const { token, userId } = signIn.json() as { token: string; userId: string };
  const call = (method: "GET" | "POST" | "PUT", url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${token}` } });
  await call("PUT", "/profile", { firstName, goal: "consistent", why: secretWhy, isAdult: true, timeZone: "America/New_York", trainingDays: [1, 3, 5] });
  const first = (await call("POST", "/messages/first")).json() as { message: { id: string; script: string } };
  await call("POST", `/messages/${first.message.id}/heard`);
  await call("POST", `/messages/${first.message.id}/feedback`, { feedback: "helpful" });
  await call("POST", "/notes", { mood: "low", text: secretNote });
  await call("POST", "/checkins", { trained: true, feeling: "good" });
  return { userId, token, call, script: first.message.script };
}

test("the dashboard needs the password", async () => {
  assert.equal((await app.inject({ method: "GET", url: "/admin" })).statusCode, 200, "the page itself is open: it holds no data");
  assert.equal((await app.inject({ method: "GET", url: "/admin/api/overview" })).statusCode, 401);
  assert.equal((await app.inject({ method: "POST", url: "/admin/api/login", payload: { password: "not-the-password" } })).statusCode, 401);
  assert.match(String((await app.inject({ method: "GET", url: "/admin" })).headers["content-security-policy"]), /default-src 'self'/);
  assert.equal((await admin("GET", "overview")).statusCode, 200);
  assert.equal((await admin("GET", "session")).json().signedIn, true);
});

test("an app session cannot open the dashboard, and the admin cookie is not an app session", async () => {
  const { token } = await person("Mallory");
  const asAdmin = await app.inject({ method: "GET", url: "/admin/api/overview", headers: { cookie: `mm_admin=${token}` } });
  assert.equal(asAdmin.statusCode, 401);
  const asPerson = await app.inject({ method: "GET", url: "/profile", headers: { authorization: `Bearer ${cookie.split("=")[1]}` } });
  assert.equal(asPerson.statusCode, 401);
});

test("a change from another site is refused", async () => {
  const { userId } = await person("Olive");
  const response = await admin("POST", `people/${userId}/credits`, { add: 1 }, { origin: "https://elsewhere.example", host: "localhost:8787" });
  assert.equal(response.statusCode, 403);
});

test("numbers and settings are shown, never what people wrote or heard", async () => {
  const sam = await person("Samira");
  const pages = ["overview", "people", "people?q=sami", `people/${sam.userId}`, "messages", "messages?show=helpful", "plans", "voices", "setup", "system"];
  for (const page of pages) {
    const response = await admin("GET", page);
    assert.equal(response.statusCode, 200, page);
    for (const secret of [secretWhy, secretNote, sam.script]) assert.ok(!response.body.includes(secret), `${page} must not hold what a person wrote or heard`);
  }

  const found = (await admin("GET", "people?q=sami")).json() as { total: number; people: { id: string; firstName: string; heard: number; plan: string }[] };
  assert.equal(found.total, 1);
  assert.deepEqual({ ...found.people[0], joined: 0, lastHeard: 0 }, {
    id: sam.userId, joined: 0, test: true, setUp: true, firstName: "Samira", goal: "Exercise every week", timeZone: "America/New_York", plan: "none", messages: 1, heard: 1, lastHeard: 0,
  });

  const one = (await admin("GET", `people/${sam.userId}`)).json() as { numbers: Record<string, number>; feedback: Record<string, number>; recent: { situation: string; heard: boolean }[]; profile: Record<string, unknown> };
  assert.deepEqual(one.numbers, { streak: 1, messages: 1, heard: 1, favourites: 0, daysDone: 1, checkIns: 1, notes: 1, devices: 0 });
  assert.equal(one.feedback.helpful, 1);
  assert.deepEqual(one.recent.map((message) => [message.situation, message.heard]), [["dayOne", true]]);
  assert.deepEqual(Object.keys(one.profile).sort(), ["adult", "days", "firstName", "goal", "messageTime", "messagesPerDay", "speaker", "timeZone", "voice"]);

  const overview = (await admin("GET", "overview")).json() as { people: { total: number }; days: { day: string; heard: number }[] };
  assert.ok(overview.people.total >= 1);
  assert.equal(overview.days.length, 30);
  assert.ok(overview.days.at(-1)!.heard >= 1);
});

test("a search treats % and _ as plain characters", async () => {
  assert.equal(((await admin("GET", "people?q=%25")).json() as { total: number }).total, 0);
  assert.equal((await admin("GET", "people?show=nonsense")).statusCode, 400);
});

test("a streak restore can be given, up to a limit", async () => {
  const { userId, call } = await person("Rosa");
  assert.equal(((await admin("POST", `people/${userId}/credits`, { add: 2 })).json() as { restoreCredits: number }).restoreCredits, 2);
  assert.equal(((await call("GET", "/progress")).json() as { restoreCredits: number }).restoreCredits, 2);
  assert.equal((await admin("POST", `people/${userId}/credits`, { add: 50 })).statusCode, 400);
  for (let round = 0; round < 3; round++) await admin("POST", `people/${userId}/credits`, { add: 5 });
  assert.equal((await admin("POST", `people/${userId}/credits`, { add: 5 })).statusCode, 409, "no more than 20 waiting");
  assert.equal((await admin("POST", `people/${randomUUID()}/credits`, { add: 1 })).statusCode, 404);
});

test("deleting an account removes everything, as it does in the app", async () => {
  const { userId, call } = await person("Dmitri");
  assert.equal((await admin("DELETE", `people/${userId}`)).statusCode, 200);
  assert.equal((await admin("GET", `people/${userId}`)).statusCode, 404);
  assert.equal((await call("GET", "/profile")).statusCode, 401);
  for (const table of ["profiles", "messages", "notes", "checkins"]) {
    assert.equal((await db.query(`select 1 from ${table} where user_id = $1`, [userId])).length, 0, table);
  }
  assert.equal((await admin("DELETE", `people/${userId}`)).statusCode, 404);
});

test("subscriptions are counted by where they stand now", async () => {
  const [paid, ending, ended] = [await person("Paid"), await person("Ending"), await person("Ended")];
  const insert = "insert into subscriptions (user_id, status, product, expires_at) values ($1, $2, 'com.ebenezer.futureme.yearly', $3::timestamptz)";
  await db.query(insert, [paid.userId, "active", "2027-06-01T00:00:00Z"]);
  await db.query(insert, [ending.userId, "cancelled", "2027-01-10T00:00:00Z"]);
  // Marked active, but the paid time is over.
  await db.query(insert, [ended.userId, "active", "2026-12-01T00:00:00Z"]);
  const plans = (await admin("GET", "plans")).json() as { counts: Record<string, number>; people: number; products: { product: string; count: number }[] };
  assert.deepEqual({ active: plans.counts.active, ending: plans.counts.ending, expired: plans.counts.expired }, { active: 1, ending: 1, expired: 1 });
  assert.equal(plans.counts.none, plans.people - 3);
  assert.deepEqual(plans.products, [{ product: "com.ebenezer.futureme.yearly", count: 2 }]);
  assert.equal(((await admin("GET", "people?show=subscribers")).json() as { total: number }).total, 2);
});

test("signing out ends the session, and too many wrong passwords means waiting", async () => {
  const out = await admin("POST", "logout", {});
  assert.match(String(out.headers["set-cookie"]), /Max-Age=0/);
  const tryIt = (given: string) => app.inject({ method: "POST", url: "/admin/api/login", payload: { password: given }, remoteAddress: "203.0.113.9" });
  for (let round = 0; round < 8; round++) assert.equal((await tryIt("wrong")).statusCode, 401);
  assert.equal((await tryIt("wrong")).statusCode, 429);
  assert.equal((await tryIt(password)).statusCode, 429, "even the right one has to wait");
});
