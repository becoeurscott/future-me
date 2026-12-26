import { z } from "zod";
import { validTimeZone } from "./day.ts";
import { findGoal, knownAnswers } from "./questions.ts";

export const situations = ["dayOne", "gymDay", "afterMiss", "onStreak", "restDay", "struggling"] as const;
export type Situation = (typeof situations)[number];

const minutesOfHour = z.number().int().min(0).max(59);
const hourOfDay = z.number().int().min(0).max(23);

export const profileSchema = z.object({
  firstName: z.string().trim().max(40).default(""),
  /** A goal from onboarding.json, or "custom" with the person's own words in goalText. */
  goal: z.string().trim().max(40).default("consistent"),
  goalText: z.string().trim().max(120).default(""),
  why: z.string().trim().max(600).default(""),
  stoppedBefore: z.string().trim().max(600).default(""),
  /** Monday = 1 … Sunday = 7 */
  trainingDays: z.array(z.number().int().min(1).max(7)).max(7).default([1, 3, 5]),
  /** The time they set aside for it on those days. */
  activityHour: hourOfDay.nullish(),
  activityMinute: minutesOfHour.nullish(),
  messageHour: hourOfDay.default(6),
  messageMinute: minutesOfHour.default(30),
  messagesPerDay: z.number().int().min(1).max(3).default(1),
  isAdult: z.boolean().default(false),
  timeZone: z.string().refine(validTimeZone, "Unknown time zone").default("UTC"),
  /** From app versions before the setup questions. The answers decide when they are there. */
  faith: z.boolean().default(false),
  /** What they told us in setup, by question. They approve it before it is sent, and can change it any time. */
  answers: z
    .record(z.string().max(40), z.object({ choices: z.array(z.string().max(40)).max(12).default([]), text: z.string().trim().max(600).default("") }))
    .default({})
    .transform(knownAnswers),
  /** Questions the AI asked back during setup, with their answers. */
  followUps: z.array(z.object({ question: z.string().trim().min(1).max(240), answer: z.string().trim().min(1).max(400) })).max(4).default([]),
  voiceMode: z.enum(["own", "standard"]).default("standard"),
  speaker: z
    .object({
      kind: z.enum(["futureMe", "someone"]).default("futureMe"),
      name: z.string().trim().max(40).default(""),
      personality: z.string().trim().max(1200).default(""),
      /** Who they are to the listener, for example "Girlfriend". */
      relation: z.string().trim().max(40).default(""),
      /** What they call the listener, for example "babe". */
      callsYou: z.string().trim().max(40).default(""),
      sayings: z.string().trim().max(400).default(""),
      /** The one shared moment a message may mention. */
      memory: z.string().trim().max(400).default(""),
      voiceId: z.string().max(80).nullish(),
      voiceName: z.string().max(80).nullish(),
    })
    .default({ kind: "futureMe", name: "", personality: "", relation: "", callsYou: "", sayings: "", memory: "" }),
});

export type Profile = z.infer<typeof profileSchema>;

export function speakerTitle(profile: Profile): string {
  if (profile.speaker.kind !== "someone") return "Future you";
  return profile.speaker.name || "Someone who believes in you";
}

/** "Hey Ana", or only "Hey" when no name was given. A name is never made up. Someone they love uses their own word for them. */
export function greeting(profile: Profile): string {
  if (profile.speaker.kind === "someone" && profile.speaker.callsYou) return `Hey ${profile.speaker.callsYou}`;
  return profile.firstName ? `Hey ${profile.firstName}` : "Hey";
}

/** How the goal is spoken of. A typed goal is never bent into a sentence: it is quoted as it was written. */
export function goalOf(profile: Profile): { said: string; activity: string; step: string; sport: boolean } {
  const known = findGoal(profile.goal);
  if (known) return { said: `You've decided to ${known.phrase}.`, activity: known.activity, step: known.step, sport: known.sport };
  const own = profile.goalText.replace(/[.!?\s]+$/, "");
  return {
    said: own ? `You told me what you're working toward: ${own}.` : "You've decided to change something.",
    activity: "this",
    step: "put the first thing you need for it where you'll see it",
    sport: false,
  };
}

/** What they asked for about faith. Off unless they said yes themselves. */
export function faithOf(profile: Profile): { use: "off" | "light" | "scripture"; tradition: string } {
  const use = profile.answers.faithUse?.choices[0];
  const tradition = profile.answers.faithTradition;
  if (!use) return profile.faith && !tradition ? { use: "scripture", tradition: "christian" } : { use: "off", tradition: "" };
  if (use === "no" || profile.answers.avoid?.choices.includes("religion")) return { use: "off", tradition: "" };
  return { use: use === "yes" ? "scripture" : "light", tradition: tradition?.choices[0] ?? tradition?.text ?? "" };
}

/** Everything the person typed, for the safety check. */
export function typedText(profile: Profile): string {
  return [
    profile.goalText, profile.why, profile.stoppedBefore, profile.speaker.personality,
    profile.speaker.relation, profile.speaker.callsYou, profile.speaker.sayings, profile.speaker.memory,
    ...Object.values(profile.answers).map((answer) => answer.text),
    ...profile.followUps.map((item) => item.answer),
  ].join("\n");
}
