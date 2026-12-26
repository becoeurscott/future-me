import type { Situation } from "./types.ts";

// How a message is spoken: slowly and sincerely, with room to feel it. Eleven v4 has no speed
// setting, so the pace comes from square-bracket cues, "..." and breaks between thoughts. All of it
// is added only to the text sent for speech. The user reads the script exactly as it was written.
//
// FutureYou/Services/Performance.swift does the same for preview builds. Change both together.

interface Mood {
  open: string;
  gentle: string;
  warm: string;
  heart: string;
  close: string;
  /** What fills the beat after the first heartfelt sentence. */
  breath: string;
}

const tender: Mood = {
  open: "[softly] [slowly]",
  gentle: "[softly] [slowly]",
  warm: "[warmly] [slowly]",
  heart: "[emotional, tender voice] [slowly]",
  close: "[softly] [slowly]",
  breath: "[exhales]",
};

/** Training days and streaks: a little brighter, still sincere. */
const bright: Mood = {
  open: "[warmly] [slowly]",
  gentle: "[warmly] [slowly]",
  warm: "[warm, sincere voice] [slowly]",
  heart: "[quietly proud, emotional voice] [slowly]",
  close: "[warmly] [slowly]",
  breath: "[pause]",
};

const moodFor = (situation: Situation): Mood => (situation === "gymDay" || situation === "onStreak" ? bright : tender);

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** One "..." in a longer sentence, where a person would take a moment before going on. */
function linger(sentence: string): string {
  if (wordCount(sentence) < 8) return sentence;
  const joined = sentence.replace(/^(\S+(?:\s+\S+){2,}?), (and|but|so|because) /, "$1... $2 ");
  return joined === sentence ? sentence.replace(/^([^\s,]+(?:\s+[^\s,]+){2,}), /, "$1... ") : joined;
}

/** A short sentence trails off when a pause follows it. */
const trail = (sentence: string) => (wordCount(sentence) <= 6 ? sentence.replace(/([^.])\.$/, "$1...") : sentence);

/** Joins the sentences of one thought, with a beat between them. */
function thought(cue: string, sentences: string[], firstBeat = "[pause]"): string {
  const spoken = sentences.map((sentence, index) => {
    const line = linger(sentence);
    if (index === sentences.length - 1) return line;
    return `${trail(line)} ${index === 0 ? firstBeat : "[pause]"}`;
  });
  return `${cue} ${spoken.join(" ")}`;
}

/** Groups of two or three sentences. The longer groups come last. */
function groups(sentences: string[]): string[][] {
  if (!sentences.length) return [];
  const count = Math.max(1, Math.floor(sentences.length / 2));
  const size = Math.floor(sentences.length / count);
  const longer = sentences.length % count;
  const result: string[][] = [];
  let at = 0;
  for (let index = 0; index < count; index++) {
    const take = size + (index >= count - longer ? 1 : 0);
    result.push(sentences.slice(at, at + take));
    at += take;
  }
  return result;
}

/** The script with its spoken delivery added, for the models that act on cues. */
export function perform(script: string, situation: Situation): string {
  const mood = moodFor(situation);
  // Brackets in the user's own words must not turn into cues.
  const plain = script.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
  if (!plain) return "";
  const sentences = plain.split(/(?<=[.!?…]["”’']?) /);

  // The hello, with "It's you, a year from now" when that comes second.
  const opening = sentences.length > 2 && wordCount(sentences[0]!) <= 4 ? 2 : 1;
  // The one small action, and anything said after it.
  let closing = Math.max(opening, sentences.length - 1);
  for (let index = Math.max(opening, sentences.length - 3); index < sentences.length; index++) {
    if (/\bone (?:small )?thing\b/i.test(sentences[index]!)) {
      closing = index;
      break;
    }
  }

  const thoughts = [thought(mood.open, sentences.slice(0, opening))];
  const middle = groups(sentences.slice(opening, closing));
  middle.forEach((group, index) => {
    const last = index === middle.length - 1;
    if (last && middle.length > 1) thoughts.push(thought(mood.heart, group, mood.breath));
    else thoughts.push(thought(index === 0 && middle.length > 2 ? mood.gentle : mood.warm, group));
  });
  if (closing < sentences.length) {
    const action = sentences.slice(closing);
    thoughts.push(thought(mood.close, action).replace(/(\bone (?:small )?thing[^:.!?]{0,20}): /i, "$1... [pause] "));
  }
  return thoughts.join(" [long pause]\n\n");
}
