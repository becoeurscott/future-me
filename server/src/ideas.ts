// Turns reel transcripts into ideas the message writer may borrow.
//
//   npm run ideas -- ../reels/transcripts.json
//
// Each transcript is reduced to one idea in our own words. The transcript itself is never stored,
// so no creator's wording can end up in a message. Needs a Claude key.

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { config } from "./config.ts";
import { openDatabase } from "./db.ts";
import { distillIdea } from "./writer.ts";

const file = process.argv[2];
if (!file) {
  console.error("Give the path to transcripts.json, for example: npm run ideas -- ../reels/transcripts.json");
  process.exit(1);
}
if (!config.writer.enabled) {
  console.error("No Claude key is set (ANTHROPIC_API_KEY), so the transcripts can't be turned into ideas.");
  process.exit(1);
}

const transcripts = JSON.parse(readFileSync(file, "utf8")) as { file: string; text: string }[];
const db = await openDatabase(config.databaseUrl, config.databaseUrl ? undefined : "./.data.nosync");
const known = new Set((await db.query<{ source: string }>("select source from ideas")).map((row) => row.source));

let added = 0;
for (const transcript of transcripts) {
  if (known.has(transcript.file)) continue;
  const idea = await distillIdea(transcript.text);
  if (!idea) {
    console.log(`${transcript.file}: no usable idea`);
    continue;
  }
  await db.query("insert into ideas (id, source, idea) values ($1, $2, $3)", [randomUUID(), transcript.file, idea]);
  added += 1;
  console.log(`${transcript.file}: ${idea}`);
}
console.log(`${added} new ideas, ${known.size + added} in total`);
await db.close();
