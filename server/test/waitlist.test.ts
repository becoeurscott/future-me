import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";

// The website's waiting list and its screen in the dashboard, with an in-memory database.
const password = "a-test-password-for-admin";
process.env.ADMIN_PASSWORD = password;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.ELEVENLABS_API_KEY;

const { buildApp } = await import("../src/app.ts");
const { openDatabase } = await import("../src/db.ts");

type DB = Awaited<ReturnType<typeof openDatabase>>;
let db: DB;
let app: FastifyInstance;
let cookie = "";
let clock = new Date("2026-12-29T15:00:00Z");

before(async () => {
  db = await openDatabase(undefined);
  app = await buildApp(db, { now: () => clock });
  const response = await app.inject({ method: "POST", url: "/admin/api/login", payload: { password } });
  assert.equal(response.statusCode, 200);
  cookie = String(response.headers["set-cookie"]).split(";")[0]!;
});
after(async () => {
  await app.close();
  await db.close();
});

const site = "https://morrowme.space";
/** A sign-up from the website. Each visitor has their own address, as the web server in front reports it. */
const join = (payload: unknown, visitor = "203.0.113.1", origin: string | undefined = site) =>
  app.inject({ method: "POST", url: "/waitlist", payload: payload as never, headers: { "x-forwarded-for": visitor, ...(origin ? { origin } : {}) } });
const admin = (method: "GET" | "DELETE", url: string, payload?: unknown, headers: Record<string, string> = {}) =>
  app.inject({ method, url: `/admin/api/${url}`, payload: payload as never, headers: { cookie, ...headers } });
const emails = async () => (await db.query<{ email: string }>("select email from waitlist order by email")).map((row) => row.email);

test("an address is kept once, tidied, whatever is sent twice", async () => {
  const first = await join({ email: "  Sam@Example.com " });
  assert.equal(first.statusCode, 200);
  assert.deepEqual(first.json(), { ok: true });
  assert.equal(first.headers["access-control-allow-origin"], site, "the website's page may read the answer");

  const again = await join({ email: "sam@example.com" });
  assert.deepEqual([again.statusCode, again.json()], [200, { ok: true }], "the same answer, so nobody learns who is on the list");
  assert.deepEqual(await emails(), ["sam@example.com"]);
});

test("only the address and the time are stored", async () => {
  const columns = await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'waitlist' order by 1");
  assert.deepEqual(columns.map((row) => row.column_name), ["email", "joined_at"]);
});

test("what is not an email address is refused", async () => {
  for (const email of ["", "sam", "sam@", "@example.com", "sam@example", "sam example@example.com", "a,b@example.com\nx", `${"a".repeat(250)}@example.com`]) {
    assert.equal((await join({ email })).statusCode, 400, `"${email.slice(0, 30)}" should be refused`);
  }
  assert.equal((await join({})).statusCode, 400);
  assert.equal((await join("not json at all")).statusCode, 415, "only JSON is read");
  assert.deepEqual(await emails(), ["sam@example.com"]);
});

test("a program that fills in the hidden field is told yes and not kept", async () => {
  const response = await join({ email: "robot@example.com", website: "https://spam.example" });
  assert.deepEqual([response.statusCode, response.json()], [200, { ok: true }]);
  assert.ok(!(await emails()).includes("robot@example.com"));
});

test("only the website's own pages may post from a browser", async () => {
  const elsewhere = await join({ email: "eve@example.com" }, "203.0.113.2", "https://elsewhere.example");
  assert.equal(elsewhere.statusCode, 403);
  assert.equal(elsewhere.headers["access-control-allow-origin"], undefined);
  assert.ok(!(await emails()).includes("eve@example.com"));

  const ask = (origin: string) => app.inject({ method: "OPTIONS", url: "/waitlist", headers: { origin, "access-control-request-method": "POST" } });
  const allowed = await ask(site);
  assert.equal(allowed.statusCode, 204);
  assert.equal(allowed.headers["access-control-allow-origin"], site);
  assert.equal(allowed.headers["access-control-allow-headers"], "content-type");
  assert.equal((await ask("https://elsewhere.example")).statusCode, 403);
});

test("one visitor can sign up five times in an hour, and again an hour later", async () => {
  const visitor = "203.0.113.9";
  for (let index = 0; index < 5; index++) assert.equal((await join({ email: `friend${index}@example.com` }, visitor)).statusCode, 200);
  assert.equal((await join({ email: "friend5@example.com" }, visitor)).statusCode, 429);
  assert.equal((await join({ email: "other@example.com" }, "203.0.113.10")).statusCode, 200, "another visitor is not held up");
  assert.ok(!(await emails()).includes("friend5@example.com"));

  clock = new Date(clock.getTime() + 61 * 60_000);
  assert.equal((await join({ email: "friend5@example.com" }, visitor)).statusCode, 200);
});

test("the list needs the admin sign-in", async () => {
  for (const url of ["/admin/api/waitlist", "/admin/api/waitlist.csv"]) assert.equal((await app.inject({ method: "GET", url })).statusCode, 401);
  assert.equal((await app.inject({ method: "DELETE", url: "/admin/api/waitlist", payload: { email: "sam@example.com" } })).statusCode, 401);
  assert.ok((await emails()).includes("sam@example.com"));
});

test("the dashboard shows the list, newest first, with counts", async () => {
  const data = (await admin("GET", "waitlist")).json() as { total: number; week: number; today: number; days: { day: string; count: number }[]; people: { email: string; joinedAt: string }[]; page: number; pages: number };
  assert.equal(data.total, 8);
  assert.equal(data.week, 8);
  assert.equal(data.today, 8);
  assert.equal(data.people[0]!.email, "friend5@example.com", "the last one to join is first");
  assert.equal(data.people.at(-1)!.email, "sam@example.com");
  assert.deepEqual([data.page, data.pages], [1, 1]);
  assert.equal(data.days.length, 14);
  assert.deepEqual(data.days.at(-1), { day: "2026-12-29", count: 8 });
  assert.equal(data.days.reduce((sum, day) => sum + day.count, 0), 8);
});

test("the list comes in pages of 25", async () => {
  for (let index = 0; index < 30; index++) {
    await db.query("insert into waitlist (email, joined_at) values ($1, $2)", [`early${String(index).padStart(2, "0")}@example.com`, new Date(`2026-11-${String(index + 1).padStart(2, "0")}T12:00:00Z`)]);
  }
  const first = (await admin("GET", "waitlist")).json() as { total: number; week: number; people: unknown[]; pages: number };
  assert.deepEqual([first.total, first.week, first.people.length, first.pages], [38, 8, 25, 2]);
  const second = (await admin("GET", "waitlist?page=2")).json() as { people: { email: string }[]; page: number };
  assert.deepEqual([second.people.length, second.page], [13, 2]);
  assert.equal(second.people.at(-1)!.email, "early00@example.com");
  assert.equal(((await admin("GET", "waitlist?page=99")).json() as { page: number }).page, 2, "a page past the end is the last page");
});

test("the whole list downloads as a file", async () => {
  const response = await admin("GET", "waitlist.csv");
  assert.equal(response.statusCode, 200);
  assert.match(String(response.headers["content-type"]), /^text\/csv/);
  assert.match(String(response.headers["content-disposition"]), /attachment; filename="morrow-me-waitlist-2026-12-29\.csv"/);
  const lines = response.body.trim().split("\n");
  assert.equal(lines[0], "email,joined");
  assert.equal(lines.length, 39);
  assert.equal(lines[1], "early00@example.com,2026-11-01T12:00:00.000Z", "oldest first");
});

test("an address can be taken off the list, from the dashboard's own page only", async () => {
  const elsewhere = await admin("DELETE", "waitlist", { email: "sam@example.com" }, { origin: "https://elsewhere.example", host: "localhost:8787" });
  assert.equal(elsewhere.statusCode, 403);
  assert.ok((await emails()).includes("sam@example.com"));

  assert.equal((await admin("DELETE", "waitlist", { email: " Sam@Example.com" })).statusCode, 200);
  assert.ok(!(await emails()).includes("sam@example.com"));
  assert.equal((await admin("DELETE", "waitlist", { email: "sam@example.com" })).statusCode, 404);
  assert.equal((await admin("DELETE", "waitlist", {})).statusCode, 400);
});
