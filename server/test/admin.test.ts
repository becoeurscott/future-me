import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";

// The admin dashboard, with no Claude or ElevenLabs key and an in-memory database.
const password = "a-test-password-for-admin";
process.env.ADMIN_PASSWORD = password;
process.env.DEV_LOGIN = "1";
process.env.REVENUECAT_WEBHOOK_SECRET = "test-webhook-secret";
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

const admin = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown, headers: Record<string, string> = {}) =>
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

test("what people wrote and heard is sent by one route only", async () => {
  const sam = await person("Samira");
  const pages = ["overview", "people", "people?q=sami", `people/${sam.userId}`, "messages", "messages?show=helpful", "plans", "voices", "setup", "system",
    "journey", "journey?days=all", "revenue", "usage", "lock", "writer"];
  for (const page of pages) {
    const response = await admin("GET", page);
    assert.equal(response.statusCode, 200, page);
    for (const secret of [secretWhy, secretNote, sam.script]) assert.ok(!response.body.includes(secret), `${page} must not hold what a person wrote or heard`);
  }

  // The private route holds all of it, and only for a signed-in admin.
  assert.equal((await app.inject({ method: "GET", url: `/admin/api/people/${sam.userId}/private` })).statusCode, 401);
  const response = await admin("GET", `people/${sam.userId}/private`);
  const priv = response.json() as {
    ownWords: { reasons: string[] }; notes: { mood: string; text: string }[]; checkIns: { didIt: boolean; feeling: string }[];
    messages: { script: string; heard: boolean; feedback: string }[]; writer: { situation: string; brief: Record<string, unknown> };
  };
  assert.deepEqual(priv.ownWords.reasons, [secretWhy]);
  assert.deepEqual(priv.notes.map((note) => [note.mood, note.text]), [["low", secretNote]]);
  assert.deepEqual(priv.checkIns.map((row) => [row.didIt, row.feeling]), [[true, "good"]]);
  assert.deepEqual(priv.messages.map((message) => [message.script, message.heard, message.feedback]), [[sam.script, true, "helpful"]]);
  assert.equal(priv.writer.brief.listener_first_name, "Samira");
  assert.deepEqual(priv.writer.brief.their_reasons_most_important_first, [secretWhy]);
  assert.equal((await admin("GET", `people/${randomUUID()}/private`)).statusCode, 404);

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
  // 15:00 UTC is 10:00 in New York; the one daily message is at 06:30, so the next is tomorrow morning.
  const schedule = (one as unknown as { schedule: { times: string[]; next: string; now: string } }).schedule;
  assert.deepEqual([schedule.times, schedule.now, schedule.next], [["06:30"], "10:00", "2026-12-26T11:30:00.000Z"]);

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

// These run before the sign-out test above would matter: each signs in again.
async function signInAgain() {
  const response = await app.inject({ method: "POST", url: "/admin/api/login", payload: { password }, remoteAddress: "198.51.100.7" });
  cookie = String(response.headers["set-cookie"]).split(";")[0]!;
}

test("setup screens are counted, and show where people stop", async () => {
  await signInAgain();
  const before = (await admin("GET", "journey?days=all")).json() as { stages: { count: number }[] };
  const stopper = await app.inject({ method: "POST", url: "/auth/dev", payload: { deviceId: randomUUID() } });
  const { token, userId } = stopper.json() as { token: string; userId: string };
  const report = (steps: unknown) => app.inject({ method: "POST", url: "/setup/progress", payload: { steps } as never, headers: { authorization: `Bearer ${token}`, "x-app-build": "7" } });
  assert.equal((await report(["welcome", "question:priorities", "goal", "account"])).statusCode, 200);
  assert.equal((await report(["account", "question:now", "A thing I typed"])).statusCode, 200, "unknown screens are dropped, not kept");
  assert.equal((await report("welcome")).statusCode, 400);
  assert.equal((await app.inject({ method: "POST", url: "/setup/progress", payload: { steps: ["welcome"] } })).statusCode, 401);
  const kept = await db.query<{ step: string }>("select step from setup_steps where user_id = $1 order by step", [userId]);
  assert.deepEqual(kept.map((row) => row.step), ["account", "goal", "question:now", "question:priorities", "welcome"]);

  const journey = (await admin("GET", "journey?days=all")).json() as { stages: { name: string; count: number }[]; steps: { key: string; reached: number; stopped: number }[]; unfinished: number };
  assert.equal(journey.stages[0]!.count, before.stages[0]!.count + 1);
  assert.ok(journey.stages[1]!.count < journey.stages[0]!.count, "this person never finished setup");
  const step = (key: string) => journey.steps.find((item) => item.key === key)!;
  assert.deepEqual([step("account").reached, step("account").stopped], [1, 0]);
  assert.deepEqual([step("question:now").reached, step("question:now").stopped], [1, 1], "the furthest screen is where they stopped");
  assert.equal(journey.unfinished, 1);

  const one = (await admin("GET", `people/${userId}`)).json() as { build: string; seenAt: string; setup: { finished: boolean; furthest: { label: string } } };
  assert.equal(one.build, "7");
  assert.ok(one.seenAt);
  assert.equal(one.setup.finished, false);
  assert.equal(one.setup.furthest.label, "How does life feel right now?");
});

test("payments from RevenueCat add up to revenue, once each, with refunds taken off", async () => {
  await signInAgain();
  const payer = await person("Penny");
  const event = (id: string, type: string, price: number | null, more: Record<string, unknown> = {}) =>
    app.inject({
      method: "POST", url: "/webhooks/subscription", headers: { authorization: "test-webhook-secret" },
      payload: { event: { id, type, app_user_id: payer.userId, product_id: "com.ebenezer.futureme.yearly", price, currency: "USD", period_type: "NORMAL", store: "APP_STORE",
        environment: "PRODUCTION", event_timestamp_ms: Date.parse("2026-12-24T10:00:00Z"), expiration_at_ms: Date.parse("2027-12-24T10:00:00Z"), ...more } },
    });
  await event("pay-1", "INITIAL_PURCHASE", 59.99);
  await event("pay-1", "INITIAL_PURCHASE", 59.99); // delivered twice
  await event("pay-2", "RENEWAL", 4.99, { product_id: "com.ebenezer.futureme.weekly" });
  await event("pay-3", "CANCELLATION", 0); // auto-renew switched off: no money moved
  await event("pay-4", "CANCELLATION", -4.99, { product_id: "com.ebenezer.futureme.weekly" }); // a refund
  await event("pay-5", "INITIAL_PURCHASE", 0, { period_type: "TRIAL" });
  await event("pay-6", "RENEWAL", 59.99, { environment: "SANDBOX" });
  await event("pay-7", "RENEWAL", 4.99, { app_user_id: randomUUID() }); // someone we do not know still paid

  const revenue = (await admin("GET", "revenue")).json() as { recent: number; refunds: number; payments: number; sandbox: number; products: { product: string; usd: number }[]; payers: { person: { firstName: string }; usd: number }[] };
  assert.equal(Math.round(revenue.recent * 100), 6498, "59.99 + 4.99 - 4.99 + 4.99");
  assert.equal(revenue.refunds, -4.99);
  assert.equal(revenue.payments, 3);
  assert.equal(revenue.sandbox, 1);
  assert.deepEqual(revenue.payers.map((row) => [row.person.firstName, Math.round(row.usd * 100)]), [["Penny", 5999]]);
  const one = (await admin("GET", `people/${payer.userId}`)).json() as { paid: { usd: number; payments: number; refunds: number } };
  assert.deepEqual([Math.round(one.paid.usd * 100), one.paid.payments, one.paid.refunds], [5999, 2, 1]);

  // What RevenueCat sends besides purchases is answered with 200 and changes nothing it should not.
  const raw = (event: Record<string, unknown>) => app.inject({ method: "POST", url: "/webhooks/subscription", headers: { authorization: "test-webhook-secret" }, payload: { event } });
  assert.deepEqual((await raw({ id: "test-1", type: "TEST", app_user_id: payer.userId, product_id: "com.ebenezer.futureme.yearly", price: 9.99 })).json(), { ok: true, test: true });
  assert.equal((await raw({ id: "move-1", type: "TRANSFER", transferred_from: ["a"], transferred_to: ["b"] })).statusCode, 200);
  assert.equal((await raw({ id: "anon-1", type: "RENEWAL", app_user_id: "$RCAnonymousID:abc", price: 0 })).statusCode, 200);
  assert.equal(Math.round(((await admin("GET", "revenue")).json() as { recent: number }).recent * 100), 6498, "none of those is money");

  // An older "ended" that arrives after a newer renewal changes nothing.
  await event("late-renewal", "RENEWAL", 0, { event_timestamp_ms: Date.parse("2026-12-25T09:00:00Z") });
  await event("late-end", "EXPIRATION", 0, { event_timestamp_ms: Date.parse("2026-12-20T09:00:00Z"), expiration_at_ms: Date.parse("2026-12-20T09:00:00Z") });
  assert.equal(((await admin("GET", `people/${payer.userId}`)).json() as { plan: { state: string } }).plan.state, "active");

  // Deleting the account keeps the money on the books, with no name on it.
  await admin("DELETE", `people/${payer.userId}`);
  const after = (await admin("GET", "revenue")).json() as { recent: number; latest: { person: unknown }[] };
  assert.equal(Math.round(after.recent * 100), 6498);
  assert.ok(after.latest.every((row) => row.person === null || (row.person as { id: string }).id !== payer.userId));
});

test("the app can be paused or asked to update, and old builds are told so", async () => {
  await signInAgain();
  const status = async (build?: string) => (await app.inject({ method: "GET", url: "/app/status", headers: build ? { "x-app-build": build } : {} })).json() as { locked: boolean; reason: string | null; message: string; updateUrl: string | null };
  assert.equal((await status("3")).locked, false);

  const open = { paused: false, pausedMessage: "", minimumBuild: 0, updateMessage: "", updateUrl: "" };
  assert.equal((await app.inject({ method: "PUT", url: "/admin/api/lock", payload: { ...open, paused: true } })).statusCode, 401);
  assert.equal((await admin("PUT", "lock", { ...open, minimumBuild: 5 })).statusCode, 422, "an update needs somewhere to go");
  assert.equal((await admin("PUT", "lock", { ...open, minimumBuild: 5, updateUrl: "javascript:alert(1)" })).statusCode, 422);

  assert.equal((await admin("PUT", "lock", { ...open, minimumBuild: 5, updateUrl: "https://apps.apple.com/app/id1" })).statusCode, 200);
  assert.deepEqual(await status("4"), { locked: true, reason: "update", message: "This version of Morrow me is no longer supported. Update to keep hearing your messages.", updateUrl: "https://apps.apple.com/app/id1" });
  assert.equal((await status("5")).locked, false);
  assert.equal((await status()).locked, false, "a build that sends no number is never locked out by a minimum");
  assert.equal((await status("not a number")).locked, false);

  assert.equal((await admin("PUT", "lock", { ...open, paused: true, pausedMessage: "Back at noon." })).statusCode, 200);
  assert.deepEqual(await status("9"), { locked: true, reason: "paused", message: "Back at noon.", updateUrl: null });
  assert.equal(((await admin("GET", "lock")).json() as { lock: { paused: boolean } }).lock.paused, true);

  await admin("PUT", "lock", open);
  assert.equal((await status("1")).locked, false);
});

test("the writer's rules and usage can be read", async () => {
  await signInAgain();
  const writer = (await admin("GET", "writer")).json() as { rules: string; situations: { id: string }[]; approaches: string[]; lessons: unknown[] };
  assert.match(writer.rules, /Morrow me/);
  assert.equal(writer.situations.length, 6);
  const usage = (await admin("GET", "usage")).json() as { days: unknown[]; builds: { build: string | null; count: number }[]; opened: { ever: number } };
  assert.equal(usage.days.length, 30);
  assert.ok(usage.builds.some((row) => row.build === "7"));
  assert.ok(usage.opened.ever >= 1);
});
