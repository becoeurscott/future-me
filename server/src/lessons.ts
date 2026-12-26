import { z } from "zod";
import { approaches } from "./behaviour.ts";
import file from "./lessons.json" with { type: "json" };
import { catalogue } from "./questions.ts";
import { faithOf, type Profile } from "./types.ts";

// What people love in motivational reels, learned from the reels and their comments.
//
// `npm run ideas` fills lessons.json. Each lesson is in our own words: no creator's wording, no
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
  approach: z.enum(approaches),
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

/** The few lessons that fit this person best, leaving out the ones their recent messages drew on. */
export function lessonsFor(profile: Profile, recentlyUsed: string[], lessons: Lesson[] = allLessons, count = 4): Lesson[] {
  const theirs = new Set(profile.answers.priorities?.choices ?? []);
  const goal = catalogue.goals.find((item) => item.id === profile.goal);
  for (const area of goal?.for ?? []) theirs.add(area);
  const faith = faithOf(profile).use !== "off";
  const score = (lesson: Lesson) => (lesson.areas.some((area) => theirs.has(area)) ? 10 : 0) + pull(lesson);
  return lessons
    .filter((lesson) => !recentlyUsed.includes(lesson.id))
    .filter((lesson) => faith || !lesson.areas.includes("faith"))
    // One about another part of life would miss them. One without an area fits anyone.
    .filter((lesson) => lesson.areas.length === 0 || lesson.areas.some((area) => theirs.has(area)))
    .sort((a, b) => score(b) - score(a))
    .slice(0, count);
}
