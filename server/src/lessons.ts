import { z } from "zod";
import { approaches } from "./behaviour.ts";
import file from "./lessons.json" with { type: "json" };
import { catalogue } from "./questions.ts";
import { faithOf, situations, type Profile, type Situation } from "./types.ts";

// How motivational speeches and reels move people, sorted by the kind of day they suit.
//
// The first lessons come from studying well-known speeches: how each is built, never its words.
// `npm run ideas` adds one for every reel you save, learned from the reel and its comments. Each lesson is in our own words: no creator's wording, no
// comment and no name is in it, so the file can be shared and ships with the server.

export const areas = catalogue.questions.find((question) => question.id === "priorities")!.options.map((option) => option.id);

export const lessonSchema = z.object({
  /** Made from the reel's file name, which may hold a creator's name and is not kept. */
  id: z.string(),
  idea: z.string().min(1),
  /** Why people respond to it, judged from what they wrote underneath. */
  whyItLands: z.string().default(""),
  /** What people in the comments say they are going through or need to hear. */
  whatPeopleNeed: z.string().default(""),
  /** How it is built: the order, the turn, the picture. A message can be built the same way from another person's life. */
  how: z.string().default(""),
  approach: z.enum(approaches),
  /** The kinds of day it suits. Empty when it suits any. */
  situations: z.array(z.enum(situations)).default([]),
  /** Parts of life it speaks to. Empty when it fits any. */
  areas: z.array(z.string()).default([]),
  likes: z.number().default(0),
  comments: z.number().default(0),
  /** How many comments were read for it. */
  commentsRead: z.number().default(0),
});
export type Lesson = z.infer<typeof lessonSchema>;

export const allLessons: Lesson[] = z.object({ lessons: z.array(lessonSchema) }).parse(file).lessons;

/** A comment takes more than a like, so it says more. */
const pull = (lesson: Lesson) => Math.log10(1 + lesson.likes + 10 * lesson.comments);

/** The few lessons that fit this person and this kind of day best, leaving out the ones their recent messages drew on. */
export function lessonsFor(profile: Profile, recentlyUsed: string[], lessons: Lesson[] = allLessons, situation?: Situation, count = 4): Lesson[] {
  const theirs = new Set(profile.answers.priorities?.choices ?? []);
  const goal = catalogue.goals.find((item) => item.id === profile.goal);
  for (const area of goal?.for ?? []) theirs.add(area);
  const faith = faithOf(profile).use !== "off";
  const suits = (lesson: Lesson) => situation !== undefined && lesson.situations.includes(situation);
  const score = (lesson: Lesson) => (suits(lesson) ? 20 : 0) + (lesson.areas.some((area) => theirs.has(area)) ? 10 : 0) + pull(lesson);
  return lessons
    .filter((lesson) => !recentlyUsed.includes(lesson.id))
    .filter((lesson) => faith || !lesson.areas.includes("faith"))
    // What lifts someone on a good day can hurt on a hard one, so a lesson for other days is left out.
    .filter((lesson) => !situation || suits(lesson) || (lesson.situations.length === 0 && situation !== "struggling"))
    // One about another part of life would miss them. One without an area fits anyone.
    .filter((lesson) => lesson.areas.length === 0 || lesson.areas.some((area) => theirs.has(area)))
    .sort((a, b) => score(b) - score(a))
    .slice(0, count);
}
