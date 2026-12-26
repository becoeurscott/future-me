import { addDays, weekdayIndex } from "./day.ts";
import type { Situation } from "./types.ts";

// What a person's own days have shown, from their first day to today, and what it means for how to
// speak to them now. Everything here is counted from their check-ins, moods, listening and feedback.
// Nothing is guessed about why, and nothing is stored: it is worked out again before each message.

/** The ways a message can go about it. Each message remembers its own, so we can see what helps whom. */
export const approaches = ["encourage", "challenge", "comfort", "reflect", "practical", "celebrate"] as const;
export type Approach = (typeof approaches)[number];

/** What the built-in scripts do, for when the AI didn't write the message. */
export const builtInApproach: Record<Situation, Approach> = {
  dayOne: "encourage", gymDay: "encourage", afterMiss: "comfort", onStreak: "celebrate", restDay: "reflect", struggling: "comfort",
};

export interface Journey {
  today: string;
  /** Monday = 1 … Sunday = 7 */
  plannedDays: number[];
  /** Newest first, as are the others. */
  messages: { day: string; approach: string | null; heard: boolean; favourite: boolean; feedback: string | null }[];
  checkIns: { day: string; trained: boolean; obstacle: string | null }[];
  notes: { day: string; mood: string | null }[];
}

export type Stage = "new" | "away" | "slipping" | "climbing" | "steady" | "finding";

export interface Behaviour {
  stage: Stage;
  /** Plain sentences the person can read in the app. The writer gets the same ones. */
  noticed: string[];
  /** What it means for how to speak to them today. For the writer only. */
  speakNow: string[];
  record: { approach: Approach; heard: number; helped: number; missed: number; followedByDoingIt: number }[];
}

const weekdays = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
const heavyMoods = new Set(["tired", "low", "overwhelmed"]);

const obstacles: Record<string, { noticed: string; speak: string }> = {
  time: { noticed: "Time is what gets in your way most often.", speak: "Time is their usual obstacle. Ask for something that takes under five minutes." },
  energy: { noticed: "Low energy is what gets in your way most often.", speak: "Low energy is their usual obstacle. Ask for something they could do while tired." },
  motivation: { noticed: "Not feeling like it is what gets in your way most often.", speak: "Not feeling like it is their usual obstacle. Go back to their own reason instead of asking them to feel ready." },
  soreness: { noticed: "Soreness is what gets in your way most often.", speak: "Soreness is their usual obstacle. Never ask them to push through it." },
  life: { noticed: "Life getting in the way is what stops you most often.", speak: "Life gets in their way more than anything. Ask for something that survives a messy day." },
};

const approachWords: Record<Approach, string> = {
  encourage: "encourage you", challenge: "challenge you", comfort: "comfort you", reflect: "make you think", practical: "give you something practical", celebrate: "celebrate what you've done",
};

const speakForStage: Record<Stage, string> = {
  new: "They are new. Show that you listened. Do not speak of a habit or a record they have not built yet.",
  away: "They have not listened for a while. Greet them as warmly as ever, as if no time had passed. Do not count the days or name the gap.",
  slipping: "They are keeping fewer of their days than before. Be gentler than usual and ask for less than usual. Do not point the drop out to them.",
  climbing: "They are keeping more of their days than before. Name that change in plain words. It is theirs.",
  steady: "They are steady. They do not need convincing. Speak to them as someone who does this, and go somewhere new or deeper.",
  finding: "They are still finding their rhythm. Make the next step feel easy to begin.",
};

const times = (count: number) => (count === 1 ? "once" : count === 2 ? "twice" : `${count} times`);

/** The most common value, when it clearly leads. */
function usual(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const [first, second] = [...counts].sort((a, b) => b[1] - a[1]);
  return first && first[1] >= 3 && first[1] > (second?.[1] ?? 0) ? first[0] : null;
}

export function learn(journey: Journey): Behaviour {
  const { today, plannedDays, messages, checkIns, notes } = journey;
  const noticed: string[] = [];
  const speakNow: string[] = [];
  const done = new Set(checkIns.filter((row) => row.trained).map((row) => row.day));
  const started = [...messages, ...checkIns].reduce((first, row) => (row.day < first ? row.day : first), today);

  // Days kept. Someone who rarely checks in may still be doing it, so nothing is read into their silence.
  const planned: string[] = [];
  for (let day = addDays(today, -1); day >= started && planned.length < 1100; day = addDays(day, -1)) {
    if (plannedDays.includes(weekdayIndex(day))) planned.push(day);
  }
  const checksIn = checkIns.length >= 3;
  const share = (days: string[]) => (days.length ? days.filter((day) => done.has(day)).length / days.length : 0);
  const recent = planned.filter((day) => day >= addDays(today, -14));
  const before = planned.filter((day) => day < addDays(today, -14) && day >= addDays(today, -28));
  const comparable = checksIn && recent.length >= 3 && before.length >= 3;

  const lastHeard = messages.filter((row) => row.heard).map((row) => row.day).sort().at(-1);
  const heardAny = lastHeard !== undefined;
  let stage: Stage = "finding";
  if (heardAny && lastHeard < addDays(today, -4)) stage = "away";
  else if (started > addDays(today, -7)) stage = "new";
  else if (comparable && share(recent) <= share(before) - 0.25) stage = "slipping";
  else if (comparable && share(recent) >= share(before) + 0.25) stage = "climbing";
  else if (checksIn && recent.length >= 4 && share(recent) >= 0.7) stage = "steady";
  speakNow.push(speakForStage[stage]);

  if (checksIn && recent.length >= 3) {
    noticed.push(`In the last two weeks you kept ${recent.filter((day) => done.has(day)).length} of the ${recent.length} days you planned.`);
  }

  // Coming back: a planned day that was missed, followed by the next one kept.
  const oldestFirst = [...planned].reverse();
  const comebacks = checksIn ? oldestFirst.filter((day, index) => index > 0 && done.has(day) && !done.has(oldestFirst[index - 1]!)).length : 0;
  if (comebacks > 0) {
    noticed.push(`You've missed a day and come straight back ${times(comebacks)}.`);
    speakNow.push(`They have come straight back after a missed day ${times(comebacks)}. That is true of them and may be named when it helps.`);
  }

  const obstacle = usual(checkIns.flatMap((row) => (row.obstacle && row.obstacle !== "nothing" ? [row.obstacle] : [])).slice(0, 12));
  if (obstacle && obstacles[obstacle]) {
    noticed.push(obstacles[obstacle].noticed);
    speakNow.push(obstacles[obstacle].speak);
  }

  // A weekday that is clearly harder than the rest.
  if (checksIn && share(planned) >= 0.5) {
    for (const weekday of plannedDays) {
      const days = planned.filter((day) => weekdayIndex(day) === weekday).slice(0, 8);
      if (days.length < 3 || share(days) > 0.34) continue;
      noticed.push(`${weekdays[weekday - 1]} are harder for you than your other days.`);
      if (weekdayIndex(today) === weekday) speakNow.push("This weekday is usually their hardest. Make today's step the smallest it can be, without saying they tend to miss it.");
    }
  }

  const moods = notes.filter((row) => row.mood && row.day >= addDays(today, -10)).slice(0, 5).map((row) => row.mood!);
  const heavy = moods.findIndex((mood) => !heavyMoods.has(mood));
  const inARow = heavy === -1 ? moods.length : heavy;
  if (inARow >= 3) {
    noticed.push(`The last ${inARow} times you told me how you were, it was heavy.`);
    speakNow.push("They have been having a hard time for several days. Comfort comes before anything else, and nothing is asked that could feel like more weight." + (inARow >= 5 ? " You may gently say that talking to someone they trust can help." : ""));
  }

  // What they said about messages decides more than anything we could count.
  const rated = messages.filter((row) => row.feedback).slice(0, 6).map((row) => row.feedback!);
  const harsh = rated.filter((value) => value === "tooHarsh").length;
  const general = rated.filter((value) => value === "tooGeneric").length;
  if (harsh > 0) {
    noticed.push(harsh === 1 ? "A recent message felt too harsh, so I'm speaking more softly." : "Recent messages felt too harsh, so I'm speaking much more softly.");
    speakNow.push(harsh === 1 ? "One recent message felt too harsh. Be a little softer than the style they picked." : "Several recent messages felt too harsh. Be clearly softer than the style they picked, and do not challenge them.");
  }
  if (general > 0) {
    noticed.push("A recent message felt too general, so I'm using more of what you told me.");
    speakNow.push("A recent message felt too general. Build this one around one exact thing they told us, and leave out every line that could be said to anyone.");
  }

  const lately = messages.filter((row) => row.day < today && row.day >= addDays(today, -7));
  if (stage !== "away" && heardAny && lately.length >= 4 && lately.filter((row) => row.heard).length * 2 < lately.length) {
    noticed.push("You've been skipping more messages than you play lately.");
    speakNow.push("They have been leaving messages unplayed. Open in a way that is unlike a routine message, and keep it at the short end of target_length.");
  }

  const record = approaches.flatMap((approach) => {
    const heard = messages.filter((row) => row.approach === approach && row.heard);
    if (!heard.length) return [];
    return [{
      approach,
      heard: heard.length,
      helped: heard.filter((row) => row.feedback === "helpful" || (row.favourite && !row.feedback)).length,
      missed: heard.filter((row) => row.feedback && row.feedback !== "helpful").length,
      followedByDoingIt: heard.filter((row) => done.has(row.day)).length,
    }];
  });
  const best = [...record].sort((a, b) => b.helped - b.missed - (a.helped - a.missed))[0];
  if (best && best.helped >= 2 && best.helped > best.missed) {
    noticed.push(`Messages that ${approachWords[best.approach]} have helped you most.`);
    speakNow.push(`Messages with the approach "${best.approach}" have helped them most. Lean that way when today allows it.`);
  }
  for (const row of record) {
    if (row.missed >= 2 && row.missed > row.helped) speakNow.push(`Messages with the approach "${row.approach}" have not worked for them. Choose another way.`);
  }

  return { stage, noticed, speakNow, record };
}
