import { answerLines } from "./questions.ts";
import { faithOf, goalOf, greeting, speakerTitle, type Profile, type Situation } from "./types.ts";

// The built-in scripts. They are used when the AI writer is not configured, fails, or returns
// something that breaks the rules. Every one follows the same rules as the writer: no shame, no
// promised results, no diet or medical advice, and one small action at the end.
//
// They fit any goal: {activity} and {step} are filled in from it, and {why} from what they told us. ScriptLibrary.swift in the app has
// the same words for when there is no server: change both together.

// Each kind of day has two, used on alternate days. {why} is one of their own reasons, a different one each time.
const bodies: Record<Exclude<Situation, "dayOne">, string[]> = {
  gymDay: [
    "There are two versions of today. In one of them you meant to. In the other one you did. They start out exactly the same, and they split at one small moment. This is that moment. {why}That is still true right now, whether you feel like it or not. And you can stop waiting for the feeling. The feeling is always late. It turns up after you've begun, and then it takes all the credit. So today, for {activity}, you go first. Let the feeling catch up with you.",
    "After everything that has asked for your time, you still want this. You got busy, and you still want it. You got tired, and you still want it. Do you know what that is? A passing wish doesn't survive that. This one did. {why}So don't treat it like one more job on the list. Today has room for {activity}, ten honest minutes of it, and those ten minutes belong to nobody but you. Not to the noise. Not to the phone. Not to whoever shouts loudest. Take them first. Take them now, while they're still yours.",
  ],
  afterMiss: [
    "You missed a day. There. That's the whole story, and it's already over. It doesn't get a vote on this one. Look at what it didn't touch: you still want this, you still know why, and you're still here, listening. {why}None of that went anywhere. Anyone can keep going while it's going well. Coming back is the harder thing, and the stronger one, and it's right in front of you. So no catching up. No making up for it. No speech. You come back, today, and that's the day that counts.",
    "Here's what a missed day wants. It wants a second one. That's how it wins: not by stopping you once, but by getting you to believe that you've stopped. You haven't. {why}You wouldn't still be listening if that had changed. So close the door on that day, gently, and turn around. The next move is yours, and it's the only one that matters now. Not a perfect week. Not a fresh start on Monday. One move, today, from exactly where you are standing.",
  ],
  onStreak: [
    "Say this slowly to yourself: I said I would, and I did. And then you did it again. And again. Nobody dragged you. Nobody was checking. {why}You said that once, and now you're saying it with what you do. I want you to notice the days you didn't feel like it, because those are the ones I'm proudest of. Anyone can turn up in a good mood. You turned up anyway. So don't stop to admire it, not yet. Put today on top of it. One more, while it's warm.",
    "This is what it looks like, you know. Not the big moment. This. Another plain day, and you, doing what you said you'd do. {why}It's easy to miss how strong that is, because it doesn't make a sound. But you've built something here, one day on top of another, and every one of them is yours. Nobody can do it for you and nobody can take it back. Now comes the quiet temptation: to coast. You know better than that. Go and meet today for {activity} as if it were the first one, with everything you've learned since.",
  ],
  restDay: [
    "Put it down today. All of it. This isn't a day for {activity}, and you don't owe anyone an effort. I mean it. Eat something good, slowly. Let someone make you laugh. Go outside for no reason at all. That counts as a whole day. {why}That will be right where you left it, and you'll walk back to it lighter. The people who last are the ones who know how to stop, and then come back hungry. So be off, properly, all the way off. You've got something worth coming back to.",
    "No plans from me today. No push. You're off, and I'd like you to enjoy it without looking over your shoulder. {why}You're allowed to put that down for a day and still mean every word of it. Think of today as the breath in the middle of the song. It isn't silence. It's what lets the next line come out strong. So wander a little. Take the slow way round. And if one good idea about what comes next happens to find you, let it come and sit down next to you. Don't chase it.",
  ],
  struggling: [
    "I can hear that right now is hard. You don't have to fix the whole day, and you don't have to be strong for me. Breathe out, slowly. I'm right here, and I'm not going anywhere. This moment is heavy, and it is still only a moment. It can't reach what you care about. It can't reach the reasons you started. It can't reach the part of you that asked for help just now, and that part is stronger than you think.",
  ],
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

const actions: Record<Exclude<Situation, "dayOne">, string[]> = {
  gymDay: ["Before you do anything else: {step}.", "So, right now: {step}."],
  afterMiss: ["Decide what time you start today, and say it out loud, right now.", "Pick the time you'll begin today. Say it out loud, so you hear yourself mean it."],
  onStreak: ["Go on, then: {step}.", "Start here: {step}."],
  restDay: ["Tonight, look at your next planned day and choose the time you'll start.", "Before you sleep, choose the time you'll start on your next planned day."],
  struggling: ["One thing: drink a glass of water, then stand by a window for a minute."],
};

function opener(profile: Profile): string {
  return profile.speaker.kind === "someone"
    ? `${greeting(profile)}. It's ${speakerTitle(profile)}.`
    : `${greeting(profile)}. It's you, a year from now.`;
}

/** The Bible lines are only for people who chose Christian and said yes to faith in their messages. */
const bible = (profile: Profile) => {
  const faith = faithOf(profile);
  return faith.use !== "off" && faith.tradition === "christian";
};

/** Words no message may contain, not even inside something the person wrote. */
export const offLimits = /\b(calorie|calories|diet|dieting|pounds|kilos|kilograms|lose weight|weight loss|supplement|supplements)\b/i;

/** Their own reasons that can be said out loud, most important first. */
const reasonsOf = (profile: Profile) => answerLines(profile.why).map((line) => line.replace(/[.!?\s]+$/, "")).filter((line) => line && !offLimits.test(line));

/** One of their own reasons, said back to them. Nothing when they gave none that can be said. */
function because(profile: Profile, variant: number): string {
  const reasons = reasonsOf(profile);
  const reason = reasons[variant % (reasons.length || 1)];
  return reason ? `You told me why. You said: ${reason}. ` : "";
}

const fill = (text: string, profile: Profile, variant = 0) => {
  const goal = goalOf(profile);
  // Functions, so a "$" in the person's own words is kept as it is.
  return text.replace("{activity}", () => goal.activity).replace("{step}", () => goal.step).replace("{why}", () => because(profile, variant));
};

export function fallbackScript(situation: Situation, profile: Profile, variant: number): { script: string; theme: string } {
  if (situation === "dayOne") {
    // The first reason is the one that matters most to them.
    const reasons = reasonsOf(profile);
    const why = reasons[0]
      ? `You told me why it matters. ${reasons.length > 1 ? "First of all, you" : "You"} said: ${reasons[0]}. Hear yourself say that. People carry a thing like that around for years and never say it out loud. You just did. Some mornings you'll feel it and some mornings you won't, and on those mornings I'll say it back to you, in your own words, until you hear it again.`
      : "You know why it matters, even if it's hard to put into words. You don't have to explain it to anyone, not even to me. You're here, and nobody made you come. Some mornings you'll feel it and some mornings you won't, and on those mornings I'll remind you of today, when you decided.";
    const parts = [
      profile.speaker.kind === "someone" ? `${opener(profile)} I'm glad you asked me to be here for this.` : opener(profile),
      `${goalOf(profile).said} ${why} But you don't need me for that today. Today it's loud. So don't save it for a better week. Use it while it's loud.`,
    ];
    if (bible(profile)) {
      parts.push("Pray over this, and then move. Prayer and action belong together. James says faith without works is dead, so we'll do both, every day.");
    }
    parts.push(fill("This is how it starts: {step}.", profile));
    return { script: parts.join(" "), theme: "day one" };
  }
  const turn = Math.abs(variant);
  const pick = (texts: string[]) => texts[turn % texts.length]!;
  const parts = [opener(profile), fill(pick(bodies[situation]), profile, turn)];
  if (bible(profile)) {
    parts.push(pick(faithLines[situation]));
  }
  parts.push(fill(pick(actions[situation]), profile));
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
  return `${start} your week. So far you've shown up on ${week.trained} of the ${week.planned} days you planned. ${middle} Next week, keep the same days. One small thing: decide now what time you'll start on the first one.`;
}

/** The line each voice in the picker says, so the user hears it as their person. It names no one. */
export function sampleLine(profile: Profile): string {
  return profile.speaker.kind === "someone"
    ? `Hey, it's ${speakerTitle(profile)}. I see the best in you, and I'll be here every day to remind you.`
    : "Hey. It's you, a year from now. I've seen how far you go. Let's get there together.";
}
