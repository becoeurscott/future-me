import Foundation

/// The setup questions and the rules for when each one appears. They live in one file,
/// server/src/onboarding.json, which ships inside the app. The server sends the newest copy,
/// so questions can change without an app update.
struct Catalogue: Decodable {
    /// Goes up when the questions change in a way the app relies on.
    var version: Int?
    var questions: [Question]
    var goals: [Goal]

    private(set) static var current: Catalogue = {
        guard let url = Bundle.main.url(forResource: "onboarding", withExtension: "json"),
              let data = try? Data(contentsOf: url), let bundled = decode(data) else {
            preconditionFailure("onboarding.json is missing from the app")
        }
        return bundled
    }()

    /// Takes a newer copy from the server, if this version of the app can use it.
    /// A server that hasn't been updated yet never puts older questions back.
    static func use(_ data: Data) {
        if let newer = decode(data), (newer.version ?? 0) >= (current.version ?? 0) { current = newer }
    }

    static func decode(_ data: Data) -> Catalogue? {
        guard let found = try? JSONDecoder().decode(Catalogue.self, from: data), !found.goals.isEmpty else { return nil }
        // Setup can't finish without these.
        let ids = Set(found.questions.map(\.id))
        return ids.isSuperset(of: ["priorities", "goal", "account", "why", "speaker", "schedule", "summary"]) ? found : nil
    }

    func question(_ id: String) -> Question? { questions.first { $0.id == id } }
    func goal(_ id: String?) -> Goal? { goals.first { $0.id == id } }

    /// The questions that apply to this person, in order. Each answer can add or remove later ones.
    func path(for profile: Profile, includingLater: Bool = false) -> [Question] {
        var asked: Set<String> = ["speaker"]
        var path: [Question] = []
        for question in questions where includingLater || !question.later {
            // A question about a hidden question is hidden too, whatever was answered before.
            guard question.showIf.allSatisfy({ asked.contains($0.question) && holds($0, for: profile) }) else { continue }
            if let first = question.onlyIfFirst, profile[answer: first.question].choices.first != first.choice { continue }
            asked.insert(question.id)
            path.append(question)
        }
        // What was picked first is asked about first.
        let areas = profile[answer: "priorities"].choices
        func rank(_ question: Question) -> Int? {
            guard let rule = question.showIf.first, rule.question == "priorities" else { return nil }
            return areas.firstIndex { rule.any.contains($0) }
        }
        let branch = path.indices.filter { rank(path[$0]) != nil }
        let ordered = branch.sorted { (rank(path[$0])!, $0) < (rank(path[$1])!, $1) }.map { path[$0] }
        for (place, question) in zip(branch, ordered) { path[place] = question }
        return path
    }

    private func holds(_ rule: Question.Condition, for profile: Profile) -> Bool {
        if rule.question == "speaker" { return rule.any.contains(profile.speaker.kind.rawValue) }
        let answer = profile[answer: rule.question]
        return rule.any.contains { $0 == "other" ? !answer.typed.isEmpty : answer.choices.contains($0) }
    }

    /// Goals for the areas the person picked, in the order they picked them, then all the others.
    func goals(for profile: Profile) -> (fitting: [Goal], others: [Goal]) {
        let areas = profile[answer: "priorities"].choices
        var fitting: [Goal] = []
        for area in areas {
            for goal in goals where goal.areas.contains(area) && !fitting.contains(goal) { fitting.append(goal) }
        }
        return (fitting, goals.filter { !fitting.contains($0) })
    }
}

struct Question: Decodable, Identifiable, Equatable {
    enum Kind: String, Decodable { case choice, text, screen }

    struct Option: Decodable, Identifiable, Equatable {
        let id: String
        let title: String
        var detail: String?
        var icon: String?
    }

    /// "other" stands for a typed answer.
    struct Condition: Decodable, Equatable {
        let question: String
        let any: [String]
    }

    struct First: Decodable, Equatable {
        let question: String
        let choice: String
    }

    /// A text answer given as a list, most important first.
    struct Ranked: Decodable, Equatable {
        /// Lines on screen from the start.
        let show: Int
        /// Lines that must be filled in before the answer counts.
        let need: Int
        let max: Int
        /// The hint in each empty line. The last one is used for every line after it.
        let hints: [String]
        /// Five full lines still fit in what the server keeps for one answer.
        static let lineLimit = 115
    }

    let id: String
    let kind: Kind
    /// What the answer is about, shown when the person checks their profile.
    let label: String
    let title: String
    let detail: String?
    let placeholder: String?
    let note: String?
    let options: [Option]
    let max: Int
    let other: Bool
    let otherPlaceholder: String?
    let optional: Bool
    let showIf: [Condition]
    let onlyIfFirst: First?
    let followUp: Bool
    let later: Bool
    let list: Ranked?

    private enum Key: String, CodingKey {
        case id, kind, label, title, detail, placeholder, note, options, max, other, otherPlaceholder, optional, showIf, onlyIfFirst, followUp, later, list
    }

    init(from decoder: Decoder) throws {
        let box = try decoder.container(keyedBy: Key.self)
        id = try box.decode(String.self, forKey: .id)
        kind = try box.decode(Kind.self, forKey: .kind)
        label = try box.decodeIfPresent(String.self, forKey: .label) ?? ""
        title = try box.decodeIfPresent(String.self, forKey: .title) ?? ""
        detail = try box.decodeIfPresent(String.self, forKey: .detail)
        placeholder = try box.decodeIfPresent(String.self, forKey: .placeholder)
        note = try box.decodeIfPresent(String.self, forKey: .note)
        options = try box.decodeIfPresent([Option].self, forKey: .options) ?? []
        max = try box.decodeIfPresent(Int.self, forKey: .max) ?? 1
        other = try box.decodeIfPresent(Bool.self, forKey: .other) ?? false
        otherPlaceholder = try box.decodeIfPresent(String.self, forKey: .otherPlaceholder)
        optional = try box.decodeIfPresent(Bool.self, forKey: .optional) ?? false
        showIf = try box.decodeIfPresent([Condition].self, forKey: .showIf) ?? []
        onlyIfFirst = try box.decodeIfPresent(First.self, forKey: .onlyIfFirst)
        followUp = try box.decodeIfPresent(Bool.self, forKey: .followUp) ?? false
        later = try box.decodeIfPresent(Bool.self, forKey: .later) ?? false
        list = try box.decodeIfPresent(Ranked.self, forKey: .list)
    }

    /// The answer in the words the person saw.
    func text(of answer: Answer) -> String {
        if list != nil, answer.lines.count > 1 {
            return answer.lines.enumerated().map { "\($0.offset + 1). \($0.element)" }.joined(separator: "\n")
        }
        let picked = answer.choices.compactMap { choice in options.first { $0.id == choice }?.title }
        return (picked + [answer.typed]).filter { !$0.isEmpty }.joined(separator: ", ")
    }

    /// Enough was said to go on.
    func isAnswered(by answer: Answer) -> Bool {
        list.map { answer.lines.count >= $0.need } ?? !answer.isEmpty
    }
}

struct Goal: Decodable, Identifiable, Equatable {
    let id: String
    let title: String
    let icon: String
    let areas: [String]
    /// Completes "You've decided to ...". Never mentions weight or results.
    let phrase: String
    /// Completes "one of your days for ...".
    let activity: String
    /// Completes "One thing for today: ...".
    let step: String
    /// Only these goals may be spoken of as training.
    var sport: Bool?

    private enum CodingKeys: String, CodingKey {
        case id, title, icon, areas = "for", phrase, activity, step, sport
    }
}

struct Answer: Codable, Equatable {
    /// Option ids, in the order they were picked.
    var choices: [String] = []
    var text = ""

    var typed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    var isEmpty: Bool { choices.isEmpty && typed.isEmpty }
    /// A list answer is kept as one line per item, most important first.
    var lines: [String] {
        text.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
    }
}

/// A question the AI asked back during setup.
struct FollowUp: Codable, Equatable {
    var question: String
    var options: [String]
    var answer = ""

    var typed: String { answer.trimmingCharacters(in: .whitespacesAndNewlines) }
}
