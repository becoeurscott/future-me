import Foundation

// MARK: - Profile

enum GoalType: String, Codable, CaseIterable, Identifiable {
    case consistent, loseWeight, buildMuscle, event

    var id: String { rawValue }

    var title: String {
        switch self {
        case .consistent: "Stay consistent"
        case .loseWeight: "Lose weight"
        case .buildMuscle: "Build muscle"
        case .event: "Train for an event"
        }
    }

    var subtitle: String {
        switch self {
        case .consistent: "Show up every week"
        case .loseWeight: "Steady, healthy progress"
        case .buildMuscle: "Get stronger over time"
        case .event: "A race, a match, a big day"
        }
    }

    var icon: String {
        switch self {
        case .consistent: "calendar"
        case .loseWeight: "figure.walk"
        case .buildMuscle: "dumbbell.fill"
        case .event: "flag.checkered"
        }
    }

    /// How the future self refers to the goal. Never mentions weight or results.
    var phrase: String {
        switch self {
        case .consistent: "show up at the gym every week"
        case .loseWeight: "start moving again"
        case .buildMuscle: "get stronger"
        case .event: "train for your big day"
        }
    }
}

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

struct Profile: Codable, Equatable {
    var firstName = ""
    var goal: GoalType?
    var why = ""
    var stoppedBefore = ""
    /// Monday = 1 ... Sunday = 7
    var trainingDays: Set<Int> = [1, 3, 5]
    var messageHour = 6
    var messageMinute = 30
    var isAdult = false
    var voiceMode: VoiceMode = .standard
    var consentedAt: Date?
    var speaker = Speaker()
    /// True when messages should draw on the Bible: prayer and action together.
    var faith = false
    /// What the user said about themselves in their recording, written down.
    var aboutMe = ""
    /// The ElevenLabs voice made from the user's own recording.
    var clonedVoiceID: String?
    /// One, two or three messages a day.
    var messagesPerDay = 1

    /// The voice that speaks the messages: the user's own copy, or the one they picked.
    var speechVoiceID: String? {
        voiceMode == .own ? clonedVoiceID : speaker.voiceID
    }

    /// The line shown wherever a message is played.
    var voiceLine: String {
        if speaker.isSomeone { return "AI-generated. Not \(speaker.title)'s real voice." }
        return voiceMode == .own ? "AI-generated in your own voice" : "AI-generated in a standard voice"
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

// MARK: - Messages

enum Situation: String, Codable {
    case dayOne = "Day one"
    case gymDay = "Gym day"
    case afterMiss = "Gym day after a missed day"
    case onStreak = "Gym day on a streak"
    case restDay = "Rest day"
    case struggling = "A hard moment"
    case recap = "Weekly recap"

    var icon: String {
        switch self {
        case .dayOne: "sparkles"
        case .gymDay: "dumbbell.fill"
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
        case .soreness: "Sore or unwell"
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
    case yearly, weekly

    var title: String { self == .yearly ? "Yearly" : "Weekly" }
    var price: String { self == .yearly ? "$29.99" : "$4.99" }
    var detail: String { self == .yearly ? "About $0.58 a week" : "Billed every week" }
}

struct Subscription: Codable, Equatable {
    var plan: Plan?
    var startedAt: Date?

    var trialEnds: Date? {
        guard plan == .yearly, let startedAt else { return nil }
        return Day.calendar.date(byAdding: .day, value: 7, to: startedAt)
    }

    var summary: String {
        guard let plan else { return "Not subscribed" }
        if let trialEnds, trialEnds > Date() {
            return "\(plan.title) · free until \(trialEnds.formatted(.dateTime.month(.abbreviated).day()))"
        }
        return "\(plan.title) · \(plan.price)"
    }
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
        "end my life", "want to die", "not eating", "stop eating", "stopped eating", "starve",
        "starving myself", "purge", "purging", "make myself sick", "don't deserve to eat"
    ]

    /// True when the text mentions self-harm or not eating. The app then shows support
    /// resources instead of generating a motivation message.
    static func needsSupport(_ text: String) -> Bool {
        let lowered = text.lowercased().replacingOccurrences(of: "’", with: "'")
        return phrases.contains { lowered.contains($0) }
    }
}
