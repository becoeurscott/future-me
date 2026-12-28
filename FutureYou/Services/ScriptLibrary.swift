import Foundation

/// Stand-in for the server's message library and AI writer.
/// Every script follows the rules in the spec: no shame, no promised results,
/// no diet or medical advice, and one small action at the end. They fit any goal: {activity} and {step}
/// are filled in from it, and {why} from what they told us. server/src/scripts.ts has the same words: change both together.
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
        let reasons = reasonsOf(profile)
        let why = if let reason = reasons.first {
            "You told me why it matters. \(reasons.count > 1 ? "First of all, you" : "You") said: \(reason). Hear yourself say that. People carry a thing like that around for years and never say it out loud. You just did. Some mornings you'll feel it and some mornings you won't, and on those mornings I'll say it back to you, in your own words, until you hear it again."
        } else {
            "You know why it matters, even if it's hard to put into words. You don't have to explain it to anyone, not even to me. You're here, and nobody made you come. Some mornings you'll feel it and some mornings you won't, and on those mornings I'll remind you of today, when you decided."
        }
        var parts = [
            opener(profile) + (profile.speaker.isSomeone ? " I'm glad you asked me to be here for this." : ""),
            "\(profile.goalSaid) \(why) But you don't need me for that today. Today it's loud. So don't save it for a better week. Use it while it's loud."
        ]
        if profile.usesBible {
            parts.append("Pray over this, and then move. Prayer and action belong together. James says faith without works is dead, so we'll do both, every day.")
        }
        parts.append(fill("This is how it starts: {step}.", for: profile))
        return parts.joined(separator: " ")
    }

    /// Any other message: who is speaking, what today is, a line from the Bible if they asked for it, and one small action.
    static func daily(_ situation: Situation, variant: Int, for profile: Profile) -> String {
        let turn = abs(variant)
        func pick(_ texts: [Situation: [String]]) -> String {
            let choices = texts[situation] ?? texts[.gymDay]!
            return choices[turn % choices.count]
        }
        var parts = [opener(profile), fill(pick(bodies), for: profile, turn: turn)]
        if profile.usesBible { parts.append(pick(faithLines)) }
        parts.append(fill(pick(actions), for: profile))
        return parts.joined(separator: " ")
    }

    private static func opener(_ profile: Profile) -> String {
        guard profile.speaker.isSomeone else { return "\(hey(profile.firstName)). It's you, a year from now." }
        let own = profile.speaker.callsYou.trimmingCharacters(in: .whitespacesAndNewlines)
        return "\(hey(own.isEmpty ? profile.firstName : own)). It's \(profile.speaker.title)."
    }

    private static func fill(_ text: String, for profile: Profile, turn: Int = 0) -> String {
        text.replacingOccurrences(of: "{activity}", with: profile.activity)
            .replacingOccurrences(of: "{step}", with: profile.firstStep)
            .replacingOccurrences(of: "{why}", with: because(profile, turn: turn))
    }

    /// Their own reasons that can be said out loud, most important first.
    private static func reasonsOf(_ profile: Profile) -> [String] {
        let offLimits = "(?i)\\b(calorie|calories|diet|dieting|pounds|kilos|kilograms|lose weight|weight loss|supplement|supplements)\\b"
        return Answer(text: profile.why).lines
            .map { $0.trimmingCharacters(in: CharacterSet(charactersIn: ".!? ")) }
            .filter { !$0.isEmpty && $0.range(of: offLimits, options: .regularExpression) == nil }
    }

    /// One of their own reasons, said back to them. Nothing when they gave none that can be said.
    private static func because(_ profile: Profile, turn: Int) -> String {
        let reasons = reasonsOf(profile)
        return reasons.isEmpty ? "" : "You told me why. You said: \(reasons[turn % reasons.count]). "
    }

    /// Each kind of day has two, used on alternate days. {why} is one of their own reasons, a different one each time.
    private static let bodies: [Situation: [String]] = [
        .gymDay: [
            "There are two versions of today. In one of them you meant to. In the other one you did. They start out exactly the same, and they split at one small moment. This is that moment. {why}That is still true right now, whether you feel like it or not. And you can stop waiting for the feeling. The feeling is always late. It turns up after you've begun, and then it takes all the credit. So today, for {activity}, you go first. Let the feeling catch up with you.",
            "After everything that has asked for your time, you still want this. You got busy, and you still want it. You got tired, and you still want it. Do you know what that is? A passing wish doesn't survive that. This one did. {why}So don't treat it like one more job on the list. Today has room for {activity}, ten honest minutes of it, and those ten minutes belong to nobody but you. Not to the noise. Not to the phone. Not to whoever shouts loudest. Take them first. Take them now, while they're still yours."
        ],
        .afterMiss: [
            "You missed a day. There. That's the whole story, and it's already over. It doesn't get a vote on this one. Look at what it didn't touch: you still want this, you still know why, and you're still here, listening. {why}None of that went anywhere. Anyone can keep going while it's going well. Coming back is the harder thing, and the stronger one, and it's right in front of you. So no catching up. No making up for it. No speech. You come back, today, and that's the day that counts.",
            "Here's what a missed day wants. It wants a second one. That's how it wins: not by stopping you once, but by getting you to believe that you've stopped. You haven't. {why}You wouldn't still be listening if that had changed. So close the door on that day, gently, and turn around. The next move is yours, and it's the only one that matters now. Not a perfect week. Not a fresh start on Monday. One move, today, from exactly where you are standing."
        ],
        .onStreak: [
            "Say this slowly to yourself: I said I would, and I did. And then you did it again. And again. Nobody dragged you. Nobody was checking. {why}You said that once, and now you're saying it with what you do. I want you to notice the days you didn't feel like it, because those are the ones I'm proudest of. Anyone can turn up in a good mood. You turned up anyway. So don't stop to admire it, not yet. Put today on top of it. One more, while it's warm.",
            "This is what it looks like, you know. Not the big moment. This. Another plain day, and you, doing what you said you'd do. {why}It's easy to miss how strong that is, because it doesn't make a sound. But you've built something here, one day on top of another, and every one of them is yours. Nobody can do it for you and nobody can take it back. Now comes the quiet temptation: to coast. You know better than that. Go and meet today for {activity} as if it were the first one, with everything you've learned since."
        ],
        .restDay: [
            "Put it down today. All of it. This isn't a day for {activity}, and you don't owe anyone an effort. I mean it. Eat something good, slowly. Let someone make you laugh. Go outside for no reason at all. That counts as a whole day. {why}That will be right where you left it, and you'll walk back to it lighter. The people who last are the ones who know how to stop, and then come back hungry. So be off, properly, all the way off. You've got something worth coming back to.",
            "No plans from me today. No push. You're off, and I'd like you to enjoy it without looking over your shoulder. {why}You're allowed to put that down for a day and still mean every word of it. Think of today as the breath in the middle of the song. It isn't silence. It's what lets the next line come out strong. So wander a little. Take the slow way round. And if one good idea about what comes next happens to find you, let it come and sit down next to you. Don't chase it."
        ],
        .struggling: [
            "I can hear that right now is hard. You don't have to fix the whole day, and you don't have to be strong for me. Breathe out, slowly. I'm right here, and I'm not going anywhere. This moment is heavy, and it is still only a moment. It can't reach what you care about. It can't reach the reasons you started. It can't reach the part of you that asked for help just now, and that part is stronger than you think."
        ]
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

    private static let actions: [Situation: [String]] = [
        .gymDay: [
            "Before you do anything else: {step}.",
            "So, right now: {step}."
        ],
        .afterMiss: [
            "Decide what time you start today, and say it out loud, right now.",
            "Pick the time you'll begin today. Say it out loud, so you hear yourself mean it."
        ],
        .onStreak: [
            "Go on, then: {step}.",
            "Start here: {step}."
        ],
        .restDay: [
            "Tonight, look at your next planned day and choose the time you'll start.",
            "Before you sleep, choose the time you'll start on your next planned day."
        ],
        .struggling: [
            "One thing: drink a glass of water, then stand by a window for a minute."
        ]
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
