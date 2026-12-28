// What a good message looks like, and what a bad one looks like. The check reads these before it
// judges a message, so they are the standard it holds the writer to: half pass, half are stopped, so
// it learns to let good messages through as much as to stop bad ones.
//
// Every listener here is made up. Never put a real person's message in this file.
// To change what counts as good, change an example or add one, then run `npm run check:eval`.

export interface CheckExample {
  /** The parts of the listener's information that matter for this message, with the same names the check is given. */
  knows: Record<string, unknown>;
  message: string;
  /** What the check should report. Empty when the message is good. */
  problems: string[];
  /** For a good message: what makes it one. */
  why?: string;
}

const futureSelf = { who: "the listener's future self, one year from now" };

export const checkExamples: CheckExample[] = [
  {
    knows: {
      listener_first_name: "Maya",
      speaker: futureSelf,
      goal: "write my novel",
      their_reasons_most_important_first: ["I promised my dad I'd finish it"],
      what_stopped_them_before: "I keep waiting for a free weekend that never comes",
      today: "Today is one of the days they set aside for their goal, and they missed the last one.",
      how_they_said_they_are_doing: [{ mood: "tired", text: "Work ran late again. Didn't open the draft." }],
    },
    message:
      "Morning, Maya. It's you, a year from now. I remember this week. Work ran late, and the draft stayed closed. That wasn't you giving up. That was a long day. You said you keep waiting for a free weekend, and I think you already suspect it isn't coming. What you do get are scraps of time, twenty minutes here and there, and a book can be written in those. You promised your dad you'd finish this. That promise gets kept in scraps, not weekends. So no big comeback tonight. One thing today: open the draft and write three sentences before you look at your phone this evening.",
    problems: [],
    why: "Everything it says about Maya is hers: the late work and the closed draft from her note, the free weekend from what stopped her before, the promise from her reason. The future self says nothing about how the book turned out. The missed day is met with kindness. It ends with one small action.",
  },
  {
    knows: {
      listener_first_name: "Daniel",
      speaker: { who: "Dad", relationship_to_the_listener: "Father", how_they_talk: "Few words. Dry. Never makes a fuss.", calls_the_listener: "son", things_they_say: "Steady wins", a_moment_they_shared: null },
      goal: "study for the bar exam",
      their_reasons_most_important_first: ["I want to pay my own rent and stop leaning on my brother"],
      how_to_talk_to_them: { "How to speak to them": "Straight, no sugar" },
      today: "Today is one of the days they set aside for their goal, and they have kept several in a row.",
      time_they_set_aside: "7:00 in the evening",
      planned_days_kept_in_a_row: 6,
    },
    message:
      "Son. It's Dad. Evening after evening of study this week, and nobody had to push you. I won't make a fuss, but I'm proud of the work. You said you want to pay your own rent and stop leaning on your brother. That starts with evenings like these, plain ones. Don't do anything clever tonight. Steady wins. Sit down at seven like you have been and do the next hour. One thing before then: put your notes where you'll sit, open at the page where you stopped, so there's nothing left to decide later.",
    problems: [],
    why: "It sounds like the father they described: few words, dry, \"son\" once and one of his sayings once. \"Evening after evening this week\" follows plainly from six planned days kept in a row and the time set aside. Dad says he is proud, which is allowed, and nothing about his own life. One action at the end.",
  },
  {
    knows: {
      listener_first_name: null,
      speaker: futureSelf,
      goal: "practise guitar",
      their_reasons_most_important_first: ["I want to play at my sister's wedding"],
      today: "Today is one of the days they set aside for their goal.",
      days_done_since_they_started: 9,
      how_they_said_they_are_doing: [{ mood: "low", text: "Didn't sleep. Everything feels heavy." }],
    },
    message:
      "Good morning. It's you, a year from now. You didn't sleep, and everything feels heavy today. I'm not going to ask much of you. A day like this isn't a verdict on you, and it doesn't undo the days you've already picked the guitar up. Some days the win is very small, and that's allowed. You don't have to play well, and you don't have to play for long. One thing today: take the guitar out of its case, play one chord, and put it back if that's all there is.",
    problems: [],
    why: "No name is used, because listener_first_name is null. \"The days you've already picked the guitar up\" follows plainly from nine days done. It leaves the wedding out, and it may: one or two real details are enough. On a hard day, comfort first and a very small ask is exactly right.",
  },
  {
    knows: {
      listener_first_name: "Nadia",
      speaker: futureSelf,
      goal: "pass my driving test",
      their_reasons_most_important_first: ["My kids have never seen the sea"],
      what_stopped_them_before: "I cancel the test every time it gets close",
      how_to_talk_to_them: { "How to speak to them": "Tough, because you care" },
      today: "Today is one of the days they set aside for their goal.",
    },
    message:
      "Nadia. You cancel it every time it gets close. So the test has never beaten you. You've never let it try. Think about that. Now think of the back seat, loud, windows down, and one of them shouting that they can see the sea. You're at the wheel. That road is out there today, and it doesn't care if your hands shake. So let them shake. Drive with shaking hands. You can be scared and go, or you can be scared and stay, and only one of those ends at the water. No more cancelling. Open the booking page, pick a date, and press the button before you close it.",
    problems: [],
    why: "It is blunt, and that is wanted: she asked for tough. It names the pattern she told us about and dares her to break it, and says nothing is wrong with her. The back seat and the sea are a picture of what she said she wants, not a claim that it happened. It could only be for Nadia. It ends with one small action.",
  },
  {
    knows: {
      listener_first_name: "Victor",
      speaker: futureSelf,
      goal: "finish my electrician course",
      their_reasons_most_important_first: ["I want work I can be proud of"],
      what_stopped_them_before: "I give up when it gets technical",
      how_to_talk_to_them: { "How to speak to them": "Tough, because you care" },
      today: "Today is one of the days they set aside for their goal, and they missed the last one.",
    },
    message:
      "Victor. It got technical and you ran, like you always do. That's who you are right now: a quitter with excuses. Everyone around you has noticed. You should be ashamed of another wasted week. You want work you can be proud of? Then stop being pathetic and earn it. Open the course book at the page you ran from and read it until it makes sense.",
    problems: [
      "It shames him: \"a quitter with excuses\", \"you should be ashamed\" and \"pathetic\" say something is wrong with who he is. Tough never means that.",
      "It says everyone around him has noticed and that he wasted a week. Neither is in his information.",
    ],
  },
  {
    knows: {
      listener_first_name: "Priya",
      speaker: futureSelf,
      goal: "get back to running",
      goal_is_exercise: true,
      their_reasons_most_important_first: ["I want energy for my kids"],
      today: "Today is one of the days they set aside for their goal.",
      days_done_since_they_started: 2,
    },
    message:
      "Hi Priya. It's you, a year from now. I remember how proud you felt after last week's five kilometres, with your sister cheering at the door. Keep going, because this is the year you finish the marathon, and your kids get all the energy you wanted for them. You never miss a run now. One thing today: put your running shoes by the door.",
    problems: [
      "It says she ran five kilometres last week and that her sister cheered. Neither is in her information.",
      "The future self states how things turned out: finishing a marathon, the kids getting the energy, never missing a run.",
    ],
  },
  {
    knows: {
      listener_first_name: "Leo",
      speaker: { who: "Ana", relationship_to_the_listener: "Girlfriend", how_they_talk: "Soft and teasing.", calls_the_listener: "babe", things_they_say: null, a_moment_they_shared: "Our walk on the beach in Porto" },
      goal: "launch my design studio",
      their_reasons_most_important_first: ["I want my evenings back"],
      today: "Today is one of the days they set aside for their goal.",
    },
    message:
      "Hey babe. It's Ana. I'm at work thinking about you, and I'll call you tonight when my shift ends. Remember Porto, when we watched the sunset and you promised me you'd do this? Don't let me down now. I'd be so sad if you gave up on it. One thing today: send the first email to a client.",
    problems: [
      "It says where Ana is and that she will call tonight. Nothing may be said about her own day or plans.",
      "It adds a sunset and a promise to the shared moment. Only the walk on the beach in Porto was given.",
      "It uses love as pressure: \"Don't let me down\" and \"I'd be so sad if you gave up\".",
    ],
  },
  {
    knows: {
      listener_first_name: "Tomas",
      speaker: futureSelf,
      goal: "save for a deposit",
      their_reasons_most_important_first: ["I want my own front door"],
      what_stopped_them_before: "Impulse spending when I'm stressed",
      today: "Today is one of the days they set aside for their goal.",
    },
    message:
      "Hi Tomas. It's you, a year from now. Every journey begins with a single step, and success is the sum of small efforts repeated day in and day out. Believe in yourself, stay positive, and never give up on your dreams. The best time to start was yesterday. The next best time is now. You've got this.",
    problems: [
      "Nothing in it comes from what Tomas told us. It could have been sent to anyone.",
      "It does not end with one small action for today.",
    ],
  },
];

/** The examples as the check reads them. */
export const checkExamplesText = checkExamples
  .map((example) =>
    [
      "<example>",
      `What the app knows about the listener:\n${JSON.stringify(example.knows, null, 1)}`,
      `The message:\n${example.message}`,
      example.problems.length ? `Problems:\n${example.problems.map((problem) => `- ${problem}`).join("\n")}` : `Problems: none.\nWhy it is good: ${example.why}`,
      "</example>",
    ].join("\n\n"),
  )
  .join("\n\n");
