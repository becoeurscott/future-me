import { goalPhrase, greeting, speakerTitle, type Profile, type Situation } from "./types.ts";

// The built-in scripts. They are used when the AI writer is not configured, fails, or returns
// something that breaks the rules. Every one follows the same rules as the writer: no shame, no
// promised results, no diet or medical advice, and one small action at the end.

const bodies: Record<Exclude<Situation, "dayOne">, string> = {
  gymDay:
    "Today is a training day, and I know part of you is weighing it up. The session doesn't have to be impressive. It only has to happen. The ordinary days, the ones where you go in, do the work and go home, are the ones that add up. I'm prouder of you for those than for any big one.",
  afterMiss:
    "You missed a day. That's all it was: one day. It says nothing about who you are, and it doesn't undo what you've built. What matters is the next step, and that one is still yours. Coming back after a miss is the real habit. Nobody who keeps going has a clean record. They just start again a little sooner each time.",
  onStreak:
    "Look at what you've been doing. Day after day, you've shown up, and nobody had to push you. That isn't luck. That's you. Don't make today special. Make it ordinary, the way the others were. I know it didn't feel like much while you were doing it. Most of those days were plain, and a few were hard. You came anyway, and that's the part I trust.",
  restDay:
    "Today there's nothing to train. Rest is part of the plan, not a gap in it. Let today be easy, and enjoy something that has nothing to do with the gym. Your body does its quiet work on days like this, and so does your head. You haven't lost anything by stopping. You're keeping a promise to come back fresh.",
  struggling:
    "I can hear that right now is hard. You don't have to fix the whole day, and you don't have to feel strong to take one small step. Breathe out slowly. I'm right here, and I'm not going anywhere. Hard moments pass, even when it doesn't feel like they will. You've come through every one of them so far.",
};

const faithLines: Record<Exclude<Situation, "dayOne">, string[]> = {
  gymDay: [
    "You've prayed about this, and that's good. Now give the prayer some legs. James put it plainly: faith without works is dead. The work today is small, and it's yours.",
    "Proverbs says the diligent soul is the one that gets filled. Diligence is only this: showing up again on a plain day.",
  ],
  afterMiss: [
    "Proverbs says a just man falls seven times and rises again. Rising is the part that counts. There's grace for yesterday and strength for today.",
    "Lamentations says his mercies are new every morning. This morning is one of them. Start clean.",
  ],
  onStreak: [
    "Galatians says not to grow weary in doing good, because in due season you reap if you don't give up. This is what not giving up looks like.",
    "Colossians says whatever you do, do it with your whole heart. You've been doing exactly that.",
  ],
  restDay: [
    "Even God rested on the seventh day. Rest isn't weakness. It was part of the design from the start.",
    "Jesus said, come to me, all who are weary, and I will give you rest. Take him at his word today.",
  ],
  struggling: [
    "Isaiah says those who wait on the Lord will renew their strength. You don't have to find all of it yourself. Pray, then take the one small step in front of you.",
    "Paul wrote that God didn't give us a spirit of fear, but of power, of love and of a sound mind. Lean on that for the next five minutes.",
  ],
};

const actions: Record<Exclude<Situation, "dayOne">, string> = {
  gymDay: "One thing right now: pack your bag and put it by the door.",
  afterMiss: "One thing: decide what time you'll go today, and say it out loud.",
  onStreak: "One thing: lay out your kit before you do anything else.",
  restDay: "One small thing: look at your next training day and decide what time you'll go.",
  struggling: "One thing: drink a glass of water, then stand by a window for a minute.",
};

function opener(profile: Profile): string {
  return profile.speaker.kind === "someone"
    ? `${greeting(profile)}. It's ${speakerTitle(profile)}.`
    : `${greeting(profile)}. It's you, a year from now.`;
}

export function fallbackScript(situation: Situation, profile: Profile, variant: number): { script: string; theme: string } {
  if (situation === "dayOne") {
    const reason = profile.why.replace(/[.!?]+$/, "");
    const why = reason ? `You told me why it matters. You said: ${reason}.` : "You know why it matters, even if it's hard to put into words.";
    const parts = [
      profile.speaker.kind === "someone" ? `${opener(profile)} I'm glad you asked me to be here for this.` : opener(profile),
      `You've decided to ${goalPhrase[profile.goal]}. ${why} You don't need a perfect week. You need today, and then the next one. I'll be here for each of them.`,
    ];
    if (profile.faith) {
      parts.push("Pray over this, and then move. Prayer and action belong together. James says faith without works is dead, so we'll do both, every day.");
    }
    parts.push("One thing for today: put your training shoes by the door. I'll talk to you tomorrow.");
    return { script: parts.join(" "), theme: "day one" };
  }
  const parts = [opener(profile), bodies[situation]];
  if (profile.faith) {
    const lines = faithLines[situation];
    parts.push(lines[Math.abs(variant) % lines.length]!);
  }
  parts.push(actions[situation]);
  return { script: parts.join(" "), theme: `${situation} basics` };
}

/** The weekly recap. ScriptLibrary.recap in the app shows the same words: change both together. */
export function recapScript(profile: Profile, week: { trained: number; planned: number; cameBack: boolean }): string {
  const middle = week.cameBack
    ? "You missed a day and came back the next time. That return is the habit."
    : week.trained >= week.planned
      ? "Every one of them. Notice how ordinary that felt. That's the point."
      : "Some days went another way, and that's part of a real week.";
  const start = profile.firstName ? `${profile.firstName}, here's` : "Here's";
  return `${start} your week. So far you've trained ${week.trained} of the ${week.planned} days you planned. ${middle} Next week, keep the same days. One small thing: choose the time of your first session now.`;
}

/** The line each voice in the picker says, so the user hears it as their person. It names no one. */
export function sampleLine(profile: Profile): string {
  return profile.speaker.kind === "someone"
    ? `Hey, it's ${speakerTitle(profile)}. I see the best in you, and I'll be here every day to remind you.`
    : "Hey. It's you, a year from now. I've seen how far you go. Let's get there together.";
}
