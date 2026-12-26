import Foundation

/// Stand-in for the server's message library and AI writer.
/// Every script follows the rules in the spec: no shame, no promised results,
/// no diet or medical advice, and one small action at the end.
enum ScriptLibrary {
    static let sample = """
    Hey. It's you, a year from now. I remember the morning you downloaded this. You weren't sure \
    you'd stick with it. You did. Not perfectly. You just kept coming back. I'm here every morning \
    to remind you why. Today, start small: put your shoes by the door.
    """

    /// "Hey Ana", or only "Hey" when no name was given. A name is never made up.
    private static func hey(_ name: String) -> String { name.isEmpty ? "Hey" : "Hey \(name)" }

    /// Fills in the name, or takes its place out of the greeting when there is none.
    private static func addressed(_ script: String, to name: String) -> String {
        guard name.isEmpty else { return script.replacingOccurrences(of: "{name}", with: name) }
        return script
            .replacingOccurrences(of: "(?<=\\w),? \\{name\\}", with: "", options: .regularExpression)
            .replacingOccurrences(of: "{name}", with: "Hey")
    }

    static func first(name: String, goal: GoalType, why: String) -> String {
        let reason = why.trimmingCharacters(in: .whitespacesAndNewlines)
        let whyLine = reason.isEmpty
            ? "You knew why it mattered, even if you couldn't put it into words yet."
            : "You told me why it mattered. You said: \(reason.trimmingCharacters(in: CharacterSet(charactersIn: ".!?")))."
        return """
        \(hey(name)). It's you, a year from today. I remember this exact week. You'd just decided to \
        \(goal.phrase), and you weren't sure it would stick this time. \(whyLine) I still carry that. \
        I won't tell you it got easy, because some mornings it didn't. What changed is that you stopped \
        waiting to feel ready and started showing up anyway. Small sessions. Ordinary days. That's all \
        it ever was, and you already have it in you. I'm not asking for a perfect week. I'm asking for \
        today. So here's your one thing: put your training shoes by the door before you do anything \
        else. I'll talk to you tomorrow.
        """
    }

    static func daily(_ situation: Situation, variant: Int, name: String, streak: Int) -> String {
        let options = scripts[situation] ?? scripts[.gymDay]!
        return addressed(options[abs(variant) % options.count], to: name)
            .replacingOccurrences(of: "{streak}", with: "\(max(streak, 2))")
    }

    static func recap(name: String, trained: Int, planned: Int, cameBack: Bool) -> String {
        let middle = cameBack
            ? "You missed a day and came back the next time. That return is the habit."
            : (trained >= planned
                ? "Every one of them. Notice how ordinary that felt. That's the point."
                : "Some days went another way, and that's part of a real week.")
        return """
        \(name.isEmpty ? "Here's" : "\(name), here's") your week. So far you've trained \(trained) of the \(planned) days you planned. \(middle) \
        Next week, keep the same days. One small thing: choose the time of your first session now.
        """
    }

    private static let scripts: [Situation: [String]] = [
        .gymDay: [
            """
            Morning, {name}. It's me, a year on. Today is a training day, and I know exactly how this \
            morning feels, because I lived it. You're weighing it up. You're wondering if today could be \
            the day you skip. Here's what I learned: the session never has to be impressive. It only has \
            to happen. The days I'm most grateful for weren't the big ones. They were the ordinary ones \
            where you went in, did the work, and went home. Nobody clapped. It still counted. Every one of \
            those is part of how I got here. So don't plan the whole workout. Just do one thing right now: \
            pack your bag and put it by the door.
            """,
            """
            Hey {name}. Future you here. I want to tell you something about today that you can't see yet. \
            From where I'm standing, this is one of the days that mattered. Not because anything special \
            happens. Because you turned up when it was just another morning. That's what this turned out \
            to be made of: plain days, stacked up. You don't have to feel motivated. I often didn't. You \
            just have to start, and let the feeling catch up once you're moving. It usually does. Here's \
            your one small thing: decide what time you're leaving, and say it out loud.
            """
        ],
        .afterMiss: [
            """
            Hey {name}. It's you, from a year ahead. Yesterday didn't go to plan. I remember, and I want \
            you to hear this clearly: it didn't cost you anything that today can't give back. I missed \
            days too. Plenty of them. What made the difference was never the miss. It was how quickly I \
            came back, without a speech and without making up for it. Coming back is the skill. You're \
            practising it right now, just by listening to this. So today isn't about catching up. It's a \
            normal session, nothing extra. One small thing: lay out your training clothes now, before the \
            day gets busy.
            """,
            """
            Morning, {name}. Future you. I know the plan slipped yesterday. I'm not here about that. I'm \
            here because today is the part I'm proud of. Anyone can keep going when the week is clean. You \
            kept going when it wasn't, and that's the reason I'm able to send you this at all. The old \
            pattern was one missed day turning into a missed month. This time you answered it the next \
            morning. Keep today simple, and short if you need to. Your one thing: set a reminder for the \
            time you'll train, and when it rings, just go.
            """
        ],
        .onStreak: [
            """
            {name}. It's me. You're on a run of {streak} days, and I remember what that felt like: half \
            proud, half worried about breaking it. Let me take the worry off you. The number is nice, but \
            it isn't the point. The point is that showing up is starting to feel like something you do, \
            not something you force. That's the change I was waiting for. Don't push harder today to \
            protect the streak. Train the way you planned, then leave. Steady is what lasted. Here's your \
            one small thing: fill your water bottle now and leave it where you'll see it.
            """,
            """
            Good morning, {name}. A year from now, I still think about this stretch. {streak} days. You're \
            building proof, one session at a time, that you're someone who follows through. You don't need \
            to speed up. What lasted for me was keeping it repeatable. So make today easy to repeat. Same \
            time, same plan, nothing heroic. And when you finish, notice how it feels to keep a promise to \
            yourself. I still notice it. One small thing for right now: pick the first exercise you'll do, \
            so there's no deciding when you arrive.
            """
        ],
        .restDay: [
            """
            Hey {name}. It's future you, and today there's nothing to train. This is a rest day, and it's \
            part of the plan, not a gap in it. I used to feel restless on these days, like I was falling \
            behind. I wasn't. Rest is how the routine stayed something I could keep doing week after week. \
            So let today be easy. Do something you enjoy that has nothing to do with the gym. Just keep \
            the thread with one small thing: look at your next training day, and decide what time you'll go.
            """,
            """
            Morning, {name}. No session today. I wanted to check in anyway, because the rest days were \
            where I learned to trust myself. Nothing was at risk. I knew I'd be back, because I'd come \
            back before. You're building that same trust now. Use today however you like. See someone, go \
            for a walk if it sounds good, or don't. There's no test today. Your one small thing: put your \
            gym bag somewhere you'll see it tomorrow morning.
            """
        ],
        .struggling: [
            """
            {name}. I'm here. You asked for me, so something's heavy right now, and I'm not going to argue \
            with that. It was heavy for me too. I remember days when the whole idea felt pointless. I \
            didn't get through those by feeling better first. I got through them by making the next step \
            very, very small. You don't have to do the session you planned. You don't have to decide \
            anything about tomorrow. Whatever you choose today, I'm not disappointed in you. I'm here \
            because you kept going, and that includes days like this one. One small thing: stand up, take \
            three slow breaths, and drink a glass of water.
            """,
            """
            Hey {name}. It's you. I know you wouldn't have pressed that button if today was easy. So \
            first: thank you for reaching out instead of going quiet. That matters. Hard days are part of \
            this. They were for me. They didn't mean it wasn't working. They meant I was a person with a \
            life. You're allowed to do less today. Ten minutes counts. A walk counts. Rest counts too, if \
            that's what you need. None of it erases what you've already done. Here's one small thing, and \
            only one: put your shoes on and step outside for two minutes. Then decide.
            """
        ]
    ]

    /// Recording scripts. Three are picked at random each time, so an old recording can't be reused.
    // MARK: Someone else speaking, and faith-based messages

    /// The line each voice in the picker says, so the user hears it as their person.
    static func sampleLine(speaker: Speaker) -> String {
        speaker.isSomeone
            ? "Hey, it's \(speaker.title). I see the best in you, and I'll be here every day to remind you."
            : "Hey. It's you, a year from now. I've seen how far you go. Let's get there together."
    }

    /// A message built from parts: who is speaking, what today is, an optional line from the Bible,
    /// and one small action. Used when someone other than the future self speaks, or for faith-based messages.
    static func composed(_ situation: Situation, variant: Int, speaker: Speaker, name: String, faith: Bool) -> String {
        let opener = speaker.isSomeone ? "\(hey(name)). It's \(speaker.title)." : "\(hey(name)). It's you, a year from now."
        var parts = [opener, bodies[situation] ?? bodies[.gymDay]!]
        if faith, let lines = faithLines[situation] ?? faithLines[.gymDay] {
            parts.append(lines[abs(variant) % lines.count])
        }
        parts.append(actions[situation] ?? actions[.gymDay]!)
        return parts.joined(separator: " ")
    }

    static func composedFirst(speaker: Speaker, name: String, goal: GoalType, why: String, faith: Bool) -> String {
        let reason = why.trimmingCharacters(in: .whitespacesAndNewlines)
            .trimmingCharacters(in: CharacterSet(charactersIn: ".!?"))
        let whyLine = reason.isEmpty ? "You know why it matters, even if it's hard to put into words."
                                     : "You told me why it matters. You said: \(reason)."
        let opener = speaker.isSomeone
            ? "\(hey(name)). It's \(speaker.title). I'm glad you asked me to be here for this."
            : "\(hey(name)). It's you, a year from today."
        var parts = [
            opener,
            "You've decided to \(goal.phrase). \(whyLine) You don't need a perfect week. You need today, and then the next one. I'll be here for each of them."
        ]
        if faith {
            parts.append("Pray over this, and then move. Prayer and action belong together. James says faith without works is dead, so we'll do both, every day.")
        }
        parts.append("One thing for today: put your training shoes by the door. I'll talk to you tomorrow.")
        return parts.joined(separator: " ")
    }

    private static let bodies: [Situation: String] = [
        .gymDay: """
        Today is a training day, and I know part of you is weighing it up. The session doesn't have to be \
        impressive. It only has to happen. The ordinary days, the ones where you go in, do the work and go \
        home, are the ones that add up. I'm prouder of you for those than for any big one.
        """,
        .afterMiss: """
        You missed a day. That's all it was: one day. It says nothing about who you are, and it doesn't undo \
        what you've built. What matters is the next step, and that one is still yours. Coming back after a \
        miss is the real habit. Nobody who keeps going has a clean record. They just start again a little sooner each time.
        """,
        .onStreak: """
        Look at what you've been doing. Day after day, you've shown up, and nobody had to push you. That \
        isn't luck. That's you. Don't make today special. Make it ordinary, the way the others were. I know it didn't feel like much while you were doing it. Most of those days were plain, and a few were hard. You came anyway, and that's the part I trust.
        """,
        .restDay: """
        Today there's nothing to train. Rest is part of the plan, not a gap in it. Let today be easy, and \
        enjoy something that has nothing to do with the gym. Your body does its quiet work on days like this, and so does your head. You haven't lost anything by stopping. You're keeping a promise to come back fresh.
        """,
        .struggling: """
        I can hear that right now is hard. You don't have to fix the whole day, and you don't have to feel \
        strong to take one small step. Breathe out slowly. I'm right here, and I'm not going anywhere. Hard moments pass, even when it doesn't feel like they will. You've come through every one of them so far.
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
        .gymDay: "One thing right now: pack your bag and put it by the door.",
        .afterMiss: "One thing: decide what time you'll go today, and say it out loud.",
        .onStreak: "One thing: lay out your kit before you do anything else.",
        .restDay: "One small thing: look at your next training day and decide what time you'll go.",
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
