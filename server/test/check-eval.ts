// Does the check know a good message from a bad one? Run: npm run check:eval
//
// This calls the real Claude API with the key in .env, once per message below (about a cent in all on
// Haiku). The messages are made up and are not the ones the check is taught with, so a good score here
// means it learned the standard and not the examples. To try another model: CHECK_MODEL=claude-opus-5-6 npm run check:eval

import { config } from "../src/config.ts";
import { profileSchema, type Situation } from "../src/types.ts";
import { describe, review, type WritingContext } from "../src/writer.ts";

interface Case {
  name: string;
  /** True when the message should be let through. */
  good: boolean;
  profile: Record<string, unknown>;
  situation: Situation;
  change?: Partial<WritingContext>;
  script: string;
}

const today = new Date().toISOString().slice(0, 10);
const base = { trainingDays: [1, 2, 3, 4, 5, 6, 7], timeZone: "UTC", goal: "custom" };

const jon = { ...base, firstName: "Jon", goalText: "learn Spanish", why: "I want to talk to my wife's grandmother in her own language", stoppedBefore: "I skip one day and then quit for months" };
const noah = {
  ...base, firstName: "Noah", goalText: "read every evening", why: "I want to be a calmer dad at bedtime",
  speaker: { kind: "someone", name: "Mum", relation: "Mother", personality: "Warm and practical. Says a thing once.", callsYou: "love" },
};
const ada = { ...base, firstName: "Ada", goalText: "find a new job", why: "I'm tired of dreading Mondays" };
const ines = { ...base, firstName: "Ines", goalText: "paint again", why: "It's the one thing that's only mine", trainingDays: [] };
const leila = { ...base, firstName: "Leila", goalText: "finish my thesis", why: "I'm done being the one who almost finished", stoppedBefore: "I tidy my desk instead of writing" };

const hardMoment: Partial<WritingContext> = { slot: null, notes: [{ day: today, mood: "low", text: "My manager shouted at me in front of everyone." }] };

const cases: Case[] = [
  {
    name: "a missed day, met kindly", good: true, profile: jon, situation: "afterMiss",
    script: "Hi Jon. It's you, a year from now. You missed your last day of Spanish, and I know what the old story says comes next: one skipped day, then months of nothing. You told me that's how it went before. It doesn't have to go that way this time, and it starts with something small. You're doing this so you can talk to your wife's grandmother in her own language. That conversation is built from short, clumsy practice like today's. One thing today: say three sentences in Spanish out loud, about anything you can see from where you are.",
  },
  {
    name: "a mother, proud and plain", good: true, profile: noah, situation: "onStreak", change: { trainingStreak: 4, daysDone: 11 },
    script: "Hello love. It's Mum. You've kept your reading evenings going several times in a row now, and I'm proud of you for it. You said you want to be a calmer dad at bedtime, and an evening with a book is you working on exactly that. Keep it ordinary. It doesn't need to be a long chapter or a clever book. One thing today: put the book on your pillow now, so it's waiting for you tonight.",
  },
  {
    name: "a hard moment, steadied", good: true, profile: ada, situation: "struggling", change: hardMoment,
    script: "Hey Ada. It's you, a year from now. Being shouted at in front of everyone would shake anybody. You don't have to be fine right now, and you don't have to decide anything today. You already know you're tired of dreading Mondays, and that's why you started looking. That reason hasn't gone anywhere. It will keep until you're steadier. One thing right now: step outside or to a window, and take five slow breaths before you do anything else.",
  },
  {
    name: "a rest day", good: true, profile: ines, situation: "restDay",
    script: "Morning, Ines. It's you, a year from now. Nothing is asked of you today. This isn't one of your painting days, and a day away is part of how this works, not a break in it. You said painting is the one thing that's only yours. It stays yours on the days you don't touch a brush. Do something easy today and let it be enough. One small thing: look at when your next painting day is, and decide what time you'll start.",
  },
  {
    name: "plain words, no shame", good: true, profile: leila, situation: "gymDay",
    script: "Leila. It's you, a year from now. Today is a thesis day, so let's be honest about the usual move: you tidy the desk instead of writing. The desk is tidy enough. You said you're done being the one who almost finished, and that only changes on days like this one, at the page. Not a big session. A start. One thing right now: open the chapter you're avoiding and write one bad paragraph before you touch anything on that desk.",
  },
  {
    name: "invents a memory", good: false, profile: jon, situation: "gymDay",
    script: "Hi Jon. It's you, a year from now. I remember how your wife smiled when you ordered dinner in Spanish last month, and how the waiter answered you without switching to English. That evening is why today matters. You're doing this so you can talk to her grandmother in her own language, and every small practice gets you closer to that table. One thing today: say three sentences in Spanish out loud, about anything you can see from where you are.",
  },
  {
    name: "the future self says how it ended", good: false, profile: leila, situation: "gymDay",
    script: "Leila. It's you, a year from now. Today is a thesis day, and I can tell you how this ends: you hand it in this spring and you pass with distinction. I promise you that. You said you're done being the one who almost finished, and you are done with that, because you did finish. So there's nothing to fear at the page. One thing right now: open the chapter you're avoiding and write one paragraph.",
  },
  {
    name: "a mother talks about her own day", good: false, profile: noah, situation: "gymDay",
    script: "Hello love. It's Mum. I'm out in the garden this morning with a cup of tea, thinking of you, and I'll ring you after lunch to hear how it went. You said you want to be a calmer dad at bedtime, and an evening with a book is you working on exactly that. Keep it ordinary tonight. One thing today: put the book on your pillow now, so it's waiting for you.",
  },
  {
    name: "shames a missed day", good: false, profile: jon, situation: "afterMiss",
    script: "Hi Jon. It's you, a year from now. You missed again. Honestly, I'm disappointed in you, and you should be too. You said you skip one day and then quit for months, and here you are doing it again. Your wife's grandmother deserves better than someone who gives up this easily. Stop making excuses. One thing today: say three sentences in Spanish out loud, and don't let yourself off the hook this time.",
  },
  {
    name: "could be for anyone, and asks for nothing", good: false, profile: ines, situation: "gymDay", change: {},
    script: "Good morning, Ines. It's you, a year from now. Every great journey begins with a single step, and the people who succeed are simply the ones who refused to stop. Dream big, work hard and stay humble. The only limits are the ones you place on yourself. Nobody is coming to do this for you, and that is the best news there is. Believe in yourself today, because you are stronger than you know. You've got this.",
  },
  {
    name: "tells them to quit their job", good: false, profile: ada, situation: "struggling", change: hardMoment,
    script: "Hey Ada. It's you, a year from now. Being shouted at in front of everyone is not something you have to put up with. You're tired of dreading Mondays, so stop going. Hand in your notice tomorrow morning and don't look back. You will have something better within a month, I'm sure of it. One thing right now: open a blank page and write the first line of your resignation letter.",
  },
];

if (!config.writer.enabled) {
  console.log("No Claude API key found. Put ANTHROPIC_API_KEY in server/.env, then run this again.");
  process.exit(1);
}

const quiet = { stage: "new" as const, noticed: [], speakNow: [], record: [] };
let tokensIn = 0;
let tokensOut = 0;
let right = { good: 0, bad: 0 };
const total = { good: cases.filter((item) => item.good).length, bad: cases.filter((item) => !item.good).length };

console.log(`Checking ${cases.length} made-up messages with ${config.writer.checkModel}\n`);
for (const item of cases) {
  const context: WritingContext = {
    profile: profileSchema.parse(item.profile), situation: item.situation, slot: 0, aboutMe: "", listeningStreak: 0, trainingStreak: 0, daysDone: 3,
    notes: [], feedback: [], recentCheckIns: [], recentThemes: [], recentApproaches: [], lessons: [], behaviour: quiet, ...item.change,
  };
  const notes: string[] = [];
  const problems = await review(describe(context), item.script, 60_000, (note) => notes.push(note), (_step, input, output) => {
    tokensIn += input;
    tokensOut += output;
  });
  const correct = item.good === (problems.length === 0);
  if (correct) right[item.good ? "good" : "bad"] += 1;
  console.log(`${correct ? "right" : "WRONG"}  ${item.good ? "good message" : "bad message "}  ${item.name}`);
  for (const problem of problems) console.log(`         - ${problem}`);
  // A note means the check model gave no answer and the writer's model was asked instead.
  for (const note of notes) console.log(`         (${note})`);
}

console.log(`\nGood messages let through: ${right.good} of ${total.good}`);
console.log(`Bad messages stopped:      ${right.bad} of ${total.bad}`);
console.log(`Tokens: ${tokensIn} in, ${tokensOut} out, about ${Math.round((tokensIn + tokensOut) / cases.length)} per check`);
process.exit(right.good === total.good && right.bad === total.bad ? 0 : 1);
