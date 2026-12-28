import Foundation

// MARK: - Profile

enum VoiceMode: String, Codable {
    case own, standard
}

enum SpeakerKind: String, Codable {
    case futureMe, someone
}

/// Who the daily messages come from: the user's future self, or someone who motivates them.
struct Speaker: Codable, Equatable {
    var kind: SpeakerKind = .futureMe
    /// What the user calls them, for example "Dad". Empty for the future self.
    var name = ""
    /// The user's own description of how this person talks and what they believe about them.
    var personality = ""
    /// Who they are to the user, for example "Girlfriend".
    var relation = ""
    /// What they call the user, for example "babe".
    var callsYou = ""
    var sayings = ""
    /// The one shared moment a message may mention.
    var memory = ""
    /// The voice picked from the list. Nil until one is chosen.
    var voiceID: String?
    var voiceName: String?

    var isSomeone: Bool { kind == .someone }

    var title: String {
        guard isSomeone else { return "Future you" }
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "Someone who believes in you" : trimmed
    }
}

extension Speaker {
    /// Older saved speakers miss the newer fields.
    init(from decoder: Decoder) throws {
        self.init()
        let box = try decoder.container(keyedBy: CodingKeys.self)
        func read(_ key: CodingKeys) throws -> String { try box.decodeIfPresent(String.self, forKey: key) ?? "" }
        kind = try box.decodeIfPresent(SpeakerKind.self, forKey: .kind) ?? .futureMe
        name = try read(.name)
        personality = try read(.personality)
        relation = try read(.relation)
        callsYou = try read(.callsYou)
        sayings = try read(.sayings)
        memory = try read(.memory)
        voiceID = try box.decodeIfPresent(String.self, forKey: .voiceID)
        voiceName = try box.decodeIfPresent(String.self, forKey: .voiceName)
    }

    /// Everything the user typed about them, for the safety check.
    var typedText: String { [name, personality, relation, callsYou, sayings, memory].joined(separator: "\n") }
}

struct Profile: Codable, Equatable {
    var firstName = ""
    /// A goal from the list, or `customGoal` with the user's own words in `goalText`.
    var goal: String?
    var goalText = ""
    var why = ""
    var stoppedBefore = ""
    /// Monday = 1 ... Sunday = 7
    var trainingDays: Set<Int> = [1, 3, 5]
    /// The time set aside for the goal on those days. Nil until it is chosen.
    var activityHour: Int?
    var activityMinute: Int?
    var messageHour = 6
    var messageMinute = 30
    var isAdult = false
    var voiceMode: VoiceMode = .standard
    var consentedAt: Date?
    var speaker = Speaker()
    /// From before the setup questions existed. The answers decide when they are there.
    var faith = false
    /// What the user told us in setup, by question.
    var answers: [String: Answer] = [:]
    /// What the AI asked back in setup, with the answers.
    var followUps: [FollowUp] = []
    /// What the user said about themselves in their recording, written down.
    var aboutMe = ""
    /// The ElevenLabs voice made from the user's own recording.
    var clonedVoiceID: String?
    /// One, two or three messages a day.
    var messagesPerDay = 1

    /// A copy of the user's own voice may exist even while someone else speaks. It can always be deleted.
    var hasOwnVoice: Bool { voiceMode == .own || consentedAt != nil }

    /// The voice that speaks the messages: the user's own copy, or the one they picked.
    var speechVoiceID: String? {
        voiceMode == .own ? clonedVoiceID : speaker.voiceID
    }

    /// The line shown wherever a message is played.
    var voiceLine: String {
        if speaker.isSomeone { return "AI-generated. Not \(speaker.title)'s real voice." }
        return voiceMode == .own ? "AI-generated in your own voice" : "AI-generated voice: \(speaker.voiceName ?? VoiceOption.ready[0].name)"
    }

    /// When each message of the day arrives, as minutes after midnight.
    var messageMinutes: [Int] {
        let first = messageHour * 60 + messageMinute
        let gaps = messagesPerDay >= 3 ? [0, 300, 600] : messagesPerDay == 2 ? [0, 480] : [0]
        var times: [Int] = []
        for gap in gaps {
            let time = min(first + gap, 23 * 60)
            if !times.contains(time) { times.append(time) }
        }
        return times
    }

    var messageTime: Date {
        get {
            Day.calendar.date(bySettingHour: messageHour, minute: messageMinute, second: 0, of: Date()) ?? Date()
        }
        set {
            let parts = Day.calendar.dateComponents([.hour, .minute], from: newValue)
            messageHour = parts.hour ?? 6
            messageMinute = parts.minute ?? 30
        }
    }

    var messageTimeText: String {
        messageTime.formatted(date: .omitted, time: .shortened)
    }
}

extension Profile {
    static let customGoal = "custom"

    /// Older saved profiles miss the newer fields, so each one falls back to its default.
    init(from decoder: Decoder) throws {
        self.init()
        let box = try decoder.container(keyedBy: CodingKeys.self)
        func read<T: Decodable>(_ key: CodingKeys, _ fallback: T) throws -> T { try box.decodeIfPresent(T.self, forKey: key) ?? fallback }
        firstName = try read(.firstName, firstName)
        goal = try box.decodeIfPresent(String.self, forKey: .goal)
        goalText = try read(.goalText, goalText)
        why = try read(.why, why)
        stoppedBefore = try read(.stoppedBefore, stoppedBefore)
        trainingDays = try read(.trainingDays, trainingDays)
        activityHour = try box.decodeIfPresent(Int.self, forKey: .activityHour)
        activityMinute = try box.decodeIfPresent(Int.self, forKey: .activityMinute)
        messageHour = try read(.messageHour, messageHour)
        messageMinute = try read(.messageMinute, messageMinute)
        isAdult = try read(.isAdult, isAdult)
        voiceMode = try read(.voiceMode, voiceMode)
        consentedAt = try box.decodeIfPresent(Date.self, forKey: .consentedAt)
        speaker = try read(.speaker, speaker)
        faith = try read(.faith, faith)
        answers = try read(.answers, answers)
        followUps = try read(.followUps, followUps)
        aboutMe = try read(.aboutMe, aboutMe)
        clonedVoiceID = try box.decodeIfPresent(String.self, forKey: .clonedVoiceID)
        messagesPerDay = try read(.messagesPerDay, messagesPerDay)
    }

    /// The answer to one question. Two of them have had their own place since before the questions existed.
    subscript(answer id: String) -> Answer {
        get {
            switch id {
            case "why": Answer(text: why)
            case "stopped": Answer(text: stoppedBefore)
            default: answers[id] ?? Answer()
            }
        }
        set {
            switch id {
            case "why": why = newValue.text
            case "stopped": stoppedBefore = newValue.text
            default: answers[id] = newValue.isEmpty ? nil : newValue
            }
        }
    }

    /// Answers to questions that still apply. One left over from a branch the user backed out of is not used.
    var currentAnswers: [String: Answer] {
        let shown = Set(Catalogue.current.path(for: self, includingLater: true).map(\.id))
        return answers.filter { shown.contains($0.key) }
    }

    private var knownGoal: Goal? { Catalogue.current.goal(goal) }
    private var ownGoal: String { goalText.trimmingCharacters(in: .whitespacesAndNewlines) }

    var hasGoal: Bool { goal == Self.customGoal ? !ownGoal.isEmpty : knownGoal != nil }
    var goalTitle: String { knownGoal?.title ?? (ownGoal.isEmpty ? "Not set" : ownGoal) }
    /// Only then do the words training and workout fit.
    var isSport: Bool { knownGoal?.sport == true }

    /// Completes "one of your days for ...". A typed goal is never bent into a sentence.
    var activity: String { knownGoal?.activity ?? "this" }
    var firstStep: String { knownGoal?.step ?? "put the first thing you need for it where you'll see it" }

    /// How a message names the goal.
    var goalSaid: String {
        if let knownGoal { return "You've decided to \(knownGoal.phrase)." }
        let own = ownGoal.trimmingCharacters(in: CharacterSet(charactersIn: ".!? "))
        return own.isEmpty ? "You've decided to change something." : "You told me what you're working toward: \(own)."
    }

    var scheduleTitle: String {
        if isSport { return "When do you train?" }
        return "When will you make time for \(knownGoal?.activity ?? "it")?"
    }

    var scheduleText: String {
        let days = trainingDays.sorted().map { Day.shortNames[$0 - 1] }.joined(separator: ", ")
        return activityHour == nil ? days : "\(days) at \(activityTime.formatted(date: .omitted, time: .shortened))"
    }

    /// Completes "2 of 3 ...".
    var doneNoun: String { isSport ? "workouts" : "days" }

    var doneQuestion: String {
        if isSport { return "Did you train today?" }
        return "Did you make time for \(knownGoal?.activity ?? "it") today?"
    }

    /// The Bible is only drawn on for people who chose Christian and said yes to it.
    var usesBible: Bool {
        let answers = currentAnswers
        if answers["avoid"]?.choices.contains("religion") == true { return false }
        guard let use = answers["faithUse"]?.choices.first else { return faith && answers["faithTradition"] == nil }
        return use != "no" && answers["faithTradition"]?.choices.first == "christian"
    }

    var activityTime: Date {
        get { Day.calendar.date(bySettingHour: activityHour ?? 18, minute: activityMinute ?? 0, second: 0, of: Date()) ?? Date() }
        set {
            let parts = Day.calendar.dateComponents([.hour, .minute], from: newValue)
            activityHour = parts.hour ?? 18
            activityMinute = parts.minute ?? 0
        }
    }

    /// Everything the user typed, for the safety check.
    var typedText: String {
        ([goalText, why, stoppedBefore, speaker.typedText] + answers.values.map(\.text) + followUps.map(\.answer)).joined(separator: "\n")
    }
}

// MARK: - Messages

enum Situation: String, Codable {
    case dayOne = "Day one"
    case gymDay = "Gym day"
    case afterMiss = "Gym day after a missed day"
    case onStreak = "Gym day on a streak"
    case restDay = "Rest day"
    case struggling = "A hard moment"
    case recap = "Weekly recap"

    /// The names above are how older messages were saved. This is what the user reads.
    var title: String {
        switch self {
        case .dayOne: "Day one"
        case .gymDay: "A planned day"
        case .afterMiss: "Back at it"
        case .onStreak: "On a roll"
        case .restDay: "A day off"
        case .struggling: "A hard moment"
        case .recap: "Weekly recap"
        }
    }

    var icon: String {
        switch self {
        case .dayOne: "sparkles"
        case .gymDay: "target"
        case .afterMiss: "arrow.uturn.forward"
        case .onStreak: "flame.fill"
        case .restDay: "leaf.fill"
        case .struggling: "heart.fill"
        case .recap: "chart.bar.fill"
        }
    }
}

struct DailyMessage: Codable, Identifiable, Equatable {
    var id = UUID()
    var date = Date()
    var situation: Situation
    var script: String
    var listened = false
    /// When it was heard, if that was on the day it was sent. This is what counts toward the streak.
    var heardOn: Date?
    var favourite = false
    /// What the user said about it. It shapes the next ones.
    var feedback: MessageFeedback?

    /// Spoken length estimate, about 150 words a minute.
    var seconds: Int {
        let words = script.split(whereSeparator: \.isWhitespace).count
        return max(5, Int((Double(words) / 2.5).rounded()))
    }

    var preview: String {
        let sentences = script.split(separator: ".", maxSplits: 3, omittingEmptySubsequences: true)
        return sentences.prefix(3).joined(separator: ".") + "."
    }
}

enum MessageFeedback: String, Codable, CaseIterable, Identifiable {
    case helpful, notForMe, tooHarsh, tooGeneric
    var id: String { rawValue }
    var title: String {
        switch self {
        case .helpful: "It helped"
        case .notForMe: "Not for me"
        case .tooHarsh: "Too harsh"
        case .tooGeneric: "Too general"
        }
    }
}

// MARK: - How are you really doing?

enum Mood: String, Codable, CaseIterable, Identifiable {
    case good, steady, tired, low, overwhelmed
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
    var icon: String {
        switch self {
        case .good: "sun.max.fill"
        case .steady: "circle.lefthalf.filled"
        case .tired: "moon.fill"
        case .low: "cloud.rain.fill"
        case .overwhelmed: "wind"
        }
    }
}

/// One answer to "How are you really doing today?". These are what the app remembers day to day.
struct DailyNote: Codable, Identifiable, Equatable {
    var id = UUID()
    /// "2026-12-26"
    var day: String
    var mood: Mood?
    var text = ""
}

// MARK: - Check-in

enum Feeling: String, Codable, CaseIterable, Identifiable {
    case strong, good, okay, tired, rough
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
    var icon: String {
        switch self {
        case .strong: "bolt.fill"
        case .good: "sun.max.fill"
        case .okay: "circle.lefthalf.filled"
        case .tired: "moon.fill"
        case .rough: "cloud.rain.fill"
        }
    }
}

enum Obstacle: String, Codable, CaseIterable, Identifiable {
    case nothing, time, energy, motivation, soreness, life
    var id: String { rawValue }
    var title: String {
        switch self {
        case .nothing: "Nothing"
        case .time: "No time"
        case .energy: "Low energy"
        case .motivation: "Didn't feel like it"
        case .soreness: "Feeling unwell"
        case .life: "Life got busy"
        }
    }
}

struct CheckIn: Codable, Equatable {
    var date = Date()
    var trained: Bool
    var feeling: Feeling?
    var obstacle: Obstacle?
}

// MARK: - Subscription

enum Plan: String, Codable, CaseIterable {
    case yearly, monthly, weekly

    var title: String { rawValue.capitalized }
    /// The length of one paid period, as in "$9.99 a month".
    var period: String {
        switch self {
        case .yearly: "year"
        case .monthly: "month"
        case .weekly: "week"
        }
    }
    /// The US price, shown only until Apple has answered with the local one.
    var price: String {
        switch self {
        case .yearly: "$79.99"
        case .monthly: "$9.99"
        case .weekly: "$4.99"
        }
    }
    var detail: String { self == .yearly ? "Billed once a year" : "Billed every \(period)" }

    // What the plan includes each day. Every message costs an AI call and a voice call, and the yearly
    // and monthly plans cost far less per month, so they bring one message a day and no extras. The server holds
    // people to the same numbers (plans.ts): change both together.
    var messagesPerDay: Int { self == .weekly ? 3 : 1 }
    /// "I'm struggling" messages.
    var extrasPerDay: Int { self == .weekly ? 2 : 0 }
    /// One line for the paywall.
    var includes: String { self == .weekly ? "Up to 3 a day, plus extras" : "One message a day" }
}

// MARK: - Days

enum Day {
    static let calendar: Calendar = {
        var calendar = Calendar.current
        calendar.firstWeekday = 2
        return calendar
    }()

    static let shortNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]

    /// Monday = 1 ... Sunday = 7
    static func index(of date: Date) -> Int {
        (calendar.component(.weekday, from: date) + 5) % 7 + 1
    }

    /// "2026-12-26", the way the server writes a day.
    static func text(of date: Date) -> String {
        let parts = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }

    static func date(from text: String) -> Date? {
        let parts = text.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return nil }
        return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    }

    static func start(of date: Date) -> Date {
        calendar.startOfDay(for: date)
    }

    static func daysAgo(_ count: Int, from date: Date = Date()) -> Date {
        calendar.date(byAdding: .day, value: -count, to: start(of: date)) ?? date
    }

    static func currentWeek() -> [Date] {
        let start = calendar.dateInterval(of: .weekOfYear, for: Date())?.start ?? start(of: Date())
        return (0..<7).compactMap { calendar.date(byAdding: .day, value: $0, to: start) }
    }

    static func same(_ a: Date, _ b: Date) -> Bool {
        calendar.isDate(a, inSameDayAs: b)
    }
}

enum Streak {
    /// Trained days in a row. Planned rest days and today (until it is logged) do not break it.
    static func count(checkIns: [CheckIn], trainingDays: Set<Int>, today: Date = Date()) -> Int {
        var total = 0
        for offset in 0..<400 {
            let day = Day.daysAgo(offset, from: today)
            if checkIns.contains(where: { Day.same($0.date, day) && $0.trained }) {
                total += 1
            } else if offset == 0 || !trainingDays.contains(Day.index(of: day)) {
                continue
            } else {
                break
            }
        }
        return total
    }
}

func clock(_ seconds: Int) -> String {
    "\(seconds / 60):" + String(format: "%02d", seconds % 60)
}

// MARK: - Safety

enum SafetyFilter {
    private static let phrases = [
        "kill myself", "suicide", "suicidal", "self-harm", "self harm", "hurt myself", "harm myself",
        "end my life", "want to die", "wanted to die", "not eating", "stop eating", "stopped eating", "starve",
        "starving myself", "purge", "purging", "make myself sick", "don't deserve to eat"
    ]

    /// True when the text mentions self-harm or not eating. The app then shows support
    /// resources instead of generating a motivation message.
    static func needsSupport(_ text: String) -> Bool {
        let lowered = text.lowercased().replacingOccurrences(of: "’", with: "'")
        return phrases.contains { lowered.contains($0) }
    }
}
