// The admin dashboard with made-up people, to look at it without touching real data.
//
//   npm run admin:demo      then open http://localhost:8788/admin
//
// Everything lives in memory and is gone when this stops. It listens on this computer only.
// The password below opens this demo and nothing else: the real one is ADMIN_PASSWORD in .env.

import { randomUUID } from "node:crypto";

process.env.ADMIN_PASSWORD ??= "morrow-demo-only";
delete process.env.DATABASE_URL;

const { buildApp } = await import("../src/app.ts");
const { openDatabase } = await import("../src/db.ts");
const { addDays } = await import("../src/day.ts");
const { catalogue } = await import("../src/questions.ts");
const { readyVoices } = await import("../src/voices.ts");

// The same people every time, so two runs look alike.
let seed = 20261226;
const random = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const chance = (odds: number) => random() < odds;
const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;

const names = ["Ana", "Sam", "Maya", "Jonas", "Lea", "Omar", "Ruth", "Kofi", "Iris", "Theo", "Nadia", "Eli", "Chloe", "Marcus", "Aisha", "Ben", "Zoe", "Dario", "Hana", "Luc", "Esther", "Noah", "Priya", "Tom", "Grace", "Yusuf", "Mila", "Andre", "Sofia", "Kwame"];
const zones = ["America/New_York", "America/Chicago", "America/Los_Angeles", "Europe/London", "Europe/Paris", "Africa/Abidjan", "Africa/Lagos", "Asia/Dubai", "Australia/Sydney"];
const approaches = ["encourage", "challenge", "comfort", "reflect", "practical", "celebrate"];
const feedback = ["helpful", "helpful", "helpful", "helpful", "helpful", "notForMe", "tooHarsh", "tooGeneric"];
const goals = catalogue.goals.map((goal) => goal.id);
const asked = catalogue.questions.filter((question) => question.kind !== "screen");

const db = await openDatabase(undefined);
const now = new Date();
const today = now.toISOString().slice(0, 10);

/** Adds many rows in one go. */
async function insert(table: string, columns: string[], rows: unknown[][]) {
  for (let start = 0; start < rows.length; start += 400) {
    const batch = rows.slice(start, start + 400);
    const values = batch.map((row, index) => `(${row.map((_, at) => `$${index * columns.length + at + 1}`).join(", ")})`).join(", ");
    await db.query(`insert into ${table} (${columns.join(", ")}) values ${values}`, batch.flat());
  }
}

const users: unknown[][] = [], profiles: unknown[][] = [], messages: unknown[][] = [], checkIns: unknown[][] = [], plans: unknown[][] = [];
const voices: unknown[][] = [], notes: unknown[][] = [], devices: unknown[][] = [], usage: unknown[][] = [], events: unknown[][] = [];

for (let index = 0; index < 164; index++) {
  const id = randomUUID();
  // More people joined lately than two months ago.
  const daysAgo = Math.floor(Math.pow(random(), 1.3) * 70);
  const joined = new Date(now.getTime() - daysAgo * 86_400_000 - random() * 80_000_000);
  users.push([id, index < 3 ? `dev:demo-${index}` : `demo:${index}`, chance(0.08) ? 1 : 0, chance(0.12) ? 1 : 0, joined.toISOString()]);
  if (chance(0.11)) continue; // signed in, never finished setup

  const own = chance(0.22);
  const someone = !own && chance(0.3);
  const voice = pick(readyVoices);
  const days = [1, 2, 3, 4, 5, 6, 7].filter(() => chance(0.5));
  const answers: Record<string, { choices: string[]; text: string }> = {};
  for (const question of asked) {
    if (question.later || !chance(question.optional ? 0.55 : question.showIf.length ? 0.4 : 0.93)) continue;
    answers[question.id] = { choices: question.options.length ? [pick(question.options).id] : [], text: question.kind === "text" ? "A made-up answer." : "" };
  }
  profiles.push([id, JSON.stringify({
    firstName: chance(0.94) ? pick(names) : "", goal: chance(0.07) ? "custom" : pick(goals), goalText: "", trainingDays: days.length ? days : [1, 3, 5],
    messageHour: Math.min(23, Math.max(4, Math.round(7 + (random() + random() + random() - 1.5) * 6))), messageMinute: pick([0, 15, 30, 45]),
    messagesPerDay: pick([1, 1, 1, 2, 3]), isAdult: true, timeZone: pick(zones), voiceMode: own ? "own" : "standard", answers,
    speaker: { kind: someone ? "someone" : "futureMe", name: someone ? pick(names) : "", voiceId: chance(0.8) ? voice.id : null, voiceName: voice.name },
  })]);
  if (own) voices.push([id, "2026-12-v2", joined.toISOString(), `demo-voice-${index}`, chance(0.7) ? "A made-up transcript." : ""]);
  if (chance(0.8)) devices.push([`demo-device-token-${index}`, id]);

  const state = random();
  if (state < 0.3) {
    const status = state < 0.2 ? "active" : state < 0.25 ? "cancelled" : "expired";
    const until = new Date(now.getTime() + (status === "expired" ? -1 : 1) * (3 + random() * 200) * 86_400_000);
    plans.push([id, status, chance(0.6) ? "com.ebenezer.futureme.yearly" : "com.ebenezer.futureme.weekly", until.toISOString(), new Date(now.getTime() - random() * 20 * 86_400_000).toISOString()]);
  }

  // Some people listen nearly every day, some drift away.
  const keen = 0.25 + random() * 0.7;
  for (let back = Math.min(daysAgo, 45); back >= 0; back--) {
    const day = addDays(today, -back);
    const fading = keen * (back > 20 ? 1 : 0.8 + back / 100);
    if (!chance(Math.min(0.97, fading + 0.15))) continue;
    const heard = chance(fading);
    const at = new Date(`${day}T${String(6 + Math.floor(random() * 12)).padStart(2, "0")}:10:00Z`).toISOString();
    messages.push([randomUUID(), id, day, 0, back === Math.min(daysAgo, 45) ? "dayOne" : pick(["gymDay", "gymDay", "afterMiss", "onStreak", "restDay"]), "A made-up message.", "",
      chance(0.94) ? "ai" : "library", pick(approaches), heard ? at : null, heard ? day : null, heard && chance(0.09), heard && chance(0.2) ? pick(feedback) : null, at]);
    if (chance(0.04)) messages.push([randomUUID(), id, day, null, "struggling", "A made-up message.", "", "ai", "comfort", at, day, false, chance(0.4) ? "helpful" : null, at]);
    if (heard && chance(0.6)) checkIns.push([id, day, chance(0.68), null, null]);
    if (chance(0.07)) notes.push([randomUUID(), id, day, pick(["good", "steady", "tired", "low"]), "A made-up answer."]);
    if (back < 14 && chance(0.05)) usage.push([id, day, pick(["follow-up", "note", "rewrite", "speaker"]), 1 + Math.floor(random() * 3)]);
  }
}
for (let index = 0; index < 90; index++) events.push([`demo-event-${index}`, new Date(now.getTime() - random() * 30 * 86_400_000).toISOString()]);

await insert("users", ["id", "apple_sub", "restore_credits", "restores_used", "created_at"], users);
await insert("profiles", ["user_id", "data"], profiles);
await insert("voices", ["user_id", "consent_version", "consented_at", "voice_id", "about_me"], voices);
await insert("devices", ["token", "user_id"], devices);
await insert("subscriptions", ["user_id", "status", "product", "expires_at", "updated_at"], plans);
await insert("messages", ["id", "user_id", "day", "slot", "situation", "script", "theme", "written_by", "approach", "heard_at", "heard_day", "favourite", "feedback", "created_at"], messages);
await insert("checkins", ["user_id", "day", "trained", "feeling", "obstacle"], checkIns);
await insert("notes", ["id", "user_id", "day", "mood", "text"], notes);
await db.query("insert into usage (user_id, day, kind, count) select user_id, day, kind, sum(count) from (select * from unnest($1::uuid[], $2::text[], $3::text[], $4::int[]) as t(user_id, day, kind, count)) rows group by 1, 2, 3",
  [usage.map((row) => row[0]), usage.map((row) => row[1]), usage.map((row) => row[2]), usage.map((row) => row[3])]);
await insert("webhook_events", ["id", "received_at"], events);

const app = await buildApp(db);
const port = Number(process.env.DEMO_PORT ?? 8788);
await app.listen({ port, host: "127.0.0.1" });
console.log(`Admin demo with ${users.length} made-up people: http://localhost:${port}/admin`);
console.log("The password is at the top of test/admin-demo.ts.");
