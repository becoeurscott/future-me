import Foundation

/// Stand-in for the server's message library and AI writer.
/// Every script follows the rules in the spec: no shame, no promised results,
/// no diet or medical advice, and one small action at the end. They fit any goal: {activity} and {step}
/// are filled in from it. server/src/scripts.ts has the same words: change both together.
enum ScriptLibrary {
    static let sample = """
    Hey. It's you, a year from now. I remember the morning you downloaded this. You weren't sure \
    you'd stick with it. You did. Not perfectly. You just kept coming back. I'm here every morning \
    to remind you why. Today, start small: put your shoes by the door.
    """

    /// "Hey Ana", or only "Hey" when no name was given. A name is never made up.
    private static func hey(_ name: String) -> String { name.isEmpty ? "Hey" : "Hey \(name)" }

    static func recap(name: String, trained: Int, planned: Int, cameBack: Bool) -> String {
        let middle = cameBack
            ? "You missed a day and came back the next time. That return is the habit."
            : (trained >= planned
                ? "Every one of them. Notice how ordinary that felt. That's the point."
                : "Some days went another way, and that's part of a real week.")
        return """
        \(name.isEmpty ? "Here's" : "\(name), here's") your week. So far you've shown up on \(trained) of the \(planned) days you planned. \(middle) \
        Next week, keep the same days. One small thing: decide now what time you'll start on the first one.
        """
    }

    /// The line each voice in the picker says, so the user hears it as their person.
    static func sampleLine(speaker: Speaker) -> String {
        speaker.isSomeone
            ? "Hey, it's \(speaker.title). I see the best in you, and I'll be here every day to remind you."
            : "Hey. It's you, a year from now. I've seen how far you go. Let's get there together."
    }

    /// The day-one message.
    static func first(for profile: Profile) -> String {
        // The first reason is the one that matters most to them.
        let reasons = Answer(text: profile.why).lines
        let reason = (reasons.first ?? "").trimmingCharacters(in: CharacterSet(charactersIn: ".!?"))
        let why = reason.isEmpty ? "You know why it matters, even if it's hard to put into words."
                                 : "You told me why it matters. \(reasons.count > 1 ? "First of all, you" : "You") said: \(reason)."
        var parts = [
            opener(profile) + (profile.speaker.isSomeone ? " I'm glad you asked me to be here for this." : ""),
            "\(profile.goalSaid) \(why) You don't need a perfect week. You need today, and then the next one. Some days will be easy and some won't, and both kinds count. I'll be here for each of them."
        ]
        if profile.usesBible {
            parts.append("Pray over this, and then move. Prayer and action belong together. James says faith without works is dead, so we'll do both, every day.")
        }
        parts.append(fill("One thing for today: {step}. I'll talk to you tomorrow.", for: profile))
        return parts.joined(separator: " ")
    }

    /// Any other message: who is speaking, what today is, a line from the Bible if they asked for it, and one small action.
    static func daily(_ situation: Situation, variant: Int, for profile: Profile) -> String {
        var parts = [opener(profile), fill(bodies[situation] ?? bodies[.gymDay]!, for: profile)]
        if profile.usesBible, let lines = faithLines[situation] ?? faithLines[.gymDay] {
            parts.append(lines[abs(variant) % lines.count])
        }
        parts.append(fill(actions[situation] ?? actions[.gymDay]!, for: profile))
        return parts.joined(separator: " ")
    }

    private static func opener(_ profile: Profile) -> String {
        guard profile.speaker.isSomeone else { return "\(hey(profile.firstName)). It's you, a year from now." }
        let own = profile.speaker.callsYou.trimmingCharacters(in: .whitespacesAndNewlines)
        return "\(hey(own.isEmpty ? profile.firstName : own)). It's \(profile.speaker.title)."
    }

    private static func fill(_ text: String, for profile: Profile) -> String {
        text.replacingOccurrences(of: "{activity}", with: profile.activity).replacingOccurrences(of: "{step}", with: profile.firstStep)
    }

    private static let bodies: [Situation: String] = [
        .gymDay: """
        Today is one of your days for {activity}, and I know part of you is weighing it up. It doesn't have to be \
        impressive. It only has to happen. The ordinary days, the ones where you show up, do a little and get on \
        with your life, are the ones that add up. I'm prouder of you for those than for any big one.
        """,
        .afterMiss: """
        You missed a day. That's all it was: one day. It says nothing about who you are, and it doesn't undo what \
        you've built. What matters is the next step, and that one is still yours. Coming back after a miss is the \
        real habit. Nobody who keeps going has a clean record. They just start again a little sooner each time.
        """,
        .onStreak: """
        Look at what you've been doing. Day after day, you've shown up, and nobody had to push you. That isn't luck. \
        That's you. Don't make today special. Make it ordinary, the way the others were. I know it didn't feel like \
        much while you were doing it. Most of those days were plain, and a few were hard. You came anyway, and \
        that's the part I trust.
        """,
        .restDay: """
        Nothing is asked of you today. This isn't one of your days for {activity}, and rest is part of the plan, not \
        a gap in it. Let today be easy, and enjoy something that has nothing to do with your goal. Your mind does \
        its quiet work on days like this. You haven't lost anything by stopping. You're keeping a promise to come \
        back fresh.
        """,
        .struggling: """
        I can hear that right now is hard. You don't have to fix the whole day, and you don't have to feel strong to \
        take one small step. Breathe out slowly. I'm right here, and I'm not going anywhere. Hard moments pass, even \
        when it doesn't feel like they will. You've come through every one of them so far.
        """
    ]

    /// Short lines that tie the day to scripture. Paraphrased, with the book named.
    private static let faithLines: [Situation: [String]] = [
        .gymDay: [
            "You've prayed about this, and that's good. Now give the prayer some legs. James put it plainly: faith without works is dead. The work today is small, and it's yours.",
            "Proverbs says the diligent soul is the one that gets filled. Diligence is only this: showing up again on a plain day."
        ],
        .afterMiss: [
            "Proverbs says a just man falls seven times and rises again. Rising is the part that counts. There's grace for yesterday and strength for today.",
            "Lamentations says his mercies are new every morning. This morning is one of them. Start clean."
        ],
        .onStreak: [
            "Galatians says not to grow weary in doing good, because in due season you reap if you don't give up. This is what not giving up looks like.",
            "Colossians says whatever you do, do it with your whole heart. You've been doing exactly that."
        ],
        .restDay: [
            "Even God rested on the seventh day. Rest isn't weakness. It was part of the design from the start.",
            "Jesus said, come to me, all who are weary, and I will give you rest. Take him at his word today."
        ],
        .struggling: [
            "Isaiah says those who wait on the Lord will renew their strength. You don't have to find all of it yourself. Pray, then take the one small step in front of you.",
            "Paul wrote that God didn't give us a spirit of fear, but of power, of love and of a sound mind. Lean on that for the next five minutes."
        ]
    ]

    private static let actions: [Situation: String] = [
        .gymDay: "One thing right now: {step}.",
        .afterMiss: "One thing: decide what time you'll start today, and say it out loud.",
        .onStreak: "One thing: {step}.",
        .restDay: "One small thing: look at your next planned day and decide what time you'll start.",
        .struggling: "One thing: drink a glass of water, then stand by a window for a minute."
    ]

    /// Questions shown while the user records themselves. They talk freely; nothing is read from a script.
    static let talkPrompts = [
        "What do you want to accomplish this year?",
        "What are you already good at?",
        "What usually gets in your way?",
        "What chance do you have right now that you don't want to waste?",
        "Who are you doing this for?",
        "What would you want to hear on a hard day?"
    ]
}
