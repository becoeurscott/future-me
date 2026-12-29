import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { config } from "./config.ts";
import type { DB } from "./db.ts";

// The waiting list on the website (site/index.html). Before the app is on the App Store, people leave
// an email address to be told when it is. Only the address and the time are kept: no name, no network
// address. The dashboard's Waitlist screen lists them, removes one on request and downloads them all.

/** The website's addresses. Only pages on these may post to the list from a browser. */
const sites = ["https://morrowme.space", "https://www.morrowme.space", "https://morrowme.ebenezerdreamstudio.com"];
/** How many times one visitor may sign up in an hour, and how many sign-ups the list takes in an hour from everyone. */
const perVisitorAnHour = 5;
const everyoneAnHour = 500;
const hour = 3_600_000;
const pageSize = 25;

const signUp = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  // A field people never see. Programs that fill in every field give themselves away with it.
  website: z.string().max(500).optional(),
});

interface Deps {
  db: DB;
  now: () => Date;
}

const fail = (reply: FastifyReply, status: number, error: string) => reply.code(status).send({ error });

/** The open route the website posts to. */
export async function registerWaitlist(app: FastifyInstance, { db, now }: Deps): Promise<void> {
  /** True when the request may go on. A browser page says where it is from; anything else has no origin. */
  function fromTheWebsite(request: FastifyRequest, reply: FastifyReply): boolean {
    const origin = request.headers.origin;
    if (!origin) return true;
    const local = !config.production && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    if (!sites.includes(origin) && !local) return false;
    reply.header("access-control-allow-origin", origin).header("vary", "Origin");
    return true;
  }

  /** The visitor's address as the web server in front reports it. Used for counting only, never stored. */
  const visitor = (request: FastifyRequest) => String(request.headers["x-forwarded-for"] ?? "").split(",").pop()?.trim() || request.ip;

  const recent = new Map<string, number[]>();
  let everyone: number[] = [];
  function tooMany(who: string, at: number): boolean {
    everyone = everyone.filter((time) => time > at - hour);
    const mine = (recent.get(who) ?? []).filter((time) => time > at - hour);
    if (mine.length >= perVisitorAnHour || everyone.length >= everyoneAnHour) return true;
    mine.push(at);
    everyone.push(at);
    recent.set(who, mine);
    // Visitors who have not been back for an hour are forgotten.
    if (recent.size > 5000) for (const [key, times] of recent) if (!times.some((time) => time > at - hour)) recent.delete(key);
    return false;
  }

  // Browsers ask first whether a page on another address may post here.
  app.options("/waitlist", async (request, reply) => {
    if (!request.headers.origin || !fromTheWebsite(request, reply)) return fail(reply, 403, "wrong_origin");
    return reply
      .header("access-control-allow-methods", "POST")
      .header("access-control-allow-headers", "content-type")
      .header("access-control-max-age", "86400")
      .code(204)
      .send();
  });

  app.post("/waitlist", async (request, reply) => {
    if (!fromTheWebsite(request, reply)) return fail(reply, 403, "wrong_origin");
    const body = signUp.safeParse(request.body);
    if (!body.success) return fail(reply, 400, "invalid_email");
    // The answer is the same for a new address, one already on the list and a program caught by the
    // hidden field, so nobody can use this to learn who has signed up.
    if (body.data.website) return { ok: true };
    const at = now();
    if (tooMany(visitor(request), at.getTime())) return fail(reply, 429, "too_many_tries");
    await db.query("insert into waitlist (email, joined_at) values ($1, $2) on conflict (email) do nothing", [body.data.email, at]);
    return { ok: true };
  });
}

/** The dashboard's routes. `api` is the part of the admin that already checks the sign-in. */
export function registerWaitlistAdmin(api: FastifyInstance, { db, now }: Deps): void {
  const utcDay = (at: Date) => at.toISOString().slice(0, 10);

  api.get("/admin/api/waitlist", async (request) => {
    const asked = Number((request.query as { page?: string }).page);
    const at = now();
    const weekAgo = new Date(at.getTime() - 7 * 24 * hour);
    const [totals, daily] = await Promise.all([
      db.query<{ total: number; week: number; today: number }>(
        `select count(*)::int as total,
                count(*) filter (where joined_at > $1)::int as week,
                count(*) filter (where joined_at >= $2::timestamptz)::int as today
         from waitlist`,
        [weekAgo, `${utcDay(at)}T00:00:00Z`],
      ),
      db.query<{ day: string; n: number }>(
        "select to_char(joined_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n from waitlist where joined_at > $1 group by 1",
        [new Date(at.getTime() - 14 * 24 * hour)],
      ),
    ]);
    const total = totals[0]?.total ?? 0;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(pages, Math.max(1, Number.isInteger(asked) ? asked : 1));
    const people = await db.query<{ email: string; joined_at: Date }>(
      "select email, joined_at from waitlist order by joined_at desc, email limit $1 offset $2",
      [pageSize, (page - 1) * pageSize],
    );
    const days = Array.from({ length: 14 }, (_, index) => utcDay(new Date(at.getTime() - (13 - index) * 24 * hour)));
    return {
      total,
      week: totals[0]?.week ?? 0,
      today: totals[0]?.today ?? 0,
      days: days.map((day) => ({ day, count: daily.find((row) => row.day === day)?.n ?? 0 })),
      people: people.map((row) => ({ email: row.email, joinedAt: row.joined_at })),
      page,
      pages,
    };
  });

  // Every address, oldest first, as a file a mail program can read.
  api.get("/admin/api/waitlist.csv", async (_request, reply) => {
    const rows = await db.query<{ email: string; joined_at: Date }>("select email, joined_at from waitlist order by joined_at, email");
    // An address can't hold a comma, a quote or a line break once it has passed the check on the way in.
    const lines = ["email,joined", ...rows.map((row) => `${row.email},${new Date(row.joined_at).toISOString()}`)];
    return reply
      .type("text/csv; charset=utf-8")
      .header("content-disposition", `attachment; filename="morrow-me-waitlist-${utcDay(now())}.csv"`)
      .send(`${lines.join("\n")}\n`);
  });

  // For when someone asks to be taken off the list.
  api.delete("/admin/api/waitlist", async (request, reply) => {
    const body = z.object({ email: z.string().trim().toLowerCase().max(254) }).safeParse(request.body);
    if (!body.success) return fail(reply, 400, "invalid_request");
    const removed = await db.query("delete from waitlist where email = $1 returning email", [body.data.email]);
    if (!removed.length) return fail(reply, 404, "not_found");
    return { ok: true };
  });
}
