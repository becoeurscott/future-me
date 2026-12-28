import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import type { FastifyInstance } from "fastify";
import type { Situation } from "../src/types.ts";

// What happens before a message is delivered. A stand-in plays Claude: nothing here reaches the real one.
type Step = "write" | "check" | "learn";
const asked: { step: Step; content: string; system: string; model: string; fallbacks?: unknown }[] = [];
let replies: Partial<Record<Step, unknown[]>> = {};
const good = `Hey babe. It's Ana. ${"I can see how much you want those evenings back, and I'm on your side today. ".repeat(5)}One thing right now: open the notes for your idea and write one line.`;
const made = (change: object = {}) => ({ reading: "They need courage.", approach: "encourage", facts: ["evenings"], lesson: "", hook: "You said evenings.", line: "Your evenings are yours.", script: good, theme: "evenings back", ...change });

const claude = http.createServer((request, response) => {
  let raw = "";
  request.on("data", (chunk) => (raw += chunk));
  request.on("end", () => {
    const body = JSON.parse(raw) as { system: string; messages: { content: string }[]; model: string; fallbacks?: unknown };
    const step: Step = body.system.startsWith("You check") ? "check" : body.system.startsWith("You study") ? "learn" : "write";
    asked.push({ step, content: body.messages[0]!.content, system: body.system, model: body.model, fallbacks: body.fallbacks });
    const reply = replies[step]?.shift() ?? (step === "check" ? { problems: [] } : made());
    if (reply === "down") return void response.writeHead(400, { "content-type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no" } }));
    // A safety classifier declined: no words come back.
    const declined = reply === "declined";
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
      id: "msg_1", type: "message", role: "assistant", model: body.model, stop_reason: declined ? "refusal" : "end_turn", stop_sequence: null,
      content: declined ? [] : [{ type: "text", text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 },
    }));
  });
});
await new Promise<void>((resolve) => claude.listen(0, "127.0.0.1", resolve));
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(claude.address() as AddressInfo).port}`;
process.env.ANTHROPIC_API_KEY = "test-key";
process.env.DEV_LOGIN = "1";
delete process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.ELEVENLABS_API_KEY;

const { buildApp } = await import("../src/app.ts");
const { learn } = await import("../src/behaviour.ts");
const { addDays, weekdayIndex } = await import("../src/day.ts");
const { openDatabase } = await import("../src/db.ts");
const { allLessons, lessonsFor } = await import("../src/lessons.ts");
const { profileSchema, situations } = await import("../src/types.ts");
const { describe, edges, learnFromReel, writeMessage } = await import("../src/writer.ts");
const { fallbackScript } = await import("../src/scripts.ts");

const today = "2026-12-25"; // a Friday
let db: Awaited<ReturnType<typeof openDatabase>>;
let app: FastifyInstance;
before(async () => {
  db = await openDatabase(undefined);
  app = await buildApp(db, { now: () => new Date(`${today}T15:00:00Z`) });
});
after(async () => {
  await app.close();
  claude.close();
});
beforeEach(() => {
  asked.length = 0;
  replies = {};
});

const girlfriend = { kind: "someone", name: "Ana", relation: "Girlfriend", personality: "Soft and teasing. Always believes in me.", callsYou: "babe", sayings: "You've got this, silly", memory: "Our walk on the beach in Porto" };
const profile = { firstName: "Sam", goal: "business", why: "I want my evenings back", trainingDays: [1, 2, 3, 4, 5, 6, 7], timeZone: "UTC", speaker: girlfriend, answers: { priorities: { choices: ["money"] } } };
const quiet = { stage: "new" as const, noticed: [], speakNow: [], record: [] };
const context = (change: object = {}) => ({
  profile: profileSchema.parse(profile), situation: "gymDay" as const, slot: 0, aboutMe: "", listeningStreak: 0, trainingStreak: 0, daysDone: 0,
  notes: [], feedback: [], recentCheckIns: [], recentThemes: [], recentApproaches: [], recentMessages: [], lessons: [], behaviour: quiet, ...change,
});

async function signIn() {
  const { token, userId } = (await app.inject({ method: "POST", url: "/auth/dev", payload: { deviceId: randomUUID() } })).json() as { token: string; userId: string };
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) => app.inject({ method, url, payload: payload as never, headers: { authorization: `Bearer ${token}` } });
  await call("PUT", "/profile", profile);
  return { userId, call };
}

const journey = (change: Partial<Parameters<typeof learn>[0]> = {}) => ({ today, plannedDays: [1, 2, 3, 4, 5, 6, 7], messages: [], checkIns: [], notes: [], ...change });
const daysBack = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => addDays(today, -(from + index)));
const heard = (day: string, change: object = {}) => ({ day, approach: "encourage", heard: true, favourite: false, feedback: null, ...change });

test("a message is planned, written and checked, and what it used is remembered", async () => {
  const { userId, call } = await signIn();
  const message = (await call("GET", "/messages/today")).json().messages[0];
  assert.equal(message.script, good);
  assert.deepEqual(asked.map((item) => item.step), ["write", "check"]);
  assert.match(asked[1]!.content, /evenings back[\s\S]*The message:\nHey babe/, "the check sees both the person and the message");
  const row = (await db.query<{ approach: string; written_by: string }>("select approach, written_by from messages where user_id = $1", [userId]))[0]!;
  assert.deepEqual(row, { approach: "encourage", written_by: "ai" });
});

test("the writer gets their reasons in the order they ranked them", () => {
  const ranked = { ...profile, why: "My evenings back\n\n Show my kids it can be done \nMy own office", answers: { ...profile.answers, future: { choices: [], text: "My own office\nA calm home" }, companion: { choices: ["coach"], text: "" } } };
  const told = JSON.parse(describe(context({ profile: profileSchema.parse(ranked) })));
  assert.deepEqual(told.their_reasons_most_important_first, ["My evenings back", "Show my kids it can be done", "My own office"]);
  assert.equal(told.who_they_are["The life they want"], "1. My own office; 2. A calm home");
  assert.equal(told.how_to_talk_to_them["Who the messages feel like"], "A coach");

  // The future self is already someone: an answer from before is left out.
  const self = JSON.parse(describe(context({ profile: profileSchema.parse({ ...ranked, speaker: { kind: "futureMe" } }) })));
  assert.deepEqual(self.how_to_talk_to_them, {});

  // The built-in first message leads with the first reason, whole.
  const first = fallbackScript("dayOne", profileSchema.parse(ranked), 0).script;
  assert.match(first, /First of all, you said: My evenings back\. /);
  assert.doesNotMatch(first, /\n|kids/);
});

test("a message that fails the check is written again with the reasons, and never sent as it was", async () => {
  const bad = good.replace("I'm on your side today", "I loved our dinner last night");
  replies = { write: [made({ script: bad }), made({ approach: "comfort" })], check: [{ problems: ["It invents a dinner."] }] };
  const written = await writeMessage(context(), 0);
  assert.equal(written.script, good);
  assert.equal(written.approach, "comfort");
  assert.deepEqual(asked.map((item) => item.step), ["write", "check", "write", "check"]);
  assert.match(asked[2]!.content, /It invents a dinner\./);

  // Wrong three times: a built-in script goes out instead.
  replies = { write: [made({ script: bad }), made({ script: bad }), made({ script: bad })], check: [{ problems: ["Invented."] }, { problems: ["Invented."] }, { problems: ["Invented."] }] };
  const notes: string[] = [];
  const safe = await writeMessage(context(), 0, (note) => notes.push(note));
  assert.equal(safe.writtenBy, "library");
  assert.match(safe.script, /^Hey babe\. It's Ana\./);
  assert.doesNotMatch(notes.join(), /Invented/, "the reasons can hold private details, so they are not logged");
});

test("a small model does the checking, taught by the writer's rules and worked examples", async () => {
  await writeMessage(context(), 0);
  const [write, check] = asked;
  assert.equal(write!.model, "claude-opus-5-6");
  assert.equal(check!.model, "claude-haiku-5-5");
  assert.equal(write!.fallbacks, "default");
  assert.equal(check!.fallbacks, undefined, "Haiku has no server-side fallback, so none is asked for");
  assert.match(check!.system, /What makes a message move someone[\s\S]*Hard rules[\s\S]*What to report[\s\S]*What to leave alone/);
  assert.equal(check!.system.match(/<example>/g)?.length, 8);
  assert.equal(check!.system.match(/Problems: none\./g)?.length, 4, "as many good messages as bad ones, so it learns to let good ones through");
});

test("when the small model gives no answer, the writer's model checks instead", async () => {
  const bad = good.replace("I'm on your side today", "I loved our dinner last night");
  for (const silence of ["declined", "down"]) {
    asked.length = 0;
    replies = { write: [made({ script: bad }), made()], check: [silence, { problems: ["It invents a dinner."] }] };
    const notes: string[] = [];
    assert.equal((await writeMessage(context(), 0, (note) => notes.push(note))).script, good);
    assert.deepEqual(asked.map((item) => `${item.step} ${item.model.split("-")[1]}`), ["write opus", "check haiku", "check opus", "write opus", "check haiku"]);
    assert.match(notes.join(), /check: .*claude-haiku-5-5/);
  }
});

test("rules a computer can check never cost a second opinion", async () => {
  replies = { write: [made({ script: "Too short." })] };
  assert.equal((await writeMessage(context(), 0)).writtenBy, "ai");
  assert.deepEqual(asked.map((item) => item.step), ["write", "write", "check"]);
  assert.match(asked[1]!.content, /2 words long/);
});

test("someone always gets a message", async () => {
  replies = { check: ["down"] };
  assert.equal((await writeMessage(context(), 0)).script, good, "the check being down does not hold a message back");
  replies = { write: ["down"] };
  assert.equal((await writeMessage(context(), 0)).writtenBy, "library");
  asked.length = 0;
  assert.equal((await writeMessage(context(), 0, () => {}, 100)).writtenBy, "library");
  assert.equal(asked.length, 0, "no time left: nothing is started");
});

test("a girlfriend's message is written from what they said about her", async () => {
  await writeMessage(context(), 0);
  const brief = JSON.parse(asked[0]!.content.slice(asked[0]!.content.indexOf("{")));
  assert.deepEqual(brief.speaker, {
    who: "Ana", relationship_to_the_listener: "Girlfriend", how_they_talk: girlfriend.personality, calls_the_listener: "babe", things_they_say: girlfriend.sayings, a_moment_they_shared: girlfriend.memory,
  });
  // Her details go through the same safety check as everything else they type.
  const { call } = await signIn();
  const refused = await call("PUT", "/profile", { ...profile, speaker: { ...girlfriend, memory: "when I wanted to die" } });
  assert.equal(refused.json().error, "support");
  // Apps from before these fields still work.
  assert.equal((await call("PUT", "/profile", { ...profile, speaker: { kind: "someone", name: "Dad", personality: "Calm" } })).json().profile.speaker.callsYou, "");
});

test("changing who speaks writes today's waiting message again", async () => {
  const { userId, call } = await signIn();
  const first = (await call("GET", "/messages/today")).json().messages[0];
  await call("PUT", "/profile", { ...profile, speaker: { ...girlfriend, name: "Lea" } });
  assert.equal((await call("POST", "/messages/today/again")).json().replaced, first.id);
  asked.length = 0;
  const second = (await call("GET", "/messages/today")).json().messages[0];
  assert.notEqual(second.id, first.id);
  assert.equal(second.situation, "dayOne", "their first message is still a first message");
  assert.match(asked[0]!.content, /"who": "Lea"/);
  // One they already heard stays as it was.
  await call("POST", `/messages/${second.id}/heard`);
  assert.equal((await call("POST", "/messages/today/again")).json().replaced, null);
  assert.equal((await db.query("select 1 from messages where user_id = $1", [userId])).length, 1);
});

test("the way of talking follows the whole journey", () => {
  assert.equal(learn(journey()).stage, "new");
  assert.deepEqual(learn(journey()).noticed, []);

  // Kept every day, then fewer.
  const start = [heard(addDays(today, -28)), heard(addDays(today, -1))].reverse();
  const kept = (days: string[]) => days.map((day) => ({ day, trained: true, obstacle: null }));
  assert.equal(learn(journey({ messages: start, checkIns: kept(daysBack(1, 28)) })).stage, "steady");
  assert.equal(learn(journey({ messages: start, checkIns: kept(daysBack(15, 28)) })).stage, "slipping");
  const climbing = learn(journey({ messages: start, checkIns: kept(daysBack(1, 14)) }));
  assert.equal(climbing.stage, "climbing");
  assert.match(climbing.noticed[0]!, /kept 14 of the 14 days/);

  // Someone who doesn't check in is not told they are failing.
  const silent = learn(journey({ messages: start }));
  assert.equal(silent.stage, "finding");
  assert.deepEqual(silent.noticed, []);

  const away = learn(journey({ messages: [heard(addDays(today, -9)), heard(addDays(today, -20))] }));
  assert.equal(away.stage, "away");
  assert.match(away.speakNow.join(" "), /Do not count the days/);
  // The latest day counts, whatever order the rows come in.
  assert.notEqual(learn(journey({ messages: [heard(addDays(today, -20)), heard(addDays(today, -1))] })).stage, "away");
});

test("obstacles, comebacks, hard days, moods and feedback change the tone", () => {
  const all = daysBack(1, 28);
  const checkIns = all.map((day) => ({ day, trained: weekdayIndex(day) !== 5, obstacle: weekdayIndex(day) === 5 ? "time" : "nothing" }));
  const told = learn(journey({
    messages: [
      heard(addDays(today, -1), { approach: "challenge", feedback: "tooHarsh" }), heard(addDays(today, -2), { approach: "challenge", feedback: "tooHarsh" }),
      heard(addDays(today, -3), { approach: "practical", feedback: "helpful" }), heard(addDays(today, -4), { approach: "practical", feedback: "helpful" }),
      heard(addDays(today, -28)),
    ],
    checkIns,
    notes: [{ day: today, mood: "low" }, { day: addDays(today, -1), mood: "tired" }, { day: addDays(today, -2), mood: "overwhelmed" }, { day: addDays(today, -3), mood: "good" }],
  }));
  const speak = told.speakNow.join("\n");
  assert.match(told.noticed.join("\n"), /come straight back 4 times/);
  assert.match(told.noticed.join("\n"), /Time is what gets in your way/);
  assert.match(told.noticed.join("\n"), /Fridays are harder/);
  assert.match(speak, /hardest/);
  assert.match(speak, /Comfort comes before anything else/);
  assert.match(speak, /clearly softer/);
  assert.match(speak, /approach "practical" have helped/);
  assert.match(speak, /approach "challenge" have not worked/);
  assert.deepEqual(told.record.find((row) => row.approach === "practical"), { approach: "practical", heard: 2, helped: 2, missed: 0, followedByDoingIt: 2 });
});

test("people can read what was noticed and have it forgotten", async () => {
  const { userId, call } = await signIn();
  for (const day of daysBack(1, 10)) {
    await db.query("insert into messages (id, user_id, day, slot, situation, script, written_by) values ($1, $2, $3, 0, 'gymDay', 'x', 'ai')", [randomUUID(), userId, day]);
    await db.query("insert into checkins (user_id, day, trained, obstacle) values ($1, $2, true, 'nothing')", [userId, day]);
  }
  assert.match((await call("GET", "/notes")).json().noticed.join(), /kept 10 of the 10 days/);
  await call("GET", "/messages/today");
  assert.match(asked[0]!.content, /kept 10 of the 10 days/);

  assert.equal((await call("DELETE", "/noticed")).statusCode, 200);
  assert.deepEqual((await call("GET", "/notes")).json().noticed, []);
  assert.equal((await call("GET", "/progress")).json().totalWorkouts, 10, "their history stays");
});

const lesson = (id: string, change: object = {}) => ({ id, idea: `Idea ${id}`, whyItLands: "", whatPeopleNeed: "", how: "", situations: [] as Situation[], approach: "encourage" as const, areas: [] as string[], likes: 0, comments: 0, commentsRead: 0, ...change });

test("the speech lessons a person gets are about their life, and the best loved come first", async () => {
  const lessons = [
    lesson("any", { likes: 900_000 }), lesson("money", { areas: ["money"], likes: 10 }), lesson("moneyLoved", { areas: ["money"], likes: 5000, comments: 800 }),
    lesson("love", { areas: ["love"], likes: 900_000 }), lesson("faith", { areas: ["faith", "money"], likes: 900_000 }), lesson("used", { areas: ["money"] }),
  ];
  assert.deepEqual(lessonsFor(profileSchema.parse(profile), ["used"], lessons).map((item) => item.id), ["moneyLoved", "money", "any"], "faith only for those who asked for it");

  replies = { write: [made({ lesson: "money" }), made({ lesson: "made-up" })] };
  assert.equal((await writeMessage(context({ lessons: [lessons[1]] }), 0)).lesson, "money");
  assert.match(asked[0]!.content, /Idea money/);
  assert.equal((await writeMessage(context({ lessons: [lessons[1]] }), 0)).lesson, null);
});

test("each kind of day gets its own lessons, and a hard moment only gentle ones", () => {
  const who = profileSchema.parse(profile);
  for (const situation of situations) {
    const picked = lessonsFor(who, [], undefined, situation);
    assert.ok(picked.length >= 2, `${situation} has lessons`);
    assert.ok(picked[0]!.situations.includes(situation), `${situation} comes first`);
    if (situation === "struggling") assert.ok(picked.every((item) => item.approach === "comfort" && item.situations.includes("struggling")));
  }
  for (const item of allLessons) assert.ok(item.how && item.idea, `${item.id} says how it is built`);
  const [first] = lessonsFor(who, [], undefined, "afterMiss");
  assert.notEqual(lessonsFor(who, [first!.id], undefined, "afterMiss")[0]!.id, first!.id, "not the same one twice running");
});

test("the writer sees how the last messages began and ended", () => {
  assert.deepEqual(edges("Hey Sam. It's you. You came back. A middle. More of it. So go. Open the book."), { began: "Hey Sam. It's you. You came back.", ended: "So go. Open the book." });
  assert.match(describe(context({ recentMessages: [{ began: "Hey Sam.", ended: "Open the book." }] })), /how_recent_messages_began_and_ended[\s\S]*Open the book\./);
});

test("a reel is studied together with its comments", async () => {
  replies = { learn: [{ idea: "Small starts count.", whyItLands: "It takes the pressure off.", whatPeopleNeed: "Permission to begin badly.", how: "It opens on one small act.", situations: ["dayOne"], approach: "practical", areas: ["work", "nonsense"] }, { idea: "", whyItLands: "", whatPeopleNeed: "", how: "", situations: [], approach: "practical", areas: [] }] };
  assert.deepEqual(await learnFromReel({ file: "a.mp4", text: "Just start.", likes: 1200, commentCount: 90, comments: ["I needed this today", "Starting tonight"] }), {
    idea: "Small starts count.", whyItLands: "It takes the pressure off.", whatPeopleNeed: "Permission to begin badly.", how: "It opens on one small act.", situations: ["dayOne"], approach: "practical", areas: ["work"], likes: 1200, comments: 90, commentsRead: 2,
  });
  assert.match(asked[0]!.content, /I needed this today/);
  assert.equal(await learnFromReel({ file: "b.mp4", text: "Buy my course." }), null);
});
