import { randomUUID, timingSafeEqual } from "node:crypto";
import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
import { z } from "zod";
import { appleRevocationConfigured, exchangeAppleCode, revokeAppleToken } from "./apple.ts";
import { learn, type Behaviour } from "./behaviour.ts";
import { issueSession, readSession, verifyAppleToken } from "./auth.ts";
import { config } from "./config.ts";
import { addDays, localDay, localMinutes, lostStreak, messageMinutes, streak, trainingStreak, weekdayIndex } from "./day.ts";
import { registerAdmin } from "./admin.ts";
import { registerWaitlist } from "./waitlist.ts";
import { appStatus, knownStep, loadLock } from "./lock.ts";
import type { DB } from "./db.ts";
import { lessonsFor } from "./lessons.ts";
import { answersWithoutFaith, catalogueFile, findQuestion } from "./questions.ts";
import { needsSupport, supportResources } from "./safety.ts";
import { recapScript, sampleLine } from "./scripts.ts";
import { allowanceFor } from "./plans.ts";
import { profileSchema, typedText, type Profile, type Situation } from "./types.ts";
import { cloneVoice, removeVoice, speak, speechKey, spokenText, transcribe, voiceConfigured, VoiceError } from "./voice.ts";
import { currentVoiceId, isReadyVoice, readyVoices, standardVoiceId, withCurrentVoice } from "./voices.ts";
import { askBack, describe, edges, writeMessage, type Meter, type WritingContext } from "./writer.ts";

declare module "fastify" {
  interface FastifyRequest {
    userId: string;
  }
}

interface MessageRow {
  id: string;
  day: string;
  slot: number | null;
  situation: Situation;
  script: string;
  theme: string;
  heard_at: Date | null;
  heard_day: string | null;
  favourite: boolean;
  feedback: string | null;
  created_at: Date;
}

/** Each of these costs an AI call, so a person can only do so many a day. */
const followUpsPerDay = 6;
const notesPerDay = 10;
const freshStartsPerDay = 3;
const consentVersion = "2026-12-v2";

/** Builds the HTTP server. The phone talks only to this; the keys for Claude and ElevenLabs stay here. */
export async function buildApp(db: DB, options: { logger?: boolean; now?: () => Date } = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: 1_000_000 });
  const now = options.now ?? (() => new Date());
  app.decorateRequest("userId", "");
  // Voice recordings arrive as a raw audio body.
  app.addContentTypeParser(/^(audio\/.+|application\/octet-stream)$/, { parseAs: "buffer", bodyLimit: 30_000_000 }, (_request, body, done) => done(null, body));

  const fail = (reply: FastifyReply, status: number, error: string, extra: Record<string, unknown> = {}) =>
    reply.code(status).send({ error, ...extra });

  // MARK: Shared lookups

  async function loadProfile(userId: string): Promise<Profile | null> {
    const rows = await db.query<{ data: unknown }>("select data from profiles where user_id = $1", [userId]);
    return rows[0] ? withCurrentVoice(profileSchema.parse(rows[0].data)) : null;
  }

  async function saveProfile(userId: string, profile: Profile): Promise<void> {
    await db.query(
      "insert into profiles (user_id, data) values ($1, $2::jsonb) on conflict (user_id) do update set data = excluded.data, updated_at = now()",
      [userId, JSON.stringify(profile)],
    );
  }

  /** The user's local day and minute, from the time zone in their profile. */
  function clock(profile: Profile) {
    const at = now();
    return { at, today: localDay(at, profile.timeZone), minutes: localMinutes(at, profile.timeZone) };
  }

  async function streakDays(userId: string) {
    const [heard, restored] = await Promise.all([
      // Only a message heard on its own day counts.
      db.query<{ day: string }>("select distinct day from messages where user_id = $1 and slot is not null and heard_day = day", [userId]),
      db.query<{ day: string }>("select day from streak_restores where user_id = $1", [userId]),
    ]);
    return { heard: new Set(heard.map((row) => row.day)), restored: new Set(restored.map((row) => row.day)) };
  }

  /** Whether they are paying right now, and for which plan. */
  async function subscription(userId: string): Promise<{ active: boolean; product: string | null }> {
    const rows = await db.query<{ status: string; product: string | null; expires_at: Date | null }>("select status, product, expires_at from subscriptions where user_id = $1", [userId]);
    const row = rows[0];
    const active = Boolean(row) && row!.status !== "expired" && (!row!.expires_at || row!.expires_at > now());
    return { active, product: row?.product ?? null };
  }
  const subscriptionActive = async (userId: string): Promise<boolean> => (await subscription(userId)).active;

  const present = (row: MessageRow) => ({
    id: row.id,
    day: row.day,
    slot: row.slot,
    situation: row.situation,
    script: row.script,
    heardAt: row.heard_at,
    countsForStreak: row.heard_day !== null && row.heard_day === row.day,
    favourite: row.favourite,
    feedback: row.feedback,
    createdAt: row.created_at,
    audio: `/messages/${row.id}/audio`,
  });

  const messageColumns = "id, day, slot, situation, script, theme, heard_at, heard_day, favourite, feedback, created_at";

  /** Counts one use. False when today's limit is reached. */
  async function spend(userId: string, day: string, kind: string, limit: number): Promise<boolean> {
    const rows = await db.query(
      `insert into usage (user_id, day, kind, count) values ($1, $2, $3, 1)
       on conflict (user_id, day, kind) do update set count = usage.count + 1 where usage.count < $4 returning count`,
      [userId, day, kind, limit],
    );
    return rows.length > 0;
  }

  /** Keeps count of what a person's use of the AI writer and the voice costs us: calls, tokens and characters. Never stops a request. */
  async function charge(userId: string, day: string, kind: string, used: { tokensIn?: number; tokensOut?: number; characters?: number }): Promise<void> {
    await db
      .query(
        `insert into spend (user_id, day, kind, calls, tokens_in, tokens_out, characters) values ($1, $2, $3, 1, $4, $5, $6)
         on conflict (user_id, day, kind) do update set calls = spend.calls + 1, tokens_in = spend.tokens_in + excluded.tokens_in,
           tokens_out = spend.tokens_out + excluded.tokens_out, characters = spend.characters + excluded.characters`,
        [userId, day, kind, used.tokensIn ?? 0, used.tokensOut ?? 0, used.characters ?? 0],
      )
      .catch(() => app.log.warn("usage could not be counted"));
  }
  const meterFor = (userId: string, day: string): Meter => (step, tokensIn, tokensOut) => void charge(userId, day, step, { tokensIn, tokensOut });
  const utcDay = () => now().toISOString().slice(0, 10);

  /** Which kind of day today is for this user. */
  async function situationFor(userId: string, profile: Profile, today: string): Promise<{ situation: Situation; trained: Set<string> }> {
    const rows = await db.query<{ day: string }>("select day from checkins where user_id = $1 and trained", [userId]);
    const trained = new Set(rows.map((row) => row.day));
    const first = await db.query<{ day: string | null }>("select min(day) as day from messages where user_id = $1", [userId]);
    const started = first[0]?.day;
    if (!started) return { situation: "dayOne", trained };
    if (!profile.trainingDays.includes(weekdayIndex(today))) return { situation: "restDay", trained };

    for (let offset = 1; offset <= 7; offset++) {
      const day = addDays(today, -offset);
      if (day < started) break;
      if (!profile.trainingDays.includes(weekdayIndex(day))) continue;
      if (!trained.has(day)) return { situation: "afterMiss", trained };
      break;
    }
    return { situation: trainingStreak(trained, profile.trainingDays, today) >= 3 ? "onStreak" : "gymDay", trained };
  }

  /** What this person's days have shown so far. Read again each time, so it is never out of date. */
  async function behaviourOf(userId: string, profile: Profile, today: string): Promise<Behaviour> {
    const [user, messages, checkIns, notes] = await Promise.all([
      db.query<{ noticed_after: string | null }>("select noticed_after from users where id = $1", [userId]),
      db.query<{ day: string; approach: string | null; heard: boolean; favourite: boolean; feedback: string | null }>(
        "select day, approach, heard_at is not null as heard, favourite, feedback from messages where user_id = $1 order by day desc, created_at desc", [userId]),
      db.query<{ day: string; trained: boolean; obstacle: string | null }>("select day, trained, obstacle from checkins where user_id = $1 order by day desc", [userId]),
      db.query<{ day: string; mood: string | null }>("select day, mood from notes where user_id = $1 order by created_at desc limit 60", [userId]),
    ]);
    // They can ask us to forget what we noticed. Only what came after counts then.
    const after = user[0]?.noticed_after ?? "";
    const kept = <T extends { day: string }>(rows: T[]) => rows.filter((row) => row.day > after);
    return learn({ today, plannedDays: profile.trainingDays, messages: kept(messages), checkIns: kept(checkIns), notes: kept(notes) });
  }

  /** Everything the writer is given about one person for one message. */
  async function writingContext(userId: string, profile: Profile, situation: Situation, slot: number | null, today: string, trained: Set<string>): Promise<WritingContext> {
    const since = addDays(today, -7);
    const [{ heard, restored }, checkIns, themes, voice, behaviour, used, notes, feedback] = await Promise.all([
      streakDays(userId),
      db.query<{ day: string; trained: boolean; feeling: string | null; obstacle: string | null }>(
        "select day, trained, feeling, obstacle from checkins where user_id = $1 and day >= $2 order by day desc",
        [userId, since],
      ),
      db.query<{ theme: string }>("select theme from messages where user_id = $1 and day >= $2 and theme <> ''", [userId, since]),
      db.query<{ about_me: string }>("select about_me from voices where user_id = $1", [userId]),
      behaviourOf(userId, profile, today),
      db.query<{ approach: string | null; lesson: string | null; script: string }>("select approach, lesson, script from messages where user_id = $1 order by created_at desc limit 20", [userId]),
      db.query<{ day: string; mood: string | null; text: string }>("select day, mood, text from notes where user_id = $1 order by created_at desc limit 12", [userId]),
      db.query<{ theme: string; feedback: string }>("select theme, feedback from messages where user_id = $1 and feedback is not null order by created_at desc limit 6", [userId]),
    ]);
    return {
      profile,
      situation,
      slot,
      aboutMe: voice[0]?.about_me ?? "",
      listeningStreak: streak(heard, restored, today),
      trainingStreak: trainingStreak(trained, profile.trainingDays, today),
      daysDone: trained.size,
      notes: notes.map((note) => (note.day === today ? { ...note, day: `${note.day} (today)` } : note)),
      feedback,
      recentCheckIns: checkIns,
      recentThemes: themes.map((row) => row.theme),
      recentMessages: used.slice(0, 4).map((row) => edges(row.script)),
      recentApproaches: used.slice(0, 4).flatMap((row) => row.approach ?? []),
      behaviour,
      lessons: lessonsFor(profile, used.slice(0, 4).flatMap((row) => row.lesson ?? []), undefined, situation),
    };
  }

  /** For the admin dashboard: exactly what the writer would be given for this person's next message. Null before setup. */
  async function briefFor(userId: string): Promise<{ situation: Situation; brief: unknown; noticed: string[] } | null> {
    const profile = await loadProfile(userId);
    if (!profile) return null;
    const { today } = clock(profile);
    const { situation, trained } = await situationFor(userId, profile, today);
    const context = await writingContext(userId, profile, situation, 0, today, trained);
    return { situation, brief: JSON.parse(describe(context)), noticed: context.behaviour.noticed };
  }

  /** Writes one message and stores it. If the same slot was written meanwhile, that one is returned. */
  async function createMessage(userId: string, profile: Profile, situation: Situation, slot: number | null, today: string, trained: Set<string>, wait?: number): Promise<MessageRow> {
    const written = await writeMessage(
      await writingContext(userId, profile, situation, slot, today, trained),
      Math.round(Date.parse(`${today}T00:00:00Z`) / 86_400_000) + (slot ?? 0),
      (note) => app.log.warn(note),
      wait,
      meterFor(userId, today),
    );

    const inserted = await db.query<MessageRow>(
      `insert into messages (id, user_id, day, slot, situation, script, theme, written_by, approach, lesson)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) on conflict do nothing returning ${messageColumns}`,
      [randomUUID(), userId, today, slot, situation, written.script, written.theme, written.writtenBy, written.approach, written.lesson],
    );
    if (inserted[0]) return inserted[0];
    const existing = await db.query<MessageRow>(`select ${messageColumns} from messages where user_id = $1 and day = $2 and slot = $3`, [userId, today, slot]);
    return existing[0]!;
  }

  /** The audio for some words in some voice, made once and kept. */
  async function audioFor(userId: string, text: string, situation: Situation, voiceId: string): Promise<Buffer> {
    const key = speechKey(text, situation, voiceId);
    const cached = await db.query<{ bytes: Uint8Array }>("select bytes from audio where key = $1", [key]);
    if (cached[0]) return Buffer.from(cached[0].bytes);
    const bytes = await speak(text, situation, voiceId);
    void charge(userId, utcDay(), "voice", { characters: spokenText(text, situation, voiceId).length });
    await db.query("insert into audio (key, user_id, bytes) values ($1, $2, $3) on conflict (key) do nothing", [key, userId, bytes]);
    return bytes;
  }

  /** Deletes the voice copy and everything stored for the person, and cancels the app's Sign in with Apple access. */
  async function deleteAccount(userId: string): Promise<"deleted" | "voice_removal_failed"> {
    const rows = await db.query<{ voice_id: string | null }>("select voice_id from voices where user_id = $1", [userId]);
    if (rows[0]?.voice_id && voiceConfigured()) {
      // If the voice copy can't be removed from the voice service, nothing is deleted here either,
      // so the request can be tried again and no copy is left behind unreachable.
      const removed = await removeVoice(rows[0].voice_id).then(() => true, () => false);
      if (!removed) return "voice_removal_failed";
    }
    const apple = await db.query<{ apple_refresh_token: string | null }>("select apple_refresh_token from users where id = $1", [userId]);
    if (apple[0]?.apple_refresh_token && appleRevocationConfigured()) {
      // If Apple can't be reached the account is still deleted: the person asked for their data to go.
      await revokeAppleToken(apple[0].apple_refresh_token).catch((error: unknown) =>
        app.log.warn(`Apple access was not cancelled: ${error instanceof Error ? error.message : "unknown"}`),
      );
    }
    // Everything else belongs to the user row and goes with it.
    await db.query("delete from users where id = $1", [userId]);
    return "deleted";
  }

  // MARK: Open routes

  app.get("/health", async () => ({ ok: true, writer: config.writer.enabled, voice: voiceConfigured(), voices: readyVoices.length }));

  async function signIn(appleSub: string) {
    const existing = await db.query<{ id: string }>("select id from users where apple_sub = $1", [appleSub]);
    const userId = existing[0]?.id ?? randomUUID();
    if (!existing[0]) await db.query("insert into users (id, apple_sub) values ($1, $2)", [userId, appleSub]);
    return { token: await issueSession(userId), userId, isNew: !existing[0] };
  }

  app.post("/auth/apple", async (request, reply) => {
    const body = z.object({ identityToken: z.string().min(20), authorizationCode: z.string().min(1).max(2000).optional() }).safeParse(request.body);
    if (!body.success) return fail(reply, 400, "invalid_request");
    let appleSub: string;
    try {
      appleSub = await verifyAppleToken(body.data.identityToken);
    } catch {
      return fail(reply, 401, "apple_token_rejected");
    }
    const session = await signIn(appleSub);
    if (body.data.authorizationCode && appleRevocationConfigured()) {
      // Only needed when the account is deleted, so a problem here never stops someone signing in.
      try {
        const refreshToken = await exchangeAppleCode(body.data.authorizationCode, appleSub);
        await db.query("update users set apple_refresh_token = $2 where id = $1", [session.userId, refreshToken]);
      } catch (error) {
        app.log.warn(`Apple code exchange failed: ${error instanceof Error ? error.message : "unknown"}`);
      }
    }
    return session;
  });

  // For testing on your own computer only. Off unless DEV_LOGIN=1, and never on in production.
  app.post("/auth/dev", async (request, reply) => {
    if (!config.devLogin) return fail(reply, 404, "not_found");
    const body = z.object({ deviceId: z.string().min(4).max(80) }).safeParse(request.body);
    if (!body.success) return fail(reply, 400, "invalid_request");
    return signIn(`dev:${body.data.deviceId}`);
  });

  // RevenueCat tells us when a subscription starts, renews, is cancelled or ends, and when a
  // streak restore is bought. It sends the shared secret in the Authorization header.
  app.post("/webhooks/subscription", async (request, reply) => {
    const secret = config.revenueCatSecret;
    if (!secret) return fail(reply, 503, "webhook_not_configured");
    const given = Buffer.from(String(request.headers.authorization ?? ""));
    const wanted = Buffer.from(secret);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return fail(reply, 401, "unauthorized");

    const body = z
      .object({
        event: z.object({
          id: z.string(),
          type: z.string(),
          // Some events, such as a transfer between accounts, name no single person.
          app_user_id: z.string().nullish(),
          product_id: z.string().nullish(),
          expiration_at_ms: z.number().nullish(),
          price: z.number().nullish(),
          currency: z.string().nullish(),
          period_type: z.string().nullish(),
          store: z.string().nullish(),
          environment: z.string().nullish(),
          event_timestamp_ms: z.number().nullish(),
        }),
      })
      .safeParse(request.body);
    if (!body.success) return fail(reply, 400, "invalid_request");
    const event = body.data.event;
    // RevenueCat's "send test event" button carries a made-up purchase. It is answered and nothing is kept.
    if (event.type === "TEST") return { ok: true, test: true };

    // Each event is applied once, however many times it is delivered.
    const fresh = await db.query("insert into webhook_events (id) values ($1) on conflict do nothing returning id", [event.id]);
    if (fresh.length === 0) return { ok: true, duplicate: true };

    const user = z.uuid().safeParse(event.app_user_id);
    const known = user.success ? await db.query("select 1 from users where id = $1", [user.data]) : [];
    const happened = new Date(event.event_timestamp_ms ?? now().getTime()).toISOString();

    // Money in and money back, in US dollars before the store's cut. Only a purchase or renewal counts as
    // money in and only a cancellation with a negative price (a refund) as money back, so nothing is counted twice.
    const paid = ["INITIAL_PURCHASE", "RENEWAL", "NON_RENEWING_PURCHASE"].includes(event.type) && (event.price ?? 0) > 0;
    const refunded = event.type === "CANCELLATION" && (event.price ?? 0) < 0;
    if (paid || refunded) {
      await db.query(
        `insert into payments (event_id, user_id, kind, product, usd, currency, period, store, sandbox, at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz) on conflict do nothing`,
        [event.id, known.length ? user.data : null, refunded ? "REFUND" : event.type, event.product_id ?? null, event.price, event.currency ?? null,
          event.period_type ?? null, event.store ?? null, event.environment === "SANDBOX", happened],
      );
    }
    if (known.length === 0) return { ok: true, ignored: "unknown_user" };

    const expires = event.expiration_at_ms ? new Date(event.expiration_at_ms) : null;
    const status: Record<string, string> = {
      INITIAL_PURCHASE: "active", RENEWAL: "active", UNCANCELLATION: "active", PRODUCT_CHANGE: "active",
      CANCELLATION: "cancelled", BILLING_ISSUE: "cancelled", EXPIRATION: "expired",
    };
    if (event.type === "NON_RENEWING_PURCHASE" && event.product_id?.includes("streak_restore")) {
      await db.query("update users set restore_credits = restore_credits + 1 where id = $1", [user.data]);
    } else if (status[event.type]) {
      // Events can arrive late and out of order. One that is older than what is already stored changes nothing,
      // so an old "ended" never undoes a newer renewal.
      await db.query(
        `insert into subscriptions (user_id, status, product, expires_at, event_at) values ($1, $2, $3, $4, $5::timestamptz)
         on conflict (user_id) do update set status = excluded.status, product = excluded.product, expires_at = excluded.expires_at,
           event_at = excluded.event_at, updated_at = now()
         where subscriptions.event_at is null or subscriptions.event_at <= excluded.event_at`,
        [user.data, status[event.type], event.product_id ?? null, expires, happened],
      );
    }
    return { ok: true };
  });

  // Whether this build of the app may run. The dashboard can pause the app or ask old builds to update.
  // Nothing personal: the app asks before anyone has signed in, and carries on if it gets no answer.
  app.get("/app/status", async (request) => {
    // The app sends its build number in a header; a link can carry it as ?build= too.
    const sent = (request.query as { build?: unknown }).build ?? request.headers["x-app-build"];
    const build = z.coerce.number().int().min(0).max(1_000_000).safeParse(sent);
    return appStatus(await loadLock(db), sent !== undefined && build.success ? build.data : null);
  });

  // The setup questions. Nothing personal: the app reads them before anyone has signed in.
  app.get("/onboarding", async (_request, reply) => reply.header("cache-control", "public, max-age=300").send(catalogueFile));

  // MARK: Signed-in routes

  await app.register(async (api) => {
    api.addHook("preHandler", async (request, reply) => {
      const header = request.headers.authorization ?? "";
      const userId = header.startsWith("Bearer ") ? await readSession(header.slice(7)) : null;
      const known = userId ? await db.query<{ app_build: string | null; seen_at: Date | null }>("select app_build, seen_at from users where id = $1", [userId]) : [];
      if (!userId || !known[0]) return fail(reply, 401, "sign_in_required");
      request.userId = userId;

      // When they last opened the app and with which build, noted at most once an hour.
      const sent = String(request.headers["x-app-build"] ?? "");
      const build = /^\d{1,7}$/.test(sent) ? sent : known[0].app_build;
      const at = now();
      if (build !== known[0].app_build || !known[0].seen_at || at.getTime() - known[0].seen_at.getTime() > 3_600_000) {
        await db.query("update users set app_build = $2, seen_at = $3::timestamptz where id = $1", [userId, build, at.toISOString()]);
      }
    });

    /** Sends back the profile or a "set up first" error. */
    async function requireProfile(userId: string, reply: FastifyReply): Promise<Profile | null> {
      const profile = await loadProfile(userId);
      if (!profile) fail(reply, 409, "profile_required");
      return profile;
    }

    // Profile

    api.get("/profile", async (request) => {
      const [profile, voice, active] = await Promise.all([
        loadProfile(request.userId),
        db.query<{ voice_id: string | null; consented_at: Date | null; about_me: string }>("select voice_id, consented_at, about_me from voices where user_id = $1", [request.userId]),
        subscriptionActive(request.userId),
      ]);
      return {
        profile,
        voice: { hasOwnVoice: Boolean(voice[0]?.voice_id), consentedAt: voice[0]?.consented_at ?? null, hasTranscript: Boolean(voice[0]?.about_me) },
        subscriptionActive: active,
      };
    });

    api.put("/profile", async (request, reply) => {
      const parsed = profileSchema.safeParse(request.body);
      if (!parsed.success) return fail(reply, 422, "invalid_profile", { issues: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) });
      const profile = withCurrentVoice(parsed.data);

      // Text about self-harm or not eating gets support resources, and is not saved for the writer.
      if (needsSupport(typedText(profile))) {
        return fail(reply, 422, "support", { resources: supportResources });
      }
      // A chosen voice must be one of the ready-made ones, never someone else's voice copy.
      if (profile.speaker.voiceId && voiceConfigured() && !isReadyVoice(profile.speaker.voiceId)) return fail(reply, 422, "unknown_voice");
      await saveProfile(request.userId, profile);
      return { profile };
    });

    // Setup: which screen they have reached, so we can see where setup is hard to finish. Never what they answered.
    api.post("/setup/progress", async (request, reply) => {
      const body = z.object({ steps: z.array(z.string().max(60)).min(1).max(80) }).safeParse(request.body);
      if (!body.success) return fail(reply, 400, "invalid_request");
      // Only screens the app really has are kept, so nothing a person typed can arrive this way.
      const steps = [...new Set(body.data.steps.filter(knownStep))];
      if (steps.length > 0) {
        await db.query(
          "insert into setup_steps (user_id, step, reached_at) select $1, step, $3::timestamptz from unnest($2::text[]) as step on conflict do nothing",
          [request.userId, steps, now().toISOString()],
        );
      }
      return { ok: true };
    });

    // Setup: a question or two back about something the person wrote. Nothing is stored here.
    api.post("/onboarding/follow-up", async (request, reply) => {
      const body = z
        .object({
          question: z.string().max(40),
          text: z.string().trim().min(1).max(600),
          answered: z.record(z.string().max(40), z.object({ choices: z.array(z.string().max(40)).max(12).default([]), text: z.string().trim().max(600).default("") })).default({}),
        })
        .safeParse(request.body);
      const question = body.success ? findQuestion(body.data.question) : undefined;
      if (!body.success || !question?.followUp) return fail(reply, 400, "invalid_request");
      if (needsSupport(body.data.text)) return fail(reply, 422, "support", { resources: supportResources });
      if (!(await spend(request.userId, now().toISOString().slice(0, 10), "follow-up", followUpsPerDay))) return { questions: [] };
      const already = answersWithoutFaith(body.data.answered);
      return { questions: await askBack(question.title, body.data.text, already, (note) => app.log.warn(note), meterFor(request.userId, utcDay())) };
    });

    // "How are you really doing?" and what the app remembers

    const noteBody = z.object({ mood: z.enum(["good", "steady", "tired", "low", "overwhelmed"]).nullish(), text: z.string().trim().max(600).default("") });
    const noteColumns = "id, day, mood, text";

    api.post("/notes", async (request, reply) => {
      const body = noteBody.safeParse(request.body);
      if (!body.success || (!body.data.mood && !body.data.text)) return fail(reply, 400, "invalid_request");
      if (needsSupport(body.data.text)) return fail(reply, 422, "support", { resources: supportResources });
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      const { today } = clock(profile);
      if (!(await spend(request.userId, today, "note", notesPerDay))) return fail(reply, 429, "daily_limit_reached");
      const [note] = await db.query(
        `insert into notes (id, user_id, day, mood, text) values ($1, $2, $3, $4, $5) returning ${noteColumns}`,
        [randomUUID(), request.userId, today, body.data.mood ?? null, body.data.text],
      );

      // A message that is waiting to be heard is written again with this in mind, once a day.
      return { note, replaced: await takeBackWaiting(request.userId, today, "rewrite", 1) };
    });

    /** Removes today's newest message if it hasn't been heard, so it is written again when the app next asks. Its id, or null. */
    async function takeBackWaiting(userId: string, today: string, kind: "rewrite" | "speaker", limit: number): Promise<string | null> {
      if (config.requireSubscription && !(await subscriptionActive(userId))) return null;
      const latest = await db.query<MessageRow>(`select ${messageColumns} from messages where user_id = $1 and day = $2 and slot is not null order by slot desc limit 1`, [userId, today]);
      if (!latest[0] || latest[0].heard_at || (kind === "rewrite" && latest[0].situation === "dayOne") || !(await spend(userId, today, kind, limit))) return null;
      const gone = await db.query("delete from messages where id = $1 and heard_at is null returning id", [latest[0].id]);
      return gone.length > 0 ? latest[0].id : null;
    }

    // After choosing someone else to hear from: today's waiting message is written again, by them.
    api.post("/messages/today/again", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      return { replaced: await takeBackWaiting(request.userId, clock(profile).today, "speaker", freshStartsPerDay) };
    });

    // Everything remembered besides the profile: past notes, what was said in the voice recording, and
    // what their days have shown.
    api.get("/notes", async (request) => {
      const profile = await loadProfile(request.userId);
      const [notes, voice] = await Promise.all([
        db.query(`select ${noteColumns} from notes where user_id = $1 order by created_at desc limit 200`, [request.userId]),
        db.query<{ about_me: string }>("select about_me from voices where user_id = $1", [request.userId]),
      ]);
      const noticed = profile ? (await behaviourOf(request.userId, profile, clock(profile).today)).noticed : [];
      return { notes, recording: voice[0]?.about_me ?? "", noticed };
    });

    // Forgets what their days have shown. Their check-ins and history stay; only later days count from here.
    api.delete("/noticed", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      await db.query("update users set noticed_after = $2 where id = $1", [request.userId, clock(profile).today]);
      return { ok: true };
    });

    api.delete("/voice/transcript", async (request) => {
      await db.query("update voices set about_me = '' where user_id = $1", [request.userId]);
      return { ok: true };
    });

    api.put<{ Params: { id: string } }>("/notes/:id", async (request, reply) => {
      const body = z.object({ text: z.string().trim().max(600) }).safeParse(request.body);
      if (!body.success || !z.uuid().safeParse(request.params.id).success) return fail(reply, 400, "invalid_request");
      if (needsSupport(body.data.text)) return fail(reply, 422, "support", { resources: supportResources });
      const rows = await db.query(`update notes set text = $3 where id = $1 and user_id = $2 returning ${noteColumns}`, [request.params.id, request.userId, body.data.text]);
      return rows[0] ? { note: rows[0] } : fail(reply, 404, "not_found");
    });

    api.delete<{ Params: { id: string } }>("/notes/:id", async (request, reply) => {
      if (!z.uuid().safeParse(request.params.id).success) return fail(reply, 400, "invalid_request");
      await db.query("delete from notes where id = $1 and user_id = $2", [request.params.id, request.userId]);
      return { ok: true };
    });

    // Voice

    api.post("/voice/consent", async (request, reply) => {
      const body = z.object({ version: z.string().max(40) }).safeParse(request.body);
      if (!body.success) return fail(reply, 400, "invalid_request");
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      if (!profile.isAdult) return fail(reply, 403, "adults_only");
      await db.query(
        `insert into voices (user_id, consent_version, consented_at) values ($1, $2, now())
         on conflict (user_id) do update set consent_version = excluded.consent_version, consented_at = now()`,
        [request.userId, body.data.version],
      );
      return { ok: true, currentVersion: consentVersion };
    });

    api.post("/voice/samples", async (request, reply) => {
      const recording = request.body;
      if (!Buffer.isBuffer(recording) || recording.length < 10_000) return fail(reply, 400, "recording_required");
      const consent = await db.query<{ consented_at: Date | null }>("select consented_at from voices where user_id = $1", [request.userId]);
      if (!consent[0]?.consented_at) return fail(reply, 403, "consent_required");

      let aboutMe = "";
      let support = false;
      let problem: string | undefined;
      if (voiceConfigured()) {
        try {
          const text = await transcribe(recording);
          void charge(request.userId, utcDay(), "transcribe", {});
          support = needsSupport(text);
          aboutMe = support ? "" : text;
        } catch (error) {
          problem = error instanceof VoiceError ? error.message : "The recording could not be written down.";
        }
      }
      await db.query("update voices set recording = $2, about_me = $3 where user_id = $1", [request.userId, recording, aboutMe]);
      return { ok: true, transcribed: Boolean(aboutMe), ...(support ? { support: true, resources: supportResources } : {}), ...(problem ? { problem } : {}) };
    });

    api.post("/voice/clone", async (request, reply) => {
      const rows = await db.query<{ recording: Uint8Array | null; voice_id: string | null }>("select recording, voice_id from voices where user_id = $1", [request.userId]);
      const row = rows[0];
      if (!row?.recording) return fail(reply, 409, "recording_required");
      if (!voiceConfigured()) {
        // No voice service: the recording is not kept, and messages can only be read.
        await db.query("update voices set recording = null where user_id = $1", [request.userId]);
        return { ok: true, hasOwnVoice: false, preview: true };
      }
      try {
        // The voice is named with a random tag, never with the person's name.
        const voiceId = await cloneVoice(Buffer.from(row.recording), `Morrow me voice ${randomUUID().slice(0, 6)}`);
        void charge(request.userId, utcDay(), "clone", {});
        // The original recording is removed once the voice copy exists.
        await db.query("update voices set voice_id = $2, recording = null where user_id = $1", [request.userId, voiceId]);
        if (row.voice_id) await removeVoice(row.voice_id).catch(() => app.log.warn("an old voice copy could not be removed"));
        return { ok: true, hasOwnVoice: true };
      } catch (error) {
        return fail(reply, 502, "voice_failed", { problem: error instanceof VoiceError ? error.message : "The voice could not be created." });
      }
    });

    api.delete("/voice", async (request, reply) => {
      const rows = await db.query<{ voice_id: string | null }>("select voice_id from voices where user_id = $1", [request.userId]);
      if (rows[0]?.voice_id && voiceConfigured()) {
        // If the voice copy can't be removed from the voice service, nothing is deleted here either,
        // so the request can be tried again and no copy is left behind unreachable.
        const removed = await removeVoice(rows[0].voice_id).then(() => true, () => false);
        if (!removed) return fail(reply, 502, "voice_removal_failed");
      }
      await db.query("delete from voices where user_id = $1", [request.userId]);
      await db.query("delete from audio where user_id = $1", [request.userId]);
      const profile = await loadProfile(request.userId);
      if (profile) await saveProfile(request.userId, { ...profile, voiceMode: "standard" });
      return { ok: true };
    });

    api.get("/voices", async () => ({ configured: voiceConfigured(), voices: voiceConfigured() ? readyVoices : [] }));

    api.get<{ Params: { id: string } }>("/voices/:id/sample", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      if (!voiceConfigured()) return fail(reply, 404, "no_voice");
      try {
        const voiceId = currentVoiceId(request.params.id);
        if (!isReadyVoice(voiceId)) return fail(reply, 404, "unknown_voice");
        const bytes = await audioFor(request.userId, sampleLine(profile), "dayOne", voiceId);
        return reply.type("audio/mpeg").send(bytes);
      } catch (error) {
        return fail(reply, 502, "voice_failed", { problem: error instanceof VoiceError ? error.message : "The sample could not be made." });
      }
    });

    // Messages

    api.post("/messages/first", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      const { today } = clock(profile);
      // Safe to ask for again during setup: an unheard first message is replaced.
      const existing = await db.query<MessageRow>(`select ${messageColumns} from messages where user_id = $1 and day = $2 and slot = 0`, [request.userId, today]);
      if (existing[0]?.heard_at) return { message: present(existing[0]) };
      if (existing[0]) await db.query("delete from messages where id = $1", [existing[0].id]);
      const total = await db.query<{ count: string }>("select count(*) as count from messages where user_id = $1", [request.userId]);
      const { situation, trained } = Number(total[0]?.count ?? 0) === 0 ? { situation: "dayOne" as const, trained: new Set<string>() } : await situationFor(request.userId, profile, today);
      return { message: present(await createMessage(request.userId, profile, situation, 0, today, trained)) };
    });

    api.get("/messages/today", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      const { at, today, minutes } = clock(profile);
      // The plan decides how many a day at most. What they chose is kept, in case they change plan.
      const plan = await subscription(request.userId);
      const perDay = Math.min(profile.messagesPerDay, allowanceFor(plan).messagesPerDay);
      const times = messageMinutes(profile.messageHour, profile.messageMinute, perDay);
      // The first message is there from the start of the day; the others arrive at their times.
      const due = Math.max(1, times.filter((time) => time <= minutes).length);

      let rows = await db.query<MessageRow>(`select ${messageColumns} from messages where user_id = $1 and day = $2 and slot is not null order by slot`, [request.userId, today]);
      if (rows.length < due) {
        if (config.requireSubscription && !plan.active) {
          const any = await db.query("select 1 from messages where user_id = $1 limit 1", [request.userId]);
          if (any.length > 0) return fail(reply, 402, "subscription_required");
        }
        const { situation, trained } = await situationFor(request.userId, profile, today);
        // Several can be due at once. Together they must be ready before the app stops waiting.
        const wait = Math.floor(90_000 / (due - rows.length));
        for (let slot = rows.length; slot < due; slot++) {
          rows.push(await createMessage(request.userId, { ...profile, messagesPerDay: perDay }, situation, slot, today, trained, Math.min(wait, 80_000)));
        }
        rows = rows.sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0));
      }

      const minute = Math.floor(at.getTime() / 60_000) * 60_000;
      const upcoming = times.find((time, index) => index >= rows.length && time > minutes);
      const nextIn = upcoming !== undefined ? upcoming - minutes : 1440 - minutes + (times[0] ?? 390);
      return {
        messages: rows.map(present),
        nextMessageAt: new Date(minute + nextIn * 60_000),
        deadline: new Date(minute + (1440 - minutes) * 60_000),
      };
    });

    api.post("/messages/on-demand", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      // Each one costs an AI call and a voice call, so only people who pay can ask for extras, and only on a plan that has them.
      const plan = await subscription(request.userId);
      if (config.requireSubscription && !plan.active) return fail(reply, 402, "subscription_required");
      const extras = allowanceFor(plan).extrasPerDay;
      if (extras === 0) return fail(reply, 403, "not_in_plan", { left: 0 });
      const { today } = clock(profile);
      const used = await db.query<{ count: string }>("select count(*) as count from messages where user_id = $1 and day = $2 and slot is null", [request.userId, today]);
      const count = Number(used[0]?.count ?? 0);
      if (count >= extras) return fail(reply, 429, "daily_limit_reached", { left: 0 });
      const { trained } = await situationFor(request.userId, profile, today);
      const row = await createMessage(request.userId, profile, "struggling", null, today, trained);
      return { message: present(row), left: extras - count - 1 };
    });

    api.get("/messages", async (request) => {
      const rows = await db.query<MessageRow>(`select ${messageColumns} from messages where user_id = $1 order by created_at desc limit 200`, [request.userId]);
      return { messages: rows.map(present) };
    });

    api.post<{ Params: { id: string } }>("/messages/:id/heard", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      const { today } = clock(profile);
      const rows = await db.query<MessageRow>(
        `update messages set heard_at = coalesce(heard_at, now()), heard_day = coalesce(heard_day, $3)
         where id = $1 and user_id = $2 returning ${messageColumns}`,
        [request.params.id, request.userId, today],
      );
      if (!rows[0]) return fail(reply, 404, "not_found");
      return { message: present(rows[0]) };
    });

    api.post<{ Params: { id: string } }>("/messages/:id/favourite", async (request, reply) => {
      const body = z.object({ favourite: z.boolean() }).safeParse(request.body);
      if (!body.success) return fail(reply, 400, "invalid_request");
      const rows = await db.query<MessageRow>(`update messages set favourite = $3 where id = $1 and user_id = $2 returning ${messageColumns}`, [request.params.id, request.userId, body.data.favourite]);
      if (!rows[0]) return fail(reply, 404, "not_found");
      return { message: present(rows[0]) };
    });

    api.post<{ Params: { id: string } }>("/messages/:id/feedback", async (request, reply) => {
      const body = z.object({ feedback: z.enum(["helpful", "notForMe", "tooHarsh", "tooGeneric"]).nullable() }).safeParse(request.body);
      if (!body.success) return fail(reply, 400, "invalid_request");
      const rows = await db.query<MessageRow>(`update messages set feedback = $3 where id = $1 and user_id = $2 returning ${messageColumns}`, [request.params.id, request.userId, body.data.feedback]);
      if (!rows[0]) return fail(reply, 404, "not_found");
      return { message: present(rows[0]) };
    });

    /**
     * The user's own voice, the one they picked, or the standard one.
     * When their own copy is missing, nobody else speaks in its place: the app would call it their voice.
     */
    async function voiceFor(userId: string, profile: Profile): Promise<string> {
      const own = await db.query<{ voice_id: string | null }>("select voice_id from voices where user_id = $1", [userId]);
      if (profile.voiceMode !== "own") return profile.speaker.voiceId || standardVoiceId(config.voice.defaultVoiceId);
      if (!own[0]?.voice_id) throw new VoiceError(404, "Your voice copy is missing. Record it again in Settings.", "own_voice_missing");
      return own[0].voice_id;
    }

    // Only numbers come in: nobody can type words for a voice to say.
    api.post("/recap/audio", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      const day = z.number().int().min(0).max(7);
      const week = z.object({ trained: day, planned: day, cameBack: z.boolean() }).safeParse(request.body);
      if (!week.success) return fail(reply, 422, "bad_recap");
      if (!voiceConfigured()) return fail(reply, 404, "no_voice");
      try {
        const bytes = await audioFor(request.userId, recapScript(profile, week.data), "restDay", await voiceFor(request.userId, profile));
        return reply.type("audio/mpeg").send(bytes);
      } catch (error) {
        return fail(reply, 502, "voice_failed", { problem: error instanceof VoiceError ? error.message : "The recap could not be made." });
      }
    });

    api.get<{ Params: { id: string } }>("/messages/:id/audio", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      const rows = await db.query<MessageRow>(`select ${messageColumns} from messages where id = $1 and user_id = $2`, [request.params.id, request.userId]);
      if (!rows[0]) return fail(reply, 404, "not_found");
      // Without a voice service the message can only be read.
      if (!voiceConfigured()) return fail(reply, 404, "no_voice");
      try {
        // Made first: a failure must still be able to answer in JSON.
        const bytes = await audioFor(request.userId, rows[0].script, rows[0].situation, await voiceFor(request.userId, profile));
        return reply.type("audio/mpeg").send(bytes);
      } catch (error) {
        return fail(reply, 502, "voice_failed", { problem: error instanceof VoiceError ? error.message : "The audio could not be made." });
      }
    });

    // Check-ins, progress and the streak

    api.post("/checkins", async (request, reply) => {
      const body = z
        .object({
          trained: z.boolean(),
          feeling: z.enum(["strong", "good", "okay", "tired", "rough"]).nullish(),
          obstacle: z.enum(["nothing", "time", "energy", "motivation", "soreness", "life"]).nullish(),
        })
        .safeParse(request.body);
      if (!body.success) return fail(reply, 400, "invalid_request");
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      const { today } = clock(profile);
      await db.query(
        `insert into checkins (user_id, day, trained, feeling, obstacle) values ($1, $2, $3, $4, $5)
         on conflict (user_id, day) do update set trained = excluded.trained, feeling = excluded.feeling, obstacle = excluded.obstacle`,
        [request.userId, today, body.data.trained, body.data.feeling ?? null, body.data.obstacle ?? null],
      );
      return { ok: true, day: today };
    });

    async function progress(userId: string, profile: Profile) {
      const { today } = clock(profile);
      const [{ heard, restored }, checkIns, first, user] = await Promise.all([
        streakDays(userId),
        db.query<{ day: string; trained: boolean }>("select day, trained from checkins where user_id = $1", [userId]),
        db.query<{ day: string | null }>("select min(day) as day from messages where user_id = $1", [userId]),
        db.query<{ restore_credits: number; restores_used: number }>("select restore_credits, restores_used from users where id = $1", [userId]),
      ]);
      const trained = new Set(checkIns.filter((row) => row.trained).map((row) => row.day));
      const started = first[0]?.day ?? today;
      const monday = addDays(today, 1 - weekdayIndex(today));
      const week = Array.from({ length: 7 }, (_, index) => {
        const day = addDays(monday, index);
        const planned = profile.trainingDays.includes(index + 1);
        const state = trained.has(day) ? "trained" : day >= today ? (planned ? "upcoming" : "rest") : day < started ? "rest" : planned ? "missed" : "rest";
        return { day, state };
      });
      return {
        today,
        streak: streak(heard, restored, today),
        heardToday: heard.has(today),
        lostStreak: lostStreak(heard, restored, today),
        restoreIsFree: (user[0]?.restores_used ?? 0) === 0,
        restoreCredits: user[0]?.restore_credits ?? 0,
        totalWorkouts: trained.size,
        week,
      };
    }

    api.get("/progress", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      return progress(request.userId, profile);
    });

    // Brings a broken streak back. The first restore is free; later ones use a credit bought in the app.
    api.post("/streak/restore", async (request, reply) => {
      const profile = await requireProfile(request.userId, reply);
      if (!profile) return;
      const state = await progress(request.userId, profile);
      if (!state.lostStreak) return fail(reply, 409, "nothing_to_restore");
      if (!state.restoreIsFree) {
        const paid = await db.query("update users set restore_credits = restore_credits - 1 where id = $1 and restore_credits > 0 returning id", [request.userId]);
        if (paid.length === 0) return fail(reply, 402, "payment_required");
      }
      for (const day of state.lostStreak.days) {
        await db.query("insert into streak_restores (user_id, day) values ($1, $2) on conflict do nothing", [request.userId, day]);
      }
      await db.query("update users set restores_used = restores_used + 1 where id = $1", [request.userId]);
      return progress(request.userId, profile);
    });

    // Devices and account

    api.post("/devices", async (request, reply) => {
      const body = z.object({ token: z.string().min(16).max(400) }).safeParse(request.body);
      if (!body.success) return fail(reply, 400, "invalid_request");
      await db.query("insert into devices (token, user_id) values ($1, $2) on conflict (token) do update set user_id = excluded.user_id", [body.data.token, request.userId]);
      return { ok: true };
    });

    api.delete("/account", async (request, reply) => {
      if ((await deleteAccount(request.userId)) === "voice_removal_failed") return fail(reply, 502, "voice_removal_failed");
      return { ok: true };
    });
  });

  // The website's waiting list.
  await registerWaitlist(app, { db, now });

  // The admin dashboard, at /admin. Not there at all unless ADMIN_PASSWORD is set.
  await registerAdmin(app, { db, now, deleteAccount, briefFor });

  return app;
}
