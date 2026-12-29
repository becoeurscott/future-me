import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { appleRevocationConfigured } from "./apple.ts";
import { config } from "./config.ts";
import { approaches } from "./behaviour.ts";
import { addDays, localDay, localMinutes, messageMinutes, streak, validTimeZone } from "./day.ts";
import type { DB } from "./db.ts";
import { allLessons } from "./lessons.ts";
import { appStatus, loadLock, lockSchema, saveLock, setupSteps } from "./lock.ts";
import { answerLines, answerText, catalogue, findGoal } from "./questions.ts";
import { profileSchema, situations } from "./types.ts";
import { voiceConfigured } from "./voice.ts";
import { currentVoiceId, readyVoices, standardVoiceId } from "./voices.ts";
import { allowanceFor } from "./plans.ts";
import { followUpRules, reviewRules, rules, situationNotes } from "./writer.ts";
import { registerWaitlistAdmin } from "./waitlist.ts";

// The admin dashboard: the page at /admin and the routes under /admin/api that feed it.
//
// The lists and totals show numbers and settings, and a person's first name so they can be found.
// What a person wrote and heard (setup answers, daily answers, message text, the recording's
// transcript, what the AI writer is given) is sent by one route only, /admin/api/people/:id/private,
// and every use of it is written to the server log. Keep private words out of every other route.

export interface AdminDeps {
  db: DB;
  now: () => Date;
  deleteAccount: (userId: string) => Promise<"deleted" | "voice_removal_failed">;
  /** What the AI writer would be given for this person's next message. Null before setup. */
  briefFor: (userId: string) => Promise<{ situation: string; brief: unknown; noticed: string[] } | null>;
}

const cookieName = "mm_admin";
const sessionHours = 12;
const pageSize = 25;
/** Wrong passwords allowed from one address before it has to wait. */
const triesAllowed = 8;
const waitMinutes = 10;

const files: Record<string, { file: string; type: string }> = {
  "": { file: "index.html", type: "text/html; charset=utf-8" },
  "app.css": { file: "app.css", type: "text/css; charset=utf-8" },
  "app.js": { file: "app.js", type: "text/javascript; charset=utf-8" },
  "icon.png": { file: "icon.png", type: "image/png" },
};
// The page lives beside src/ and dist/, so the same path works before and after a build.
const folder = new URL("../admin/", import.meta.url);

const pageRules = [
  "default-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

type Plan = "none" | "active" | "ending" | "expired";

interface PlanRow {
  status: string | null;
  product: string | null;
  expires_at: Date | null;
}

const feedbackKinds = ["helpful", "notForMe", "tooHarsh", "tooGeneric"] as const;

export async function registerAdmin(app: FastifyInstance, { db, now, deleteAccount, briefFor }: AdminDeps): Promise<void> {
  const password = config.adminPassword;
  if (!password) {
    if (config.adminPasswordTooShort) app.log.warn("ADMIN_PASSWORD is shorter than 12 characters, so the admin dashboard is off.");
    return;
  }
  const startedAt = now();

  // Its own signing key: a person's app session can never open the dashboard, and the other way round.
  const key = createHmac("sha256", config.sessionSecret).update("admin dashboard").digest();
  const digest = (value: string) => createHash("sha256").update(value).digest();
  const wanted = digest(password);

  const fail = (reply: FastifyReply, status: number, error: string) => reply.code(status).send({ error });

  async function signedIn(request: FastifyRequest): Promise<boolean> {
    const cookie = (request.headers.cookie ?? "").split(";").map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`));
    if (!cookie) return false;
    try {
      await jwtVerify(cookie.slice(cookieName.length + 1), key, { algorithms: ["HS256"], audience: "admin" });
      return true;
    } catch {
      return false;
    }
  }

  const cookie = (value: string, seconds: number) =>
    `${cookieName}=${value}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${seconds}${config.production ? "; Secure" : ""}`;

  /** A request that changes something must come from the dashboard's own page. */
  function fromThisSite(request: FastifyRequest): boolean {
    const origin = request.headers.origin;
    if (!origin) return true;
    try {
      return new URL(origin).host === request.headers.host;
    } catch {
      return false;
    }
  }

  const planOf = (row: PlanRow | undefined, at: Date): Plan => {
    if (!row?.status) return "none";
    if (row.status === "expired" || (row.expires_at && row.expires_at <= at)) return "expired";
    return row.status === "cancelled" ? "ending" : "active";
  };
  /** The SQL for "has a subscription that still gives access". $1 is the time now. */
  const liveSql = "s.status is not null and s.status <> 'expired' and (s.expires_at is null or s.expires_at > $1::timestamptz)";

  const goalTitle = (id: string | null) => (id ? (findGoal(id)?.title ?? "A goal of their own") : null);
  const iso = (at: Date) => at.toISOString();
  const utcDay = (at: Date) => at.toISOString().slice(0, 10);
  const lastDays = (today: string, count: number) => Array.from({ length: count }, (_, index) => addDays(today, index - count + 1));

  // MARK: The page

  for (const [path, { file, type }] of Object.entries(files)) {
    const send = async (_request: FastifyRequest, reply: FastifyReply) =>
      reply
        .header("content-security-policy", pageRules)
        .header("x-content-type-options", "nosniff")
        .header("x-frame-options", "DENY")
        .header("referrer-policy", "no-referrer")
        .header("x-robots-tag", "noindex, nofollow")
        .header("cache-control", "no-store")
        .type(type)
        .send(await readFile(new URL(file, folder)));
    app.get(`/admin/${path}`, send);
    if (path === "") app.get("/admin", send);
  }

  // MARK: Signing in

  const tries = new Map<string, { count: number; until: number }>();

  app.get("/admin/api/session", async (request) => ({ signedIn: await signedIn(request) }));

  app.post("/admin/api/login", async (request, reply) => {
    if (!fromThisSite(request)) return fail(reply, 403, "wrong_origin");
    const at = now().getTime();
    const seen = tries.get(request.ip);
    if (seen && seen.until > at && seen.count >= triesAllowed) return fail(reply, 429, "too_many_tries");
    const body = z.object({ password: z.string().min(1).max(200) }).safeParse(request.body);
    if (!body.success) return fail(reply, 400, "invalid_request");

    if (!timingSafeEqual(digest(body.data.password), wanted)) {
      const count = seen && seen.until > at ? seen.count + 1 : 1;
      tries.set(request.ip, { count, until: at + waitMinutes * 60_000 });
      return fail(reply, 401, "wrong_password");
    }
    tries.delete(request.ip);
    const token = await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setAudience("admin").setIssuedAt().setExpirationTime(`${sessionHours}h`).sign(key);
    return reply.header("set-cookie", cookie(token, sessionHours * 3600)).send({ ok: true });
  });

  app.post("/admin/api/logout", async (_request, reply) => reply.header("set-cookie", cookie("", 0)).send({ ok: true }));

  // MARK: Signed-in routes

  await app.register(async (api) => {
    api.addHook("preHandler", async (request, reply) => {
      if (!(await signedIn(request))) return fail(reply, 401, "sign_in_required");
      if (request.method !== "GET" && !fromThisSite(request)) return fail(reply, 403, "wrong_origin");
      reply.header("cache-control", "no-store");
    });

    const count = async (sql: string, params: unknown[] = []) => (await db.query<{ n: number }>(sql, params))[0]?.n ?? 0;

    async function feedbackCounts(where = "", params: unknown[] = []) {
      const rows = await db.query<{ feedback: string; n: number }>(
        `select feedback, count(*)::int as n from messages where feedback is not null ${where} group by feedback`, params);
      return Object.fromEntries(feedbackKinds.map((kind) => [kind, rows.find((row) => row.feedback === kind)?.n ?? 0]));
    }

    // Overview

    api.get("/admin/api/overview", async () => {
      const at = now();
      const today = utcDay(at);
      const days = lastDays(today, 30);
      const since = days[0]!;
      const sinceTime = `${since}T00:00:00Z`;
      const week = iso(new Date(at.getTime() - 7 * 86_400_000));
      const fortnight = iso(new Date(at.getTime() - 14 * 86_400_000));

      const [people, joined, written, checkIns, plans, goals, hours, latest, listeners, feedback] = await Promise.all([
        db.query<{ total: number; set_up: number; last7: number; previous7: number; test: number }>(
          `select count(*)::int as total, count(p.user_id)::int as set_up,
             count(*) filter (where u.created_at > $1::timestamptz)::int as last7,
             count(*) filter (where u.created_at > $2::timestamptz and u.created_at <= $1::timestamptz)::int as previous7,
             count(*) filter (where u.apple_sub like 'dev:%')::int as test
           from users u left join profiles p on p.user_id = u.id`, [week, fortnight]),
        db.query<{ day: string; n: number }>(
          "select to_char(created_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n from users where created_at >= $1::timestamptz group by 1", [sinceTime]),
        db.query<{ day: string; written: number; heard: number; library: number; extra: number }>(
          `select day, count(*)::int as written, count(heard_at)::int as heard,
             count(*) filter (where written_by = 'library')::int as library, count(*) filter (where slot is null)::int as extra
           from messages where day >= $1 group by day`, [since]),
        db.query<{ day: string; total: number; trained: number }>(
          "select day, count(*)::int as total, count(*) filter (where trained)::int as trained from checkins where day >= $1 group by day", [since]),
        db.query<PlanRow>("select status, product, expires_at from subscriptions"),
        db.query<{ goal: string | null; n: number }>("select data->>'goal' as goal, count(*)::int as n from profiles group by 1 order by 2 desc"),
        db.query<{ hour: number; n: number }>("select coalesce((data->>'messageHour')::int, 6) as hour, count(*)::int as n from profiles group by 1"),
        db.query<{ id: string; created_at: Date; first_name: string | null; goal: string | null; status: string | null; product: string | null; expires_at: Date | null }>(
          `select u.id, u.created_at, p.data->>'firstName' as first_name, p.data->>'goal' as goal, s.status, s.product, s.expires_at
           from users u left join profiles p on p.user_id = u.id left join subscriptions s on s.user_id = u.id
           order by u.created_at desc limit 5`),
        db.query<{ week: number; day: number }>(
          `select count(distinct user_id) filter (where heard_at > $1::timestamptz)::int as week,
             count(distinct user_id) filter (where heard_at > $2::timestamptz)::int as day from messages`,
          [week, iso(new Date(at.getTime() - 86_400_000))]),
        feedbackCounts("and day >= $1", [since]),
      ]);

      const planCounts: Record<Plan, number> = { none: 0, active: 0, ending: 0, expired: 0 };
      for (const row of plans) planCounts[planOf(row, at)] += 1;
      const pick = <T extends { day: string }>(rows: T[], day: string) => rows.find((row) => row.day === day);
      const series = days.map((day) => ({
        day,
        joined: pick(joined, day)?.n ?? 0,
        written: pick(written, day)?.written ?? 0,
        heard: pick(written, day)?.heard ?? 0,
        library: pick(written, day)?.library ?? 0,
        extra: pick(written, day)?.extra ?? 0,
        checkIns: pick(checkIns, day)?.total ?? 0,
        didIt: pick(checkIns, day)?.trained ?? 0,
      }));

      return {
        today,
        people: { total: people[0]?.total ?? 0, setUp: people[0]?.set_up ?? 0, last7: people[0]?.last7 ?? 0, previous7: people[0]?.previous7 ?? 0, test: people[0]?.test ?? 0 },
        plans: planCounts,
        listening: { week: listeners[0]?.week ?? 0, day: listeners[0]?.day ?? 0 },
        days: series,
        goals: goals.map((row) => ({ id: row.goal ?? "", title: goalTitle(row.goal) ?? "No goal yet", count: row.n })),
        hours: Array.from({ length: 24 }, (_, hour) => hours.find((row) => row.hour === hour)?.n ?? 0),
        feedback,
        latest: latest.map((row) => ({ id: row.id, joined: row.created_at, firstName: row.first_name ?? "", goal: goalTitle(row.goal), plan: planOf(row, at) })),
        status: { writer: config.writer.enabled, voice: voiceConfigured(), payments: Boolean(config.revenueCatSecret) },
      };
    });

    // People

    api.get("/admin/api/people", async (request, reply) => {
      const query = z
        .object({
          q: z.string().trim().max(60).default(""),
          show: z.enum(["all", "subscribers", "notSetUp", "quiet", "test"]).default("all"),
          page: z.coerce.number().int().min(1).max(10_000).default(1),
        })
        .safeParse(request.query);
      if (!query.success) return fail(reply, 400, "invalid_request");
      const at = now();
      const params: unknown[] = [iso(at)];
      const where: string[] = [];
      if (query.data.q) {
        // % and _ are searched for as typed, not as wildcards.
        params.push(`%${query.data.q.replace(/[\\%_]/g, "\\$&")}%`);
        where.push(`(p.data->>'firstName' ilike $${params.length} or u.id::text ilike $${params.length})`);
      }
      if (query.data.show === "subscribers") where.push(liveSql);
      if (query.data.show === "notSetUp") where.push("p.user_id is null");
      if (query.data.show === "test") where.push("u.apple_sub like 'dev:%'");
      if (query.data.show === "quiet") where.push("p.user_id is not null and (m.last_heard is null or m.last_heard < $1::timestamptz - interval '7 days')");

      const from = `from users u
        left join profiles p on p.user_id = u.id
        left join subscriptions s on s.user_id = u.id
        left join (select user_id, count(*)::int as messages, count(heard_at)::int as heard, max(heard_at) as last_heard from messages group by user_id) m on m.user_id = u.id
        where ${["$1::timestamptz is not null", ...where].join(" and ")}`;
      const total = await count(`select count(*)::int as n ${from}`, params);
      const rows = await db.query<{
        id: string; created_at: Date; test: boolean; first_name: string | null; goal: string | null; time_zone: string | null;
        status: string | null; product: string | null; expires_at: Date | null; messages: number | null; heard: number | null; last_heard: Date | null; set_up: boolean;
      }>(
        `select u.id, u.created_at, (u.apple_sub like 'dev:%') as test, p.data->>'firstName' as first_name, p.data->>'goal' as goal,
           p.data->>'timeZone' as time_zone, (p.user_id is not null) as set_up, s.status, s.product, s.expires_at, m.messages, m.heard, m.last_heard
         ${from} order by u.created_at desc, u.id limit ${pageSize} offset ${(query.data.page - 1) * pageSize}`, params);

      return {
        total,
        page: query.data.page,
        pages: Math.max(1, Math.ceil(total / pageSize)),
        people: rows.map((row) => ({
          id: row.id, joined: row.created_at, test: row.test, setUp: row.set_up, firstName: row.first_name ?? "", goal: goalTitle(row.goal),
          timeZone: row.time_zone, plan: planOf(row, at), messages: row.messages ?? 0, heard: row.heard ?? 0, lastHeard: row.last_heard,
        })),
      };
    });

    const personId = (request: FastifyRequest) => z.uuid().safeParse((request.params as { id?: string }).id);

    /** When their messages arrive, in their own time zone, and when the next one is due. */
    function scheduleOf(data: Record<string, unknown>, zone: string, at: Date, most: number) {
      const whole = (value: unknown, fallback: number) => (typeof value === "number" ? value : fallback);
      const times = messageMinutes(whole(data.messageHour, 6), whole(data.messageMinute, 30), Math.min(whole(data.messagesPerDay, 1), most));
      const minutes = localMinutes(at, zone);
      const upcoming = times.find((time) => time > minutes);
      const wait = upcoming !== undefined ? upcoming - minutes : 1440 - minutes + (times[0] ?? 390);
      const clock = (time: number) => `${String(Math.floor(time / 60)).padStart(2, "0")}:${String(time % 60).padStart(2, "0")}`;
      return {
        times: times.map(clock),
        next: new Date(Math.floor(at.getTime() / 60_000) * 60_000 + wait * 60_000),
        theirTime: typeof data.activityHour === "number" ? clock(data.activityHour * 60 + whole(data.activityMinute, 0)) : null,
        now: clock(minutes),
      };
    }

    api.get("/admin/api/people/:id", async (request, reply) => {
      const id = personId(request);
      if (!id.success) return fail(reply, 404, "not_found");
      const at = now();
      const [user, profiles, plan, voice, totals, checkIns, restored, notes, devices, recent, feedback, spent, paid, steps] = await Promise.all([
        db.query<{ created_at: Date; test: boolean; restore_credits: number; restores_used: number; app_build: string | null; seen_at: Date | null }>(
          "select created_at, (apple_sub like 'dev:%') as test, restore_credits, restores_used, app_build, seen_at from users where id = $1", [id.data]),
        db.query<{ data: Record<string, unknown> }>("select data from profiles where user_id = $1", [id.data]),
        db.query<PlanRow & { updated_at: Date }>("select status, product, expires_at, updated_at from subscriptions where user_id = $1", [id.data]),
        db.query<{ copy: boolean; consented_at: Date | null; transcript: boolean }>(
          "select voice_id is not null as copy, consented_at, about_me <> '' as transcript from voices where user_id = $1", [id.data]),
        db.query<{ day: string; written: number; heard: number; counted: number; favourites: number }>(
          `select day, count(*)::int as written, count(heard_at)::int as heard,
             count(*) filter (where slot is not null and heard_day = day)::int as counted, count(*) filter (where favourite)::int as favourites
           from messages where user_id = $1 group by day`, [id.data]),
        db.query<{ day: string; trained: boolean }>("select day, trained from checkins where user_id = $1", [id.data]),
        db.query<{ day: string }>("select day from streak_restores where user_id = $1", [id.data]),
        count("select count(*)::int as n from notes where user_id = $1", [id.data]),
        count("select count(*)::int as n from devices where user_id = $1", [id.data]),
        db.query<{ id: string; day: string; slot: number | null; situation: string; written_by: string; approach: string | null; heard_at: Date | null; favourite: boolean; feedback: string | null }>(
          "select id, day, slot, situation, written_by, approach, heard_at, favourite, feedback from messages where user_id = $1 order by created_at desc limit 12", [id.data]),
        feedbackCounts("and user_id = $1", [id.data]),
        db.query<{ kind: string; calls: number; tokens: number; characters: number; recent_calls: number; recent_tokens: number; recent_characters: number }>(
          `select kind, sum(calls)::int as calls, sum(tokens_in + tokens_out)::int as tokens, sum(characters)::int as characters,
             coalesce(sum(calls) filter (where day >= $2), 0)::int as recent_calls, coalesce(sum(tokens_in + tokens_out) filter (where day >= $2), 0)::int as recent_tokens,
             coalesce(sum(characters) filter (where day >= $2), 0)::int as recent_characters
           from spend where user_id = $1 group by kind`, [id.data, addDays(utcDay(at), -29)]),
        db.query<{ usd: number; payments: number; refunds: number; first_at: Date | null }>(
          `select coalesce(sum(usd), 0)::float8 as usd, count(*) filter (where usd > 0)::int as payments, count(*) filter (where usd < 0)::int as refunds, min(at) as first_at
           from payments where user_id = $1 and not sandbox`, [id.data]),
        db.query<{ step: string; reached_at: Date }>("select step, reached_at from setup_steps where user_id = $1", [id.data]),
      ]);
      if (!user[0]) return fail(reply, 404, "not_found");
      const furthest = setupSteps.map((step, index) => ({ ...step, index, reached: steps.find((row) => row.step === step.key)?.reached_at })).filter((step) => step.reached).at(-1);

      const data = profiles[0]?.data;
      const text = (value: unknown) => (typeof value === "string" ? value : "");
      const speaker = (data?.speaker ?? {}) as Record<string, unknown>;
      const zone = validTimeZone(text(data?.timeZone)) ? text(data?.timeZone) : "UTC";
      const today = localDay(at, zone);
      const heardDays = new Set(totals.filter((row) => row.counted > 0).map((row) => row.day));
      const checked = new Map(checkIns.map((row) => [row.day, row.trained]));
      const two = (value: unknown) => String(typeof value === "number" ? value : 0).padStart(2, "0");
      // What their plan lets through, whatever they picked in the app.
      const state = planOf(plan[0], at);
      const allowed = allowanceFor({ active: state === "active" || state === "ending", product: plan[0]?.product ?? null });

      return {
        id: id.data,
        joined: user[0].created_at,
        test: user[0].test,
        restoreCredits: user[0].restore_credits,
        restoresUsed: user[0].restores_used,
        profile: data
          ? {
              firstName: text(data.firstName),
              goal: goalTitle(text(data.goal)),
              timeZone: zone,
              days: Array.isArray(data.trainingDays) ? data.trainingDays : [],
              messageTime: `${two(data.messageHour ?? 6)}:${two(data.messageMinute ?? 30)}`,
              messagesPerDay: Math.min(typeof data.messagesPerDay === "number" ? data.messagesPerDay : 1, allowed.messagesPerDay),
              speaker: speaker.kind === "someone" ? "Someone they love" : "Their future self",
              voice: data.voiceMode === "own" ? "Their own voice" : text(speaker.voiceName) || "The standard voice",
              adult: data.isAdult === true,
            }
          : null,
        schedule: data ? scheduleOf(data, zone, at, allowed.messagesPerDay) : null,
        seenAt: user[0].seen_at,
        build: user[0].app_build,
        setup: { finished: Boolean(data), reported: steps.length > 0, furthest: furthest ? { label: furthest.label, at: furthest.reached, step: furthest.index + 1, of: setupSteps.length } : null },
        paid: { usd: paid[0]?.usd ?? 0, payments: paid[0]?.payments ?? 0, refunds: paid[0]?.refunds ?? 0, firstAt: paid[0]?.first_at ?? null },
        usage: spent.map((row) => ({ kind: row.kind, calls: row.calls, tokens: row.tokens, characters: row.characters, recent: { calls: row.recent_calls, tokens: row.recent_tokens, characters: row.recent_characters } })),
        plan: { state: planOf(plan[0], at), product: plan[0]?.product ?? null, expiresAt: plan[0]?.expires_at ?? null, updatedAt: plan[0]?.updated_at ?? null },
        voice: { copy: voice[0]?.copy ?? false, consentedAt: voice[0]?.consented_at ?? null, transcript: voice[0]?.transcript ?? false },
        numbers: {
          streak: streak(heardDays, new Set(restored.map((row) => row.day)), today),
          messages: totals.reduce((sum, row) => sum + row.written, 0),
          heard: totals.reduce((sum, row) => sum + row.heard, 0),
          favourites: totals.reduce((sum, row) => sum + row.favourites, 0),
          daysDone: checkIns.filter((row) => row.trained).length,
          checkIns: checkIns.length,
          notes,
          devices,
        },
        feedback,
        today,
        activity: lastDays(today, 28).map((day) => {
          const row = totals.find((item) => item.day === day);
          return { day, written: row?.written ?? 0, heard: row?.heard ?? 0, didIt: checked.get(day) ?? null };
        }),
        recent: recent.map((row) => ({
          id: row.id, day: row.day, extra: row.slot === null, situation: row.situation, writtenBy: row.written_by, approach: row.approach,
          heard: row.heard_at !== null, favourite: row.favourite, feedback: row.feedback,
        })),
      };
    });

    // A streak restore to make up for a problem on our side. The person uses it in the app.
    api.post("/admin/api/people/:id/credits", async (request, reply) => {
      const id = personId(request);
      const body = z.object({ add: z.number().int().min(1).max(5) }).safeParse(request.body);
      if (!id.success || !body.success) return fail(reply, 400, "invalid_request");
      const rows = await db.query<{ restore_credits: number }>(
        "update users set restore_credits = restore_credits + $2 where id = $1 and restore_credits + $2 <= 20 returning restore_credits", [id.data, body.data.add]);
      if (rows[0]) {
        app.log.info(`admin: gave ${body.data.add} streak restore(s) to ${id.data}`);
        return { restoreCredits: rows[0].restore_credits };
      }
      const known = await db.query("select 1 from users where id = $1", [id.data]);
      return fail(reply, known.length ? 409 : 404, known.length ? "too_many_credits" : "not_found");
    });

    // The same as Delete account in the app: the voice copy, Apple access and everything stored.
    api.delete("/admin/api/people/:id", async (request, reply) => {
      const id = personId(request);
      if (!id.success) return fail(reply, 404, "not_found");
      const known = await db.query("select 1 from users where id = $1", [id.data]);
      if (known.length === 0) return fail(reply, 404, "not_found");
      if ((await deleteAccount(id.data)) === "voice_removal_failed") return fail(reply, 502, "voice_removal_failed");
      app.log.info(`admin: deleted account ${id.data}`);
      return { ok: true };
    });

    // Messages: how they were made and how they landed. Never the words.

    api.get("/admin/api/messages", async (request, reply) => {
      const query = z
        .object({
          show: z.enum(["all", "notRight", "library", "extra", "waiting", ...feedbackKinds]).default("all"),
          page: z.coerce.number().int().min(1).max(10_000).default(1),
        })
        .safeParse(request.query);
      if (!query.success) return fail(reply, 400, "invalid_request");
      const since = addDays(utcDay(now()), -29);
      const filters: Record<string, string> = {
        all: "true", notRight: "m.feedback in ('notForMe', 'tooHarsh', 'tooGeneric')", library: "m.written_by = 'library'",
        extra: "m.slot is null", waiting: "m.heard_at is null",
      };
      const params: unknown[] = [];
      let where = filters[query.data.show];
      if (!where) {
        params.push(query.data.show);
        where = "m.feedback = $1";
      }

      const [total, rows, approaches, situations, feedback, writers] = await Promise.all([
        count(`select count(*)::int as n from messages m where ${where}`, params),
        db.query<{ id: string; user_id: string; first_name: string | null; day: string; slot: number | null; situation: string; written_by: string; approach: string | null; heard_at: Date | null; favourite: boolean; feedback: string | null }>(
          `select m.id, m.user_id, p.data->>'firstName' as first_name, m.day, m.slot, m.situation, m.written_by, m.approach, m.heard_at, m.favourite, m.feedback
           from messages m left join profiles p on p.user_id = m.user_id where ${where}
           order by m.created_at desc, m.id limit ${pageSize} offset ${(query.data.page - 1) * pageSize}`, params),
        db.query<{ approach: string; sent: number; heard: number; helpful: number; not_right: number }>(
          `select coalesce(approach, 'unknown') as approach, count(*)::int as sent, count(heard_at)::int as heard,
             count(*) filter (where feedback = 'helpful')::int as helpful, count(*) filter (where feedback in ('notForMe', 'tooHarsh', 'tooGeneric'))::int as not_right
           from messages where day >= $1 group by 1 order by 2 desc`, [since]),
        db.query<{ situation: string; sent: number; heard: number }>(
          "select situation, count(*)::int as sent, count(heard_at)::int as heard from messages where day >= $1 group by 1 order by 2 desc", [since]),
        feedbackCounts("and day >= $1", [since]),
        db.query<{ written_by: string; n: number }>("select written_by, count(*)::int as n from messages where day >= $1 group by 1", [since]),
      ]);

      return {
        total,
        page: query.data.page,
        pages: Math.max(1, Math.ceil(total / pageSize)),
        messages: rows.map((row) => ({
          id: row.id, person: { id: row.user_id, firstName: row.first_name ?? "" }, day: row.day, extra: row.slot === null, situation: row.situation,
          writtenBy: row.written_by, approach: row.approach, heard: row.heard_at !== null, favourite: row.favourite, feedback: row.feedback,
        })),
        approaches: approaches.map((row) => ({ approach: row.approach, sent: row.sent, heard: row.heard, helpful: row.helpful, notRight: row.not_right })),
        situations,
        feedback,
        writers: { ai: writers.find((row) => row.written_by === "ai")?.n ?? 0, library: writers.find((row) => row.written_by === "library")?.n ?? 0 },
      };
    });

    // Subscriptions

    api.get("/admin/api/plans", async () => {
      const at = now();
      const since = addDays(utcDay(at), -29);
      const [rows, people, events, credits] = await Promise.all([
        db.query<PlanRow & { user_id: string; first_name: string | null; updated_at: Date }>(
          `select s.user_id, p.data->>'firstName' as first_name, s.status, s.product, s.expires_at, s.updated_at
           from subscriptions s left join profiles p on p.user_id = s.user_id order by s.updated_at desc limit 200`),
        count("select count(*)::int as n from users"),
        db.query<{ day: string; n: number }>(
          "select to_char(received_at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n from webhook_events where received_at >= $1::timestamptz group by 1", [`${since}T00:00:00Z`]),
        db.query<{ waiting: number; used: number }>("select coalesce(sum(restore_credits), 0)::int as waiting, coalesce(sum(restores_used), 0)::int as used from users"),
      ]);
      const counts: Record<Plan, number> = { none: 0, active: 0, ending: 0, expired: 0 };
      const products = new Map<string, number>();
      for (const row of rows) {
        const state = planOf(row, at);
        counts[state] += 1;
        if (state === "active" || state === "ending") products.set(row.product ?? "Unknown", (products.get(row.product ?? "Unknown") ?? 0) + 1);
      }
      counts.none = Math.max(0, people - rows.length);
      return {
        people,
        counts,
        products: [...products].map(([product, n]) => ({ product, count: n })).sort((a, b) => b.count - a.count),
        rows: rows.map((row) => ({ person: { id: row.user_id, firstName: row.first_name ?? "" }, state: planOf(row, at), product: row.product, expiresAt: row.expires_at, updatedAt: row.updated_at })),
        events: lastDays(utcDay(at), 30).map((day) => ({ day, count: events.find((row) => row.day === day)?.n ?? 0 })),
        restores: { waiting: credits[0]?.waiting ?? 0, used: credits[0]?.used ?? 0 },
        connected: Boolean(config.revenueCatSecret),
        required: config.requireSubscription,
      };
    });

    // Voices

    api.get("/admin/api/voices", async () => {
      const [picked, speakers, voices, audio, setUp] = await Promise.all([
        db.query<{ voice: string | null; n: number }>(
          "select data->'speaker'->>'voiceId' as voice, count(*)::int as n from profiles where coalesce(data->>'voiceMode', 'standard') <> 'own' group by 1"),
        db.query<{ own: number; someone: number }>(
          `select count(*) filter (where data->>'voiceMode' = 'own')::int as own, count(*) filter (where data->'speaker'->>'kind' = 'someone')::int as someone from profiles`),
        db.query<{ copies: number; consents: number; transcripts: number; recordings: number }>(
          `select count(voice_id)::int as copies, count(consented_at)::int as consents, count(*) filter (where about_me <> '')::int as transcripts,
             count(recording)::int as recordings from voices`),
        db.query<{ files: number; bytes: number }>("select count(*)::int as files, coalesce(sum(octet_length(bytes)), 0)::float8 as bytes from audio"),
        count("select count(*)::int as n from profiles"),
      ]);
      const standard = standardVoiceId(config.voice.defaultVoiceId);
      const byVoice = new Map<string, number>();
      for (const row of picked) {
        const id = row.voice ? currentVoiceId(row.voice) : standard;
        byVoice.set(id, (byVoice.get(id) ?? 0) + row.n);
      }
      return {
        configured: voiceConfigured(),
        model: config.voice.model,
        setUp,
        standard,
        ready: readyVoices.map((voice) => ({ ...voice, picked: byVoice.get(voice.id) ?? 0 })),
        ownVoice: speakers[0]?.own ?? 0,
        someone: speakers[0]?.someone ?? 0,
        copies: voices[0]?.copies ?? 0,
        consents: voices[0]?.consents ?? 0,
        transcripts: voices[0]?.transcripts ?? 0,
        recordingsWaiting: voices[0]?.recordings ?? 0,
        audio: { files: audio[0]?.files ?? 0, bytes: audio[0]?.bytes ?? 0 },
      };
    });

    // The setup questions: what is asked, and how many people answer each one. Never the answers.

    api.get("/admin/api/setup", async () => {
      const [answered, goals, setUp] = await Promise.all([
        db.query<{ question: string; n: number }>("select key as question, count(*)::int as n from profiles, jsonb_object_keys(coalesce(data->'answers', '{}'::jsonb)) as key group by key"),
        db.query<{ goal: string | null; n: number }>("select data->>'goal' as goal, count(*)::int as n from profiles group by 1"),
        count("select count(*)::int as n from profiles"),
      ]);
      const known = new Set(catalogue.goals.map((goal) => goal.id));
      return {
        version: catalogue.version,
        setUp,
        lessons: allLessons.length,
        questions: catalogue.questions.map((question) => ({
          id: question.id, kind: question.kind, label: question.label, title: question.title, options: question.options.length, pick: question.max,
          optional: question.optional, followUp: question.followUp, later: question.later, conditional: question.showIf.length > 0 || Boolean(question.onlyIfFirst),
          answered: question.kind === "screen" ? null : (answered.find((row) => row.question === question.id)?.n ?? 0),
        })),
        goals: [
          ...catalogue.goals.map((goal) => ({ id: goal.id, title: goal.title, areas: goal.for, count: goals.find((row) => row.goal === goal.id)?.n ?? 0 })),
          { id: "custom", title: "A goal of their own", areas: [], count: goals.filter((row) => !row.goal || !known.has(row.goal)).reduce((sum, row) => sum + row.n, 0) },
        ],
      };
    });

    // What one person wrote and heard, and what the AI writer is given about them. The only route that
    // sends private words. Each use is written to the log.
    api.get("/admin/api/people/:id/private", async (request, reply) => {
      const id = personId(request);
      if (!id.success) return fail(reply, 404, "not_found");
      const [profiles, notes, checkIns, messages, voice] = await Promise.all([
        db.query<{ data: unknown }>("select data from profiles where user_id = $1", [id.data]),
        db.query<{ id: string; day: string; mood: string | null; text: string }>("select id, day, mood, text from notes where user_id = $1 order by created_at desc limit 60", [id.data]),
        db.query<{ day: string; trained: boolean; feeling: string | null; obstacle: string | null }>("select day, trained, feeling, obstacle from checkins where user_id = $1 order by day desc limit 60", [id.data]),
        db.query<{ id: string; day: string; slot: number | null; situation: string; script: string; theme: string; written_by: string; approach: string | null; lesson: string | null; heard_at: Date | null; favourite: boolean; feedback: string | null }>(
          "select id, day, slot, situation, script, theme, written_by, approach, lesson, heard_at, favourite, feedback from messages where user_id = $1 order by created_at desc limit 40", [id.data]),
        db.query<{ about_me: string }>("select about_me from voices where user_id = $1", [id.data]),
      ]);
      const known = await db.query("select 1 from users where id = $1", [id.data]);
      if (known.length === 0) return fail(reply, 404, "not_found");
      app.log.info(`admin: opened the private answers of ${id.data}`);

      const parsed = profiles[0] ? profileSchema.safeParse(profiles[0].data) : null;
      const profile = parsed?.success ? parsed.data : null;
      const brief = profile ? await briefFor(id.data).catch(() => null) : null;
      const someone = profile?.speaker.kind === "someone";
      return {
        answers: profile
          ? catalogue.questions.flatMap((question) => {
              const answer = profile.answers[question.id];
              return answer ? [{ id: question.id, question: question.title || question.label, answer: answerText(question, answer) }] : [];
            })
          : [],
        ownWords: profile
          ? {
              goal: profile.goal === "custom" ? profile.goalText : "",
              reasons: answerLines(profile.why),
              stoppedBefore: profile.stoppedBefore,
              askedBack: profile.followUps,
            }
          : null,
        speaker: profile && someone
          ? { name: profile.speaker.name, relation: profile.speaker.relation, callsThem: profile.speaker.callsYou, howTheyTalk: profile.speaker.personality, sayings: profile.speaker.sayings, moment: profile.speaker.memory }
          : null,
        notes,
        checkIns: checkIns.map((row) => ({ day: row.day, didIt: row.trained, feeling: row.feeling, obstacle: row.obstacle })),
        messages: messages.map((row) => ({
          id: row.id, day: row.day, extra: row.slot === null, slot: row.slot, situation: row.situation, script: row.script, theme: row.theme, writtenBy: row.written_by,
          approach: row.approach, lesson: row.lesson, heard: row.heard_at !== null, heardAt: row.heard_at, favourite: row.favourite, feedback: row.feedback,
        })),
        recording: voice[0]?.about_me ?? "",
        noticed: brief?.noticed ?? [],
        writer: brief ? { situation: brief.situation, brief: brief.brief } : null,
      };
    });

    // Where people stop: from account to subscription, and screen by screen through setup.

    api.get("/admin/api/journey", async (request, reply) => {
      const query = z.object({ days: z.enum(["7", "30", "90", "all"]).default("30") }).safeParse(request.query);
      if (!query.success) return fail(reply, 400, "invalid_request");
      const at = now();
      const since = query.data.days === "all" ? "1970-01-01T00:00:00Z" : iso(new Date(at.getTime() - Number(query.data.days) * 86_400_000));
      const [stages, reached, stopped] = await Promise.all([
        db.query<{ accounts: number; set_up: number; written: number; heard: number; returned: number; subscribed: number; paying: number }>(
          `select count(*)::int as accounts, count(p.user_id)::int as set_up,
             count(*) filter (where m.written > 0)::int as written, count(*) filter (where m.heard > 0)::int as heard,
             count(*) filter (where m.days_heard > 1)::int as returned, count(s.user_id)::int as subscribed,
             count(*) filter (where ${liveSql.replace("$1", "$2")})::int as paying
           from users u
           left join profiles p on p.user_id = u.id
           left join subscriptions s on s.user_id = u.id
           left join (select user_id, count(*) as written, count(heard_at) as heard, count(distinct heard_day) as days_heard from messages group by user_id) m on m.user_id = u.id
           where u.created_at >= $1::timestamptz`, [since, iso(at)]),
        db.query<{ step: string; n: number }>(
          "select t.step, count(*)::int as n from setup_steps t join users u on u.id = t.user_id where u.created_at >= $1::timestamptz group by t.step", [since]),
        // People who reported steps and have no profile: the last screen each one saw.
        db.query<{ user_id: string; step: string }>(
          `select t.user_id, t.step from setup_steps t join users u on u.id = t.user_id left join profiles p on p.user_id = u.id
           where u.created_at >= $1::timestamptz and p.user_id is null`, [since]),
      ]);
      const order = new Map(setupSteps.map((step, index) => [step.key, index]));
      const last = new Map<string, number>();
      for (const row of stopped) {
        const index = order.get(row.step);
        if (index !== undefined && index > (last.get(row.user_id) ?? -1)) last.set(row.user_id, index);
      }
      const stoppedAt = new Map<number, number>();
      for (const index of last.values()) stoppedAt.set(index, (stoppedAt.get(index) ?? 0) + 1);
      const row = stages[0];
      const reporting = new Set(stopped.map((item) => item.user_id)).size;
      return {
        days: query.data.days,
        stages: [
          { name: "Made an account", count: row?.accounts ?? 0 },
          { name: "Finished setup", count: row?.set_up ?? 0 },
          { name: "Got a first message", count: row?.written ?? 0 },
          { name: "Heard a message", count: row?.heard ?? 0 },
          { name: "Came back another day", count: row?.returned ?? 0 },
          { name: "Subscribed at some point", count: row?.subscribed ?? 0 },
          { name: "Subscribed now", count: row?.paying ?? 0 },
        ],
        steps: setupSteps.map((step, index) => ({ ...step, reached: reached.find((item) => item.step === step.key)?.n ?? 0, stopped: stoppedAt.get(index) ?? 0 })),
        reporting: Math.max(0, ...reached.map((item) => item.n)),
        unfinished: reporting,
      };
    });

    // Revenue, from what RevenueCat reports. US dollars, before the store's cut.

    api.get("/admin/api/revenue", async () => {
      const at = now();
      const today = utcDay(at);
      const since = `${addDays(today, -29)}T00:00:00Z`;
      const before = `${addDays(today, -59)}T00:00:00Z`;
      const [totals, days, products, latest, payers, sandbox] = await Promise.all([
        db.query<{ recent: number; previous: number; all_time: number; refunds: number; payments: number; first_at: Date | null }>(
          `select coalesce(sum(usd) filter (where at >= $1::timestamptz), 0)::float8 as recent,
             coalesce(sum(usd) filter (where at >= $2::timestamptz and at < $1::timestamptz), 0)::float8 as previous,
             coalesce(sum(usd), 0)::float8 as all_time,
             coalesce(sum(usd) filter (where usd < 0 and at >= $1::timestamptz), 0)::float8 as refunds,
             count(*) filter (where usd > 0 and at >= $1::timestamptz)::int as payments, min(at) as first_at
           from payments where not sandbox`, [since, before]),
        db.query<{ day: string; usd: number }>(
          "select to_char(at at time zone 'UTC', 'YYYY-MM-DD') as day, sum(usd)::float8 as usd from payments where not sandbox and at >= $1::timestamptz group by 1", [since]),
        db.query<{ product: string | null; usd: number; payments: number }>(
          "select product, sum(usd)::float8 as usd, count(*) filter (where usd > 0)::int as payments from payments where not sandbox and at >= $1::timestamptz group by product order by 2 desc", [since]),
        db.query<{ user_id: string | null; first_name: string | null; kind: string; product: string | null; usd: number; currency: string | null; period: string | null; at: Date }>(
          `select y.user_id, p.data->>'firstName' as first_name, y.kind, y.product, y.usd, y.currency, y.period, y.at
           from payments y left join profiles p on p.user_id = y.user_id where not y.sandbox order by y.at desc limit 25`),
        db.query<{ user_id: string; first_name: string | null; usd: number; payments: number }>(
          `select y.user_id, p.data->>'firstName' as first_name, sum(y.usd)::float8 as usd, count(*) filter (where y.usd > 0)::int as payments
           from payments y left join profiles p on p.user_id = y.user_id where not y.sandbox and y.user_id is not null group by y.user_id, p.data->>'firstName' order by 3 desc limit 8`),
        count("select count(*)::int as n from payments where sandbox"),
      ]);
      return {
        connected: Boolean(config.revenueCatSecret),
        since: totals[0]?.first_at ?? null,
        recent: totals[0]?.recent ?? 0,
        previous: totals[0]?.previous ?? 0,
        allTime: totals[0]?.all_time ?? 0,
        refunds: totals[0]?.refunds ?? 0,
        payments: totals[0]?.payments ?? 0,
        days: lastDays(today, 30).map((day) => ({ day, usd: days.find((row) => row.day === day)?.usd ?? 0 })),
        products: products.map((row) => ({ product: row.product, usd: row.usd, payments: row.payments })),
        latest: latest.map((row) => ({ person: row.user_id ? { id: row.user_id, firstName: row.first_name ?? "" } : null, kind: row.kind, product: row.product, usd: row.usd, currency: row.currency, period: row.period, at: row.at })),
        payers: payers.map((row) => ({ person: { id: row.user_id, firstName: row.first_name ?? "" }, usd: row.usd, payments: row.payments })),
        sandbox,
      };
    });

    // Usage: how much the app is used, and how much of the AI writer and the voice that takes.

    api.get("/admin/api/usage", async () => {
      const at = now();
      const today = utcDay(at);
      const since = addDays(today, -29);
      const [byDay, byKind, people, active, seen, builds, perPerson] = await Promise.all([
        db.query<{ day: string; tokens: number; characters: number; calls: number }>(
          "select day, sum(tokens_in + tokens_out)::int as tokens, sum(characters)::int as characters, sum(calls)::int as calls from spend where day >= $1 group by day", [since]),
        db.query<{ kind: string; calls: number; tokens_in: number; tokens_out: number; characters: number }>(
          "select kind, sum(calls)::int as calls, sum(tokens_in)::int as tokens_in, sum(tokens_out)::int as tokens_out, sum(characters)::int as characters from spend where day >= $1 group by kind order by kind", [since]),
        db.query<{ user_id: string; first_name: string | null; tokens: number; characters: number; calls: number; messages: number }>(
          `select d.user_id, p.data->>'firstName' as first_name, sum(d.tokens_in + d.tokens_out)::int as tokens, sum(d.characters)::int as characters, sum(d.calls)::int as calls,
             (select count(*) from messages m where m.user_id = d.user_id and m.day >= $1)::int as messages
           from spend d left join profiles p on p.user_id = d.user_id where d.day >= $1 group by d.user_id, p.data->>'firstName' order by 3 desc, 4 desc limit 12`, [since]),
        db.query<{ day: string; listeners: number; heard: number; extra: number }>(
          `select day, count(distinct user_id) filter (where heard_at is not null)::int as listeners, count(heard_at)::int as heard, count(*) filter (where slot is null)::int as extra
           from messages where day >= $1 group by day`, [since]),
        db.query<{ day: number; week: number; month: number; ever: number }>(
          `select count(*) filter (where seen_at > $1::timestamptz)::int as day, count(*) filter (where seen_at > $2::timestamptz)::int as week,
             count(*) filter (where seen_at > $3::timestamptz)::int as month, count(seen_at)::int as ever from users`,
          [iso(new Date(at.getTime() - 86_400_000)), iso(new Date(at.getTime() - 7 * 86_400_000)), iso(new Date(at.getTime() - 30 * 86_400_000))]),
        db.query<{ build: string | null; n: number }>("select app_build as build, count(*)::int as n from users group by app_build order by 2 desc"),
        db.query<{ people: number; notes: number; check_ins: number }>(
          `select (select count(distinct user_id) from messages where day >= $1 and heard_at is not null)::int as people,
             (select count(*) from notes where day >= $1)::int as notes, (select count(*) from checkins where day >= $1)::int as check_ins`, [since]),
      ]);
      const heard = active.reduce((sum, row) => sum + row.heard, 0);
      return {
        days: lastDays(today, 30).map((day) => {
          const cost = byDay.find((row) => row.day === day);
          const use = active.find((row) => row.day === day);
          return { day, tokens: cost?.tokens ?? 0, characters: cost?.characters ?? 0, calls: cost?.calls ?? 0, listeners: use?.listeners ?? 0, heard: use?.heard ?? 0, extra: use?.extra ?? 0 };
        }),
        kinds: byKind.map((row) => ({ kind: row.kind, calls: row.calls, tokensIn: row.tokens_in, tokensOut: row.tokens_out, characters: row.characters })),
        people: people.map((row) => ({ person: { id: row.user_id, firstName: row.first_name ?? "" }, tokens: row.tokens, characters: row.characters, calls: row.calls, messages: row.messages })),
        opened: { day: seen[0]?.day ?? 0, week: seen[0]?.week ?? 0, month: seen[0]?.month ?? 0, ever: seen[0]?.ever ?? 0 },
        listeners: perPerson[0]?.people ?? 0,
        heard,
        notes: perPerson[0]?.notes ?? 0,
        checkIns: perPerson[0]?.check_ins ?? 0,
        builds: builds.map((row) => ({ build: row.build, count: row.n })),
        models: { writer: config.writer.enabled ? config.writer.model : null, voice: voiceConfigured() ? config.voice.model : null },
      };
    });

    // The app lock: pause the app for everyone, or ask builds older than a number to update.

    const buildsInUse = () => db.query<{ build: string | null; n: number }>("select app_build as build, count(*)::int as n from users group by app_build order by 2 desc");

    api.get("/admin/api/lock", async () => {
      const [lock, builds] = await Promise.all([loadLock(db), buildsInUse()]);
      return { lock, builds: builds.map((row) => ({ build: row.build, count: row.n, locked: row.build !== null && appStatus({ ...lock, paused: false }, Number(row.build)).locked })) };
    });

    api.put("/admin/api/lock", async (request, reply) => {
      const body = lockSchema.safeParse(request.body);
      if (!body.success) return fail(reply, 422, "invalid_lock");
      // Asking people to update with nowhere to send them leaves them stuck on that screen.
      if (body.data.minimumBuild > 0 && !body.data.updateUrl) return fail(reply, 422, "update_link_needed");
      await saveLock(db, body.data);
      app.log.info(`admin: app lock set to paused=${body.data.paused}, minimum build ${body.data.minimumBuild}`);
      return { lock: body.data };
    });

    // What the AI writer works from: its rules, the kinds of day, the approaches and the lessons from reels.

    api.get("/admin/api/writer", async () => ({
      enabled: config.writer.enabled,
      model: config.writer.model,
      checkModel: config.writer.checkModel,
      rules,
      checkRules: reviewRules,
      askBackRules: followUpRules,
      situations: situations.map((situation) => ({ id: situation, note: situationNotes[situation] })),
      approaches,
      lessons: allLessons,
    }));

    // Waitlist

    registerWaitlistAdmin(api, { db, now });

    // System

    api.get("/admin/api/system", async () => {
      const at = now();
      const since = addDays(utcDay(at), -13);
      const tables = ["users", "profiles", "messages", "checkins", "notes", "subscriptions", "voices", "audio", "devices", "streak_restores", "webhook_events"];
      const [rows, usage] = await Promise.all([
        db.query<{ name: string; n: number }>(tables.map((name) => `select '${name}' as name, count(*)::int as n from ${name}`).join(" union all ")),
        db.query<{ day: string; kind: string; n: number }>("select day, kind, sum(count)::int as n from usage where day >= $1 group by day, kind", [since]),
      ]);
      const kinds = [...new Set(usage.map((row) => row.kind))].sort();
      return {
        startedAt,
        now: at,
        node: process.version,
        production: config.production,
        checks: [
          { name: "Message writer", ok: config.writer.enabled, on: config.writer.model, off: "No Claude key. Messages come from the built-in scripts.", setting: "ANTHROPIC_API_KEY" },
          { name: "Voice", ok: voiceConfigured(), on: config.voice.model, off: "No ElevenLabs key. Messages can be read but not played.", setting: "ELEVENLABS_API_KEY" },
          { name: "Subscription updates", ok: Boolean(config.revenueCatSecret), on: "RevenueCat can reach the server", off: "No webhook secret. Subscription changes are not received.", setting: "REVENUECAT_WEBHOOK_SECRET" },
          { name: "Apple access on delete", ok: appleRevocationConfigured(), on: "Cancelled when an account is deleted", off: "No Apple key. Accounts are deleted, Apple access stays.", setting: "APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY" },
          { name: "Database", ok: Boolean(config.databaseUrl), on: "Postgres", off: "Files on this computer. Set a Postgres address for production.", setting: "DATABASE_URL" },
        ],
        switches: [
          { name: "Daily messages need a subscription", on: config.requireSubscription, setting: "REQUIRE_SUBSCRIPTION" },
          { name: "Test sign-in without Apple", on: config.devLogin, setting: "DEV_LOGIN" },
        ],
        tables: tables.map((name) => ({ name, rows: rows.find((row) => row.name === name)?.n ?? 0 })),
        usage: { kinds, days: lastDays(utcDay(at), 14).map((day) => ({ day, counts: kinds.map((kind) => usage.find((row) => row.day === day && row.kind === kind)?.n ?? 0) })) },
        notBuilt: ["Push notifications: tokens are saved, nothing is sent yet.", "Messages are written when the app asks, not ahead of time."],
      };
    });
  });
}
