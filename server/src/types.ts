import { z } from "zod";
import { validTimeZone } from "./day.ts";

export const situations = ["dayOne", "gymDay", "afterMiss", "onStreak", "restDay", "struggling"] as const;
export type Situation = (typeof situations)[number];

export const goals = ["consistent", "loseWeight", "buildMuscle", "event"] as const;

/** How the speaker refers to the goal. Never mentions weight or results. */
export const goalPhrase: Record<(typeof goals)[number], string> = {
  consistent: "show up at the gym every week",
  loseWeight: "start moving again",
  buildMuscle: "get stronger",
  event: "train for your big day",
};

export const profileSchema = z.object({
  firstName: z.string().trim().max(40).default(""),
  goal: z.enum(goals).default("consistent"),
  why: z.string().trim().max(600).default(""),
  stoppedBefore: z.string().trim().max(600).default(""),
  /** Monday = 1 … Sunday = 7 */
  trainingDays: z.array(z.number().int().min(1).max(7)).max(7).default([1, 3, 5]),
  messageHour: z.number().int().min(0).max(23).default(6),
  messageMinute: z.number().int().min(0).max(59).default(30),
  messagesPerDay: z.number().int().min(1).max(3).default(1),
  isAdult: z.boolean().default(false),
  timeZone: z.string().refine(validTimeZone, "Unknown time zone").default("UTC"),
  faith: z.boolean().default(false),
  voiceMode: z.enum(["own", "standard"]).default("standard"),
  speaker: z
    .object({
      kind: z.enum(["futureMe", "someone"]).default("futureMe"),
      name: z.string().trim().max(40).default(""),
      personality: z.string().trim().max(1200).default(""),
      voiceId: z.string().max(80).nullish(),
      voiceName: z.string().max(80).nullish(),
    })
    .default({ kind: "futureMe", name: "", personality: "" }),
});

export type Profile = z.infer<typeof profileSchema>;

export function speakerTitle(profile: Profile): string {
  if (profile.speaker.kind !== "someone") return "Future you";
  return profile.speaker.name || "Someone who believes in you";
}

/** "Hey Ana", or only "Hey" when no name was given. A name is never made up. */
export function greeting(profile: Profile): string {
  return profile.firstName ? `Hey ${profile.firstName}` : "Hey";
}
