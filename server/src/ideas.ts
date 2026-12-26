// Learns from reels: what they say, how much people liked them, and what people wrote underneath.
//
//   npm run ideas -- ../reels/transcripts.json
//
// Each reel becomes one lesson in our own words, saved in src/lessons.json, which ships with the server.
// The creator's words, the comments and all names stay on this computer. Needs a Claude key.

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { config } from "./config.ts";
import { allLessons, type Lesson } from "./lessons.ts";
import { learnFromReel, type Reel } from "./writer.ts";

const file = process.argv[2];
if (!file) {
  console.error("Give the path to transcripts.json, for example: npm run ideas -- ../reels/transcripts.json");
  process.exit(1);
}
if (!config.writer.enabled) {
  console.error("No Claude key is set (ANTHROPIC_API_KEY), so nothing can be learned from the reels.");
  process.exit(1);
}

const reels = JSON.parse(readFileSync(file, "utf8")) as Reel[];
const lessons = new Map<string, Lesson>(allLessons.map((lesson) => [lesson.id, lesson]));
const target = new URL("./lessons.json", import.meta.url);

let learned = 0;
for (const reel of reels) {
  const id = createHash("sha256").update(reel.file).digest("hex").slice(0, 10);
  const known = lessons.get(id);
  // Studied again only when comments were added since.
  if (known && known.commentsRead >= Math.min(reel.comments?.length ?? 0, 300)) continue;
  try {
    const lesson = await learnFromReel(reel);
    if (!lesson) {
      console.log(`${reel.file}: nothing to use`);
      continue;
    }
    lessons.set(id, { id, ...lesson });
    // Saved one by one, so stopping halfway loses nothing.
    writeFileSync(target, `${JSON.stringify({ lessons: [...lessons.values()] }, null, 2)}\n`);
    learned += 1;
    console.log(`${reel.file}: ${lesson.idea}${lesson.commentsRead ? ` (${lesson.commentsRead} comments read)` : ""}`);
  } catch (error) {
    console.error(`${reel.file}: failed (${error instanceof Error ? error.message : "unknown error"})`);
    process.exitCode = 1;
  }
}
console.log(`${learned} learned, ${lessons.size} lessons in total`);
