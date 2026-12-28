import type { Situation } from "./types.ts";

// How a message is spoken: sincerely, with room to feel it. Hard moments, rest days and recaps are slow
// and soft all the way. Every other message starts close and slow, then builds: the middle gathers
// strength and runs without a stop after each sentence, and the last thought before the action is the
// strongest. Eleven v4 has no speed setting, so the pace comes from square-bracket cues, "..." and
// breaks between thoughts. All of it is added only to the text sent for speech. The user reads the script exactly as it was written.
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
  /** True when the message gathers strength: longer thoughts, and no stop after every sentence. */
  builds: boolean;
}

const tender: Mood = {
  open: "[softly] [slowly]",
  gentle: "[softly] [slowly]",
  warm: "[warmly] [slowly]",
  heart: "[emotional, tender voice] [slowly]",
  close: "[softly] [slowly]",
  breath: "[exhales]",
  builds: false,
};

/** First messages, their days, streaks and comebacks: it starts close and rises. */
const rising: Mood = {
  open: "[warmly] [slowly]",
  gentle: "[sincere, intimate voice]",
  warm: "[with growing conviction]",
  heart: "[passionate, emotional voice]",
  close: "[firm, warm voice] [slowly]",
  breath: "[short pause]",
  builds: true,
};

const moodFor = (situation: Situation): Mood => (situation === "struggling" || situation === "restDay" ? tender : rising);

const wordCount = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** One "..." in a longer sentence, where a person would take a moment before going on. */
function linger(sentence: string): string {
  if (wordCount(sentence) < 8) return sentence;
  const joined = sentence.replace(/^(\S+(?:\s+\S+){2,}?), (and|but|so|because) /, "$1... $2 ");
  return joined === sentence ? sentence.replace(/^([^\s,]+(?:\s+[^\s,]+){2,}), /, "$1... ") : joined;
}

/** A short sentence trails off when a pause follows it. */
const trail = (sentence: string) => (wordCount(sentence) <= 6 ? sentence.replace(/([^.])\.$/, "$1...") : sentence);

/** Joins the sentences of one thought. A building one runs on after its first beat, so short sentences can hit one after another. */
function thought(cue: string, sentences: string[], firstBeat = "[pause]", builds = false): string {
  if (builds) return `${cue} ${sentences.map((sentence, index) => (index === 0 && sentences.length > 2 ? `${sentence} ${firstBeat}` : sentence)).join(" ")}`;
  const spoken = sentences.map((sentence, index) => {
    const line = linger(sentence);
    if (index === sentences.length - 1) return line;
    return `${trail(line)} ${index === 0 ? firstBeat : "[pause]"}`;
  });
  return `${cue} ${spoken.join(" ")}`;
}

/** Groups of at least this many sentences. The longer groups come last. */
function groups(sentences: string[], least: number): string[][] {
  if (!sentences.length) return [];
  const count = Math.max(1, Math.floor(sentences.length / least));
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
  const middle = groups(sentences.slice(opening, closing), mood.builds ? 4 : 2);
  middle.forEach((group, index) => {
    const last = index === middle.length - 1;
    if (last && middle.length > 1) thoughts.push(thought(mood.heart, group, mood.breath, mood.builds));
    else thoughts.push(thought(index === 0 && middle.length > 2 ? mood.gentle : mood.warm, group, mood.builds ? mood.breath : "[pause]", mood.builds));
  });
  if (closing < sentences.length) {
    const action = sentences.slice(closing);
    thoughts.push(thought(mood.close, action).replace(/(\bone (?:small )?thing[^:.!?]{0,20}): /i, "$1... [pause] "));
  }
  return thoughts.join(mood.builds ? " [pause]\n\n" : " [long pause]\n\n");
}
