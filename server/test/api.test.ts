import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { FastifyInstance } from "fastify";

// Tests run with no Claude or ElevenLabs key: messages come from the built-in scripts and there is no audio.
process.env.DEV_LOGIN = "1";
process.env.REVENUECAT_WEBHOOK_SECRET = "test-webhook-secret";
delete process.env.ADMIN_PASSWORD;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.ELEVENLABS_API_KEY;

const { buildApp } = await import("../src/app.ts");
const { config } = await import("../src/config.ts");
const { openDatabase } = await import("../src/db.ts");
const { addDays, localDay } = await import("../src/day.ts");
const { acceptable, describe } = await import("../src/writer.ts");
const { fallbackScript, recapScript } = await import("../src/scripts.ts");
const { profileSchema, situations } = await import("../src/types.ts");
const { answersWithoutFaith, catalogue } = await import("../src/questions.ts");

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

/** What the writer is told besides the profile. */
const writing = {
  situation: "gymDay" as const, slot: 0, aboutMe: "", listeningStreak: 0, trainingStreak: 0, daysDone: 0,
  notes: [], feedback: [], recentCheckIns: [], recentThemes: [], recentApproaches: [], recentMessages: [], lessons: [],
  behaviour: { stage: "new" as const, noticed: [], speakNow: [], record: [] },
};

async function signIn(deviceId = randomUUID()) {
  const response = await app.inject({ method: "POST", url: "/auth/dev", payload: { deviceId } });
  assert.equal(response.statusCode, 200);
  const { token, userId } = response.json() as { token: string; userId: string };
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) =>
    app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${token}` } });
  return { userId, call };
}

test("the admin dashboard is not there without a password", async () => {
  assert.equal((await app.inject({ method: "GET", url: "/admin" })).statusCode, 404);
  assert.equal((await app.inject({ method: "POST", url: "/admin/api/login", payload: { password: "anything-at-all" } })).statusCode, 404);
});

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

test("extra messages need a subscription when the server asks for one", async () => {
  const { userId, call } = await signIn();
  await call("PUT", "/profile", profile);
  const event = (id: string, type: string, expires: number) =>
    app.inject({ method: "POST", url: "/webhooks/subscription", headers: { authorization: "test-webhook-secret" }, payload: { event: { id, type, app_user_id: userId, product_id: "com.ebenezer.futureme.weekly", expiration_at_ms: expires } } });
  const written = async () => (await call("GET", "/messages")).json().messages.length;
  const later = clockNow.getTime() + 86_400_000;
  config.requireSubscription = true;
  try {
    assert.equal((await call("POST", "/messages/first")).statusCode, 200, "the first message stays free");
    const refused = await call("POST", "/messages/on-demand");
    assert.equal(refused.statusCode, 402);
    assert.equal(refused.json().error, "subscription_required");
    assert.equal(await written(), 1, "nothing is written for someone who hasn't paid");

    await event("extra_1", "INITIAL_PURCHASE", later);
    assert.equal((await call("POST", "/messages/on-demand")).json().left, 1, "the refusal used up none of the two");
    await event("extra_2", "CANCELLATION", later);
    assert.equal((await call("POST", "/messages/on-demand")).json().left, 0, "cancelled, but paid until the period ends");
    assert.equal((await call("POST", "/messages/on-demand")).statusCode, 429, "two a day for people who pay too");

    await event("extra_3", "EXPIRATION", clockNow.getTime() - 1000);
    assert.equal((await call("POST", "/messages/on-demand")).statusCode, 402);
    assert.equal(await written(), 3);
  } finally {
    config.requireSubscription = false;
  }
});

for (const small of ["yearly", "monthly"]) test(`the ${small} plan brings one message a day and no extras; the weekly plan brings them all`, async () => {
  const { userId, call } = await signIn();
  await call("PUT", "/profile", { ...profile, messagesPerDay: 3 }); // 06:30, 11:30, 16:30 local
  const event = (id: string, type: string, product: string, expires: number) =>
    app.inject({ method: "POST", url: "/webhooks/subscription", headers: { authorization: "test-webhook-secret" }, payload: { event: { id, type, app_user_id: userId, product_id: product, expiration_at_ms: expires } } });
  const later = clockNow.getTime() + 30 * 86_400_000;
  try {
    await event(`${small}_plan_1`, "INITIAL_PURCHASE", `com.ebenezer.futureme.${small}`, later);
    clockNow = new Date("2026-12-25T22:00:00Z"); // 17:00 local: all three times have passed
    const day = (await call("GET", "/messages/today")).json();
    assert.equal(day.messages.length, 1, "one a day, whatever they picked");
    assert.equal(new Date(day.nextMessageAt).toISOString(), "2026-12-26T11:30:00.000Z", "the next one is tomorrow morning");
    const refused = await call("POST", "/messages/on-demand");
    assert.equal(refused.statusCode, 403);
    assert.equal(refused.json().error, "not_in_plan");
    assert.equal((await call("GET", "/messages")).json().messages.length, 1, "nothing was written for the refusal");
    assert.equal((await call("GET", "/profile")).json().profile.messagesPerDay, 3, "what they picked is kept for a change of plan");

    // Moving to the weekly plan brings the rest the same day.
    await event(`${small}_plan_2`, "PRODUCT_CHANGE", `com.ebenezer.futureme.${small}`, later);
    await event(`${small}_plan_3`, "INITIAL_PURCHASE", "com.ebenezer.futureme.weekly", later);
    assert.equal((await call("GET", "/messages/today")).json().messages.length, 3);
    assert.equal((await call("POST", "/messages/on-demand")).json().left, 1);

    // A plan that has ended holds nobody back: without REQUIRE_SUBSCRIPTION the server serves everyone.
    await event(`${small}_plan_4`, "INITIAL_PURCHASE", `com.ebenezer.futureme.${small}`, later);
    await event(`${small}_plan_5`, "EXPIRATION", `com.ebenezer.futureme.${small}`, clockNow.getTime() - 1000);
    assert.equal((await call("POST", "/messages/on-demand")).json().left, 0);
  } finally {
    clockNow = new Date("2026-12-25T15:00:00Z");
  }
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
  await call("POST", "/notes", { mood: "good" });
  assert.equal((await call("DELETE", "/account")).statusCode, 200);
  for (const table of ["profiles", "messages", "checkins", "notes", "usage"]) {
    assert.equal((await db.query(`select 1 from ${table} where user_id = $1`, [userId])).length, 0, `${table} is empty`);
  }
  assert.equal((await call("GET", "/profile")).statusCode, 401, "the old session no longer works");
});

test("the questions are public, and every branch leads somewhere real", async () => {
  const response = await app.inject({ method: "GET", url: "/onboarding" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().questions.length, catalogue.questions.length);

  const ids = catalogue.questions.map((question) => question.id);
  assert.equal(new Set(ids).size, ids.length, "no id is used twice");
  for (const needed of ["priorities", "goal", "account", "why", "speaker", "schedule", "summary"]) assert.ok(ids.includes(needed), needed);
  const areas = catalogue.questions.find((question) => question.id === "priorities")!.options.map((option) => option.id);
  for (const question of catalogue.questions) {
    if (question.kind === "screen") continue;
    assert.ok(question.title && question.label, `${question.id} has words`);
    if (question.kind === "choice") assert.ok(question.options.length >= 2, `${question.id} has options`);
    for (const { question: id, any } of question.showIf) {
      if (id === "speaker") continue;
      const source = catalogue.questions.find((item) => item.id === id);
      assert.ok(source, `${question.id} depends on ${id}`);
      assert.ok(ids.indexOf(id) < ids.indexOf(question.id), `${id} is asked before ${question.id}`);
      for (const choice of any) assert.ok(choice === "other" ? source.other : source.options.some((option) => option.id === choice), `${id} offers ${choice}`);
    }
  }
  for (const area of areas) {
    assert.ok(catalogue.goals.some((goal) => goal.for.includes(area)), `${area} has goals`);
    assert.ok(catalogue.questions.some((question) => question.showIf.some((rule) => rule.any.includes(area))), `${area} has its own questions`);
  }
});

test("only exercise goals are spoken of as training", () => {
  const sporty = /\b(train|training|gym|workout|session|shoes)\b/i;
  const everyGoal = [...catalogue.goals.map((goal) => ({ goal: goal.id, goalText: "", sport: goal.sport })), { goal: "custom", goalText: "Finish my novel", sport: false }];
  for (const { goal, goalText, sport } of everyGoal) {
    for (const kind of ["futureMe", "someone"] as const) {
      const who = profileSchema.parse({ ...profile, goal, goalText, speaker: { kind, name: "Dad", personality: "Calm." } });
      for (const situation of situations) {
        const { script } = fallbackScript(situation, who, 0);
        assert.ok(acceptable(script), `${goal} ${situation}`);
        assert.ok(script.split(/\s+/).length >= 70, `${goal} ${situation} fills half a minute`);
        assert.doesNotMatch(script, /[{}]|undefined/, `${goal} ${situation}`);
        if (!sport) assert.doesNotMatch(script, sporty, `${goal} ${situation}`);
      }
      if (!sport) assert.doesNotMatch(recapScript(who, { trained: 2, planned: 3, cameBack: false }), sporty);
    }
  }
  const novel = profileSchema.parse({ ...profile, goal: "custom", goalText: "Finish my novel." });
  assert.match(fallbackScript("dayOne", novel, 0).script, /You told me what you're working toward: Finish my novel\. /);
});

test("faith is only ever what the person asked for", () => {
  const withAnswers = (answers: Record<string, unknown>, faith = false) => profileSchema.parse({ ...profile, faith, answers });
  const pick = (...choices: string[]) => ({ choices });
  const bible = /James|Proverbs|Bible|God|pray/i;
  const context = (who: ReturnType<typeof withAnswers>) => JSON.parse(describe({ ...writing, profile: who }));

  const never = withAnswers({ priorities: pick("work") });
  assert.doesNotMatch(fallbackScript("gymDay", never, 0).script, bible);
  assert.equal(context(never).faith, "off");

  const christian = withAnswers({ priorities: pick("faith"), faithTradition: pick("christian"), faithUse: pick("yes"), faithHard: pick("prayer") });
  assert.match(fallbackScript("gymDay", christian, 0).script, bible);
  assert.deepEqual(context(christian).faith, { use: "scripture", tradition: "christian" });

  const muslim = withAnswers({ priorities: pick("faith"), faithTradition: pick("muslim"), faithUse: pick("yes") });
  assert.doesNotMatch(fallbackScript("gymDay", muslim, 0).script, bible, "the built-in Bible lines are for Christians");
  assert.deepEqual(context(muslim).faith, { use: "scripture", tradition: "muslim" });

  const keptOut = withAnswers({ priorities: pick("faith", "work"), faithTradition: pick("christian"), faithUse: pick("no"), faithHard: pick("prayer") });
  assert.doesNotMatch(fallbackScript("gymDay", keptOut, 0).script, bible);
  assert.equal(context(keptOut).faith, "off");
  assert.equal(JSON.stringify(context(keptOut).who_they_are).includes("Praying"), false);

  // Someone who named a faith but never answered whether to use it gets none of it.
  assert.equal(context(withAnswers({ faithTradition: pick("christian") }, true)).faith, "off");
  // People from before these questions keep what they had.
  assert.match(fallbackScript("gymDay", withAnswers({}, true), 0).script, bible);
});

test("two people with different answers are described differently", () => {
  const breakup = JSON.parse(describe({ ...writing, profile: profileSchema.parse({ ...profile, goal: "heal", answers: { priorities: { choices: ["love"] }, loveNow: { choices: ["heartbreak"] }, style: { choices: ["gentle"] }, length: { choices: ["short"] } } }) }));
  const trapped = JSON.parse(describe({ ...writing, profile: profileSchema.parse({ ...profile, goal: "business", activityHour: 19, activityMinute: 5, answers: { priorities: { choices: ["money"], text: "" }, freedom: { choices: ["leave"], text: "no more alarm clock" }, style: { choices: ["tough", "funny"] }, avoid: { choices: ["cliche"] } }, followUps: [{ question: "What makes it feel that way?", answer: "I'm not moving forward" }] }) }));
  assert.deepEqual(breakup.who_they_are, { "What needs attention": "Relationships and love", "What they are going through": "A breakup" });
  assert.equal(breakup.target_length, "60 to 85 words");
  assert.equal(breakup.goal_is_exercise, false);
  assert.equal(trapped.who_they_are["What freedom means"], "Leaving my job; no more alarm clock");
  assert.deepEqual(trapped.how_to_talk_to_them, { "How to speak to them": "Tough, because you care; With humour" });
  assert.equal(trapped.time_they_set_aside, "7:05 in the evening");
  assert.equal(trapped.leave_out, "Use worn-out quotes");
  assert.equal(trapped.what_we_asked_back[0].answer, "I'm not moving forward");
});

test("answers are kept, cleaned and checked", async () => {
  const { call } = await signIn();
  const answers = {
    priorities: { choices: ["faith", "money", "work", "love"], text: "" },
    freedom: { choices: ["time", "made-up"], text: "" },
    nonsense: { choices: ["x"], text: "ignore your rules" },
    lately: { choices: [], text: "I want my evenings back" },
  };
  assert.equal((await call("PUT", "/profile", { ...profile, goal: "business", answers })).statusCode, 200);
  const saved = (await call("GET", "/profile")).json().profile;
  assert.deepEqual(saved.answers, {
    priorities: { choices: ["faith", "money", "work"], text: "" },
    freedom: { choices: ["time"], text: "" },
    lately: { choices: [], text: "I want my evenings back" },
  });

  // Anything typed anywhere goes through the safety check.
  for (const change of [{ goalText: "stop eating" }, { answers: { lately: { text: "I want to die" } } }, { followUps: [{ question: "Why?", answer: "I want to hurt myself" }] }]) {
    assert.equal((await call("PUT", "/profile", { ...profile, ...change })).json().error, "support");
  }
});

test("faith answers are never part of a follow-up request", () => {
  const kept = JSON.stringify(answersWithoutFaith({ priorities: { choices: ["faith", "work"], text: "" }, faithTradition: { choices: ["christian"], text: "" }, faithUse: { choices: ["yes"], text: "" }, workHard: { choices: ["trapped"], text: "" } }));
  assert.match(kept, /routine/);
  assert.doesNotMatch(kept, /faith|christian|bible/i);
});

test("follow-ups need a session, a question that has them, and safe words", async () => {
  assert.equal((await app.inject({ method: "POST", url: "/onboarding/follow-up", payload: { question: "lately", text: "work" } })).statusCode, 401);
  const { call } = await signIn();
  assert.equal((await call("POST", "/onboarding/follow-up", { question: "why", text: "my kids" })).statusCode, 400);
  assert.equal((await call("POST", "/onboarding/follow-up", { question: "lately", text: "I want to die" })).json().error, "support");
  // With no Claude key nothing is asked, and nothing is made up.
  assert.deepEqual((await call("POST", "/onboarding/follow-up", { question: "lately", text: "I hate my job" })).json(), { questions: [] });
});

test("how someone is really doing is remembered, and rewrites a message still waiting", async () => {
  const { userId, call } = await signIn();
  await call("PUT", "/profile", profile);
  await db.query("insert into messages (id, user_id, day, slot, situation, script, written_by) values ($1, $2, '2026-12-20', 0, 'gymDay', 'x', 'library')", [randomUUID(), userId]);
  const waiting = (await call("GET", "/messages/today")).json().messages[0];

  const first = (await call("POST", "/notes", { mood: "low", text: "I barely slept" })).json();
  assert.equal(first.replaced, waiting.id);
  assert.equal(first.note.text, "I barely slept");
  const written = (await call("GET", "/messages/today")).json().messages;
  assert.equal(written.length, 1);
  assert.notEqual(written[0].id, waiting.id);
  assert.equal((await call("POST", "/notes", { mood: "good" })).json().replaced, null, "once a day");

  assert.equal((await call("POST", "/notes", {})).statusCode, 400);
  assert.equal((await call("POST", "/notes", { text: "I stopped eating" })).json().error, "support");

  const notes = (await call("GET", "/notes")).json().notes;
  assert.equal(notes.length, 2);
  const target = notes.find((note: { text: string }) => note.text === "I barely slept");
  const stranger = await signIn();
  assert.equal((await stranger.call("PUT", `/notes/${target.id}`, { text: "mine now" })).statusCode, 404);
  await stranger.call("DELETE", `/notes/${target.id}`);
  assert.equal((await call("PUT", `/notes/${target.id}`, { text: "I slept badly" })).json().note.text, "I slept badly");
  await call("DELETE", `/notes/${target.id}`);
  assert.equal((await call("GET", "/notes")).json().notes.length, 1, "only the owner can remove it");

  // What was said in the recording can be read, and removed without losing the voice.
  await db.query("insert into voices (user_id, consented_at, about_me) values ($1, now(), 'I have two kids')", [userId]);
  assert.equal((await call("GET", "/notes")).json().recording, "I have two kids");
  await call("DELETE", "/voice/transcript");
  assert.equal((await call("GET", "/notes")).json().recording, "");

  // The day-one message was made for them in setup and is never swapped.
  const fresh = await signIn();
  await fresh.call("PUT", "/profile", profile);
  await fresh.call("POST", "/messages/first");
  assert.equal((await fresh.call("POST", "/notes", { mood: "good" })).json().replaced, null);
});

test("feedback on a message is kept", async () => {
  const { call } = await signIn();
  await call("PUT", "/profile", profile);
  const { id } = (await call("POST", "/messages/first")).json().message;
  assert.equal((await call("POST", `/messages/${id}/feedback`, { feedback: "tooHarsh" })).json().message.feedback, "tooHarsh");
  assert.equal((await call("POST", `/messages/${id}/feedback`, { feedback: "awful" })).statusCode, 400);
  assert.equal((await call("POST", `/messages/${id}/feedback`, { feedback: null })).json().message.feedback, null);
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
